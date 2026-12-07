# Runbook (PR-16)

For the person who runs the system on a server. Commands are for Docker (the supported production layout). Without
Docker, run the same `npm run …` commands in the project folder, after `npm ci` and `npm run build`. A single user
on Windows uses the installer instead; see "Installed program" at the end.

## Install

1. A server with Docker (Linux or Windows), and a copy of this repository:

   ```powershell
   git clone https://github.com/Samir-syazwan/price-change-explainer-extended.git
   ```

2. Settings: copy `.env.example` to `.env` and fill in:
   - `LLM_API_KEY`;
   - `LEGACY_EXPORTS` and `LEGACY_COMPANY_FILES`: the folders where the legacy system writes its export files and the
     company keeps its Excel files. They are mounted **read only**.
   - Behind HTTPS also: `COOKIE_SECURE=1` and `TRUST_PROXY=1` (only behind your own reverse proxy).

   Keep `.env` readable by the operator only.
3. Start, then create the first administrator. There is no default account; the password is typed and not shown.

   ```powershell
   docker compose up -d --build
   ```

   ```powershell
   docker compose exec app npm run user:create -- --username admin --name "Administrator" --role admin
   ```

4. Import the legacy files, then check the health:

   ```powershell
   docker compose exec app npm run import
   ```

   ```powershell
   curl http://localhost:3000/api/health
   ```

   A healthy answer is `{"status":"ok", "database":{"ok":true,…}, "last_import":{"ok":true,…}}`.
5. Put an HTTPS reverse proxy (IIS, nginx, Caddy) in front of port 3000 for use beyond one computer.

## Configuration

Every setting is an environment variable. They are listed with their defaults in `.env.example`; change them in
`.env`, then `docker compose up -d` to apply them.

| Setting | Default | Meaning |
| --- | --- | --- |
| `LLM_API_KEY`, `LLM_MODEL` | (empty), gpt-6-luna | AI key and model; with no key, the page answers without AI |
| `LLM_TIMEOUT_SECONDS`, `LLM_MAX_RETRIES` | 30, 0 | one AI try of at most 30 s, then the answer without AI |
| `AI_LIMIT_PER_HOUR`, `AI_DAILY_BUDGET_USD` | 30, 2 | AI answers per user per hour; the most spent on AI per day |
| `LARGE_CHANGE_PCT` | 30 | a price change above this percentage is flagged for the item manager |
| `SESSION_HOURS`, `LOGIN_LIMIT_PER_IP` | 8, 20 | how long a sign-in lasts; sign-in attempts per IP address per 10 minutes |
| `DATABASE_PATH`, `LOG_DIR`, `BACKUP_DIR` | `/data/...` in Docker | where the data lives (on the `app-data` volume) |
| `APP_PORT` | 3000 | the port on the server (Docker) |

## Start and stop

```powershell
docker compose up -d
```

```powershell
docker compose stop
```

```powershell
docker compose restart
```

- Stopping is safe: every change is written in a transaction to SQLite on the volume, so a stop never leaves half a
  change behind.
- `restart: unless-stopped` brings the container back after a crash or a server reboot.
- **Upgrade:** `git pull`, then `docker compose up -d --build`. Database migrations run by themselves at start-up and
  never delete data. Take a backup first.

## Users

- **Create:** the **Accounts** page (administrator), or:

  ```powershell
  docker compose exec app npm run user:create -- --username acme1 --name "Acme sales" --role supplier --vendor 100006
  ```

  The roles are `supplier` (needs `--vendor`, the SAP vendor number), `item_manager`, `procurement` and `admin`.
  Add `--generate` to have a strong password made and printed once.
- **Disable:** on the Accounts page. The person is signed out at once; the account and its history stay for the
  audit trail. An administrator cannot disable their own account, or the last active administrator.
- **Locked out:** after 5 wrong passwords an account locks for 15 minutes and then unlocks by itself, or the
  administrator unlocks it on the Accounts page. Every attempt is in the audit trail.
- **Forgotten password:** the administrator sets a new one on the Accounts page. That signs the person out everywhere.
  No one can read the old one: only a bcrypt hash is stored.

## Backup and restore

- **Backup** (safe while people are working; it writes a consistent copy and checks it). It keeps the newest 30
  backups (`KEEP_BACKUPS`).

  ```powershell
  docker compose exec app npm run backup
  ```

  The backup goes to `/data/backups/app-<date-time>.sqlite`. Schedule it daily, for example with Task Scheduler or
  cron running that command, and copy `/data/backups` off the server:

  ```powershell
  docker compose cp app:/data/backups ./backups
  ```

- **Restore:**
  1. Stop the app:

     ```powershell
     docker compose stop app
     ```

  2. Copy the backup file into the volume if it is not already there, then restore it. The current database is kept
     as `app.sqlite.before-restore-<time>`, so a restore can be undone.

     ```powershell
     docker compose run --rm app npm run restore -- /data/backups/app-<date-time>.sqlite --yes
     ```

  3. Start the app again:

     ```powershell
     docker compose start app
     ```

  4. Check `/api/health`, and that the latest submissions you expect are there.
- **Tested:** `npm run test:backup` makes a submission, backs up, makes another, restores, and checks that the first is
  back and the second is gone. Result: [backup-restore-test.md](backup-restore-test.md).

## Rotating secrets

- **AI key:**
  1. Create a new key at platform.openai.com.
  2. Put it in `.env` (`LLM_API_KEY`).
  3. `docker compose up -d`.
  4. Revoke the old key at platform.openai.com.

  If a key was ever exposed, revoke it first.
- **Sessions** (signs everyone out, for example after a suspected break-in):

  ```powershell
  docker compose exec app node -e "const {DatabaseSync}=require('node:sqlite');new DatabaseSync('/data/app.sqlite').exec('DELETE FROM sessions')"
  ```

- **Passwords:** a person changes theirs by asking the administrator to set a new one. To force everyone, set new
  passwords on the Accounts page.

## Reading logs

- **Request log:** every request writes one JSON line to the console with `time`, `level`, `msg`, `request_id`,
  `method`, `path`, `status`, `ms` and `user`. Bodies, cookies and passwords are never logged.
  - Read them:

    ```powershell
    docker compose logs -f app
    ```

  - Find one request: the page and every response carry `X-Request-Id`. Search for it:

    ```powershell
    docker compose logs app | Select-String "<request id>"
    ```

  - The same ID is in the audit record of anything that request changed.
- **AI calls:** `/data/logs/ai_calls.jsonl`, one line per call: model, tokens, seconds, cost, the data sent and the
  reply. Keys are removed. The administrator can also see every action under **Audit trail**.
- **Warnings worth acting on:**
  - `level":"error"`;
  - many `status":401` from one address (someone guessing passwords: the rate limit holds them back);
  - `mode":"fallback"` in the AI log (the AI is failing; see below).

## When the AI is down

- **Symptom:** the explanation says "No AI answer: …" and groups reasons by keywords. Everything else works: the
  numbers, the sources and the workflow do not need the AI.
- **Find the cause:** the reason is shown on the page and logged as `fallback_reason` in `ai_calls.jsonl`.

| Reason | Fix |
| --- | --- |
| "the AI service rejected the key" | the key was revoked or mistyped: rotate it (above) |
| "busy or out of credit" | add credit to the OpenAI account, or wait |
| "did not answer in time" | the AI service is slow; try again later. Do not raise the 30 s limit for users |
| "today's AI budget … is used up" | normal protection; it resets at midnight UTC. Raise `AI_DAILY_BUDGET_USD` only if the spend is expected |
| "the AI model name was not found" | fix `LLM_MODEL` |
| "could not be reached" | the server has no internet or a firewall blocks api.openai.com |

## When the database is down

- **Symptom:** `/api/health` answers 503 with `"database":{"ok":false}`, and pages show an error. The Docker health
  check marks the container unhealthy.
- **Check:**
  1. Is the volume mounted and not full? `docker compose exec app df -h /data`
  2. Look at the log for the error: `docker compose logs app --tail 50`
  3. Restart: `docker compose restart app`
- **If the file is damaged** (the log says "malformed" or "not a database"): restore the latest backup (above). The
  damaged file is kept next to it.
- **Lost import data** (items, prices) can always be rebuilt from the legacy files with `npm run import`. Accounts,
  submissions and the audit trail exist only in this database and its backups.

## Installed program (one user, Windows)

- **Start:** the Start menu or the desktop icon. Close the black window to stop.
- **Data:** `%APPDATA%\PriceChangeExplainerExtended\` holds `settings.json`, `app.sqlite`, `logs\` and `backups\`.
  To back up, close the program and copy that folder.
- **Port in use:** the launcher picks another free port and opens the browser there.
- **Key rejected:** close the program, delete `LLM_API_KEY` from `settings.json` (or put the new key there), and
  start it again.
- **Updating:** run the new installer. Settings and data are kept. Uninstalling asks whether to remove the data,
  and the default is to keep it.
