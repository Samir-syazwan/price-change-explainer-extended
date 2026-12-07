# Developing: price-change-explainer-extended (Scenario 2)

How to run the system from source, test it, evaluate it, deploy it with Docker and build the Windows installer.
How the parts connect: [ARCHITECTURE.md](ARCHITECTURE.md). Operating a running system: [docs/runbook.md](docs/runbook.md).

## Requirements

- **Node.js 24 LTS** (22.18 or later works). The database is Node's built-in `node:sqlite`, so there is no native
  driver to compile.
- Windows 10 or 11 with PowerShell. The code also runs on Linux and macOS; the installer is Windows only.
- **Data:**
  - the legacy system's export files and company files (the legacy system writes them into `exports\` and
    `company_files\`);
  - or the bundled `sample_data/`: 3 products (200001, 200003, 200011), cut from the legacy files by
    `python sample_data/make_sample.py --exports <exports> --company <company_files>`.
- **Optional:**
  - Docker Desktop, for the production image;
  - Inno Setup 6, to build the installer on your own computer (GitHub Actions builds it on a tag);
  - Python, only to re-cut the sample.

## Get the code and set up

```powershell
git clone https://github.com/Samir-syazwan/price-change-explainer-extended.git
```

```powershell
cd price-change-explainer-extended
```

```powershell
npm ci
```

```powershell
Copy-Item .env.example .env
```

Edit `.env`:
- `LLM_API_KEY`: your own OpenAI key; leave it empty to run without AI.
- `SAP_EXPORT_DIR` and `COMPANY_FILES_DIR`: the legacy folders, or `sample_data/exports` and
  `sample_data/company_files`.

Never commit `.env`. `npm run dev` and every `npm run` script below read it.

## Run it

1. **Import the legacy files** into the database (`.data/app.sqlite`, created on first use):

   ```powershell
   npm run import
   ```

   It prints the counts and the re-costing check: every product and line re-costed exactly, or the differences.
   Run it again whenever SAP writes new exports.
2. **Create the first administrator.** There is no default account or password. The password is asked for without
   showing it.

   ```powershell
   npm run user:create -- --username admin --name "Administrator" --role admin
   ```

   Other roles: `--role item_manager`, `--role procurement`, or `--role supplier --vendor <SAP vendor number>`. The
   administrator can also create accounts on the **Accounts** page.
3. **Start the development server** (hot reload) and open <http://localhost:3000>:

   ```powershell
   npm run dev
   ```

4. **Production build**, the same build that Docker and the installer run:

   ```powershell
   npm run build
   ```

   ```powershell
   npm start
   ```

**Demo data, on a test system only:**

```powershell
npm run seed:demo
```

It creates demo accounts for the 3 suppliers with the most 2027 quotes, plus an item manager, procurement and an
admin, and turns those suppliers' 2027 quotes into pending submissions. The passwords are random and printed once;
keep them in a file outside git. It refuses to run when `NODE_ENV=production`.

## Tests

The tests never call the AI service: they use a stand-in model, so they cost nothing. CI runs the same commands.

```powershell
npm run lint
```

```powershell
npm run typecheck
```

```powershell
npm test
```

- `npm test` runs 52 unit and API tests (Vitest, `tests/unit`, `tests/api`). Each test file runs in its own process
  with its own database, built from `sample_data/`. They cover:
  - re-costing (exact against SAP), price validation, role permissions (a supplier cannot see or change another
    supplier's data, even through the API), the approval flow, the import, the AI reply checks and the fallback.
- **End-to-end test:** a supplier submits, the item manager approves, and procurement sees the new cost and its
  reason, in a real browser. Build first. Locally it uses the installed Microsoft Edge; in CI it uses Playwright's
  Chromium.

  ```powershell
  npm run build
  ```

  ```powershell
  npm run test:e2e
  ```

- **Backup and restore test** (PR-5). It writes `docs/backup-restore-test.md`:

  ```powershell
  npm run test:backup
  ```

- **Load test** (PR-15): 20 users for 30 seconds against a running production build. Results are in
  `docs/capacity.md`.

  ```powershell
  $env:LOADTEST_USER = "<procurement account>"; $env:LOADTEST_PASSWORD = "<its password>"; npm run load-test -- http://127.0.0.1:3000
  ```

- **Production dependency audit:**

  ```powershell
  npm audit --omit=dev --audit-level=high
  ```

  `package.json` overrides the version of `tar` that `@mapbox/node-pre-gyp` (a build-time part of Nuxt) uses, to the
  fixed `tar` 8.

## Evaluation

```powershell
npm run evaluate -- ..\Capstone_1\exports ..\Capstone_1\company_files
```

- It builds a throw-away database from the **full** legacy files and turns every 2027 quote into an approved
  submission. It plants 3 hard cases, then asks the 9 products not in the sample, with both models and with the
  no-AI fallback.
- Answers, the answer key and the totals go to `submission/eval_results/`. Each AI call is added to
  `logs/ai_calls.jsonl`.
- Add `--rescore` to score the saved answers again without calling the AI.
- Results: [submission/evaluation.md](submission/evaluation.md).

## Docker (production deployment, PR-1)

```powershell
docker compose up -d --build
```

```powershell
docker compose exec app npm run user:create -- --username admin --name "Administrator" --role admin
```

```powershell
docker compose exec app npm run import
```

- Open <http://localhost:3000>. Set `APP_PORT` in `.env` if port 3000 is taken.
- The database, logs and backups are on the `app-data` volume.
- The legacy folders are mounted read only: `LEGACY_EXPORTS` and `LEGACY_COMPANY_FILES` in `.env`; the default is
  `sample_data`.
- The full procedure (backups, logs, upgrades, secrets) is in the [runbook](docs/runbook.md).

## Build the Windows installer

- **On GitHub (normal):** push a tag. `.github/workflows/release.yml` builds on a Windows runner and attaches
  `PriceChangeExplainerExtended-Setup-<version>.exe` to the Release.

  ```powershell
  git tag v1.0.0
  ```

  ```powershell
  git push origin v1.0.0
  ```

- **On your own computer** (needs Inno Setup 6):

  ```powershell
  powershell -ExecutionPolicy Bypass -File installer\build.ps1 -Version 1.0.0
  ```

  `installer/build.ps1` does this:
  1. `npm ci` and `npm run build`;
  2. stages `build\installer\`: `node.exe` from your Node.js 24, the `.output` build, `installer/launcher.mjs`,
     `prompts/` and `sample_data/`;
  3. refuses to continue if it finds a `.env`, a database file or anything that looks like a key;
  4. starts the staged program with an empty data folder and waits for `/api/health`;
  5. runs Inno Setup (`installer/PriceChangeExplainerExtended.iss`).

  The output is `dist\PriceChangeExplainerExtended-Setup-<version>.exe`.

**What the installed program does:**
- **Launcher:** the shortcut runs `launcher.mjs`. It sets `PCE_INSTALLED=1`, picks port 3210 or a free one on
  127.0.0.1, starts the server and opens the browser: at `/setup` on the first run, at `/login` afterwards.
- **First-run pop-up** (`app/pages/setup.vue`, `server/api/setup/*`):
  - the first administrator;
  - the AI key, with **Test key**: **Save and start** stays off until the key works;
  - the model, under Advanced;
  - the two folders, with **Browse…** (the Windows folder picker), or **Use sample data**.

  Settings go to `%APPDATA%\PriceChangeExplainerExtended\settings.json`; the database, logs and backups go to the
  same folder.
- **Uninstall:** asks "Also remove my data?", with **No** as the default.
- **Icon:** `installer/app.ico` is made from the page's price-tag mark by `node installer/make_icon.mjs`.

**Before a release, test on a clean Windows machine** (no Node.js, no Docker):
- install from the Release file;
- the pop-up opens;
- a wrong key is refused;
- the sample data imports (Import page);
- a supplier submits, the manager approves, and procurement gets an answer;
- search the install folder for `sk-`: it must find nothing.

## Working rules

- Work on a branch and merge through a pull request. Commit small, and say in the pull request what changed and how
  you checked it.
- Never commit `.env`, a database (`.data/`, `*.sqlite`), backups, installer files, keys, passwords or the full
  legacy files. `.gitignore` covers them. Before pushing, both of these must print nothing:

  ```powershell
  git ls-files | Select-String -Pattern '(^|/)\.env$'
  ```

  ```powershell
  git grep -n -I -E "sk-[A-Za-z0-9_-]{20,}"
  ```

- CI (`.github/workflows/ci.yml`) must be green: lint, type check, tests, build, end-to-end, audit and Docker.
- If you change an endpoint, a port or a permission, update `ARCHITECTURE.md` in the same pull request.

## Where things live

| To change… | Edit |
| --- | --- |
| The AI prompt | copy `prompts/explain_v1.md` to `explain_v2.md` and change `PROMPT_VERSION` in `server/lib/explain.ts`, so old log entries keep naming their prompt |
| What is sent to the AI, how its reply is checked, the fallback | `server/lib/explain.ts` (`buildAiInput`, `validate`, `fallbackAnswer`) |
| The costing rule (average of SAP suppliers, exchange rates, price on a date) | `server/lib/costing.ts` |
| The comparison and the effect split | `server/lib/compare.ts` |
| Reading the SAP exports and the Excel files | `server/lib/sap.ts`, `excel.ts`, `parsing.ts`, `importer.ts` |
| Submission rules (dates, duplicates, the large-change flag, vague reasons) | `server/lib/submissions.ts`, `shared/schemas.ts`, `server/lib/excel.ts` (`classifyReason`) |
| Who may call an endpoint | the `requireUser(event, [...])` line in that file under `server/api/`, and `ALLOWED` in `app/middleware/auth.global.ts` |
| Accounts, passwords, lockout, sessions | `server/lib/auth.ts` |
| Audit records | `server/lib/audit.ts`; the triggers are in `server/db/migrations.ts` |
| Database tables | add a new numbered migration in `server/db/migrations.ts` (never edit an old one) |
| Settings and their names | `server/lib/settings.ts` and `.env.example` |
| Security headers, CSP, request size, general rate limit | `nuxt.config.ts` (`security`) |
| Pages and styles | `app/pages/`, `app/components/`, `app/assets/css/main.css` |
| The first-run pop-up | `app/pages/setup.vue`, `server/api/setup/` |
| The installer and launcher | `installer/` (`launcher.mjs`, `PriceChangeExplainerExtended.iss`, `build.ps1`) |
| Docker | `Dockerfile`, `docker-compose.yml` |
| CI and release | `.github/workflows/ci.yml`, `release.yml` |
