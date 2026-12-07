# Architecture (Scenario 2)

![Architecture and data flow](docs/architecture.png)

The diagram's source is `docs/architecture.html`; `node docs/draw-architecture.mjs` re-draws it. The design decisions
behind it are in [docs/design.md](docs/design.md).

## The parts

| Part | Files | Job |
| --- | --- | --- |
| Pages | `app/pages/*.vue`, `app/components`, `app/middleware/auth.global.ts` | supplier, review, export, procurement, import, admin, sign-in and first-run setup pages. They call only `/api/*` on the same site. The page guard is for convenience only; the server checks again. |
| API routes | `server/api/**` | one file per endpoint (table below) |
| Request context | `server/middleware/01.context.ts`, `server/utils/api.ts` | request ID, one JSON log line per request, signed-in user from the cookie, cross-site post block, `requireUser(event, roles)`, zod `body()` |
| Settings | `server/lib/settings.ts` | one loader: environment variables first, then `settings.json` in the user's data folder (installed program) |
| Database | `server/lib/db.ts`, `server/db/migrations.ts` | `node:sqlite` (built into Node.js), numbered migrations, transactions; money stored as decimal text |
| Import (legacy link) | `server/lib/importer.ts`, `parsing.ts`, `excel.ts`, `sap.ts`, `suppliers.ts` | reads the SAP exports and the company's Excel files, read only; replaces the legacy tables in one transaction; flags unknown suppliers and items; re-costs every product and compares it with SAP |
| Workflow | `server/lib/submissions.ts` | a supplier's items and current prices; submit (validated, duplicates refused, vague reasons and big changes flagged); approve or reject; withdraw; export for SAP |
| Costing | `server/lib/costing.ts`, `compare.ts` | a supplier's price on a date (latest approved submission, otherwise the legacy price); a product re-costed on any date; the change split into supplier price, exchange rate, supplier mix and rounding effects |
| AI explanation | `server/lib/explain.ts`, `prompts/explain_v1.md` | builds the data sent to the AI; calls it; checks the reply; falls back without AI; rate limit and daily cost cap; logs each call |
| Accounts and audit | `server/lib/auth.ts`, `audit.ts`, `ratelimit.ts` | bcrypt passwords, sessions, lockout, roles; append-only audit trail |
| Operator scripts | `scripts/*.ts` | `import`, `user:create`, `backup`, `restore`, `seed:demo` (test systems), `load-test`, `evaluate`, `backup-restore-test` |
| Packaging | `Dockerfile`, `docker-compose.yml`, `installer/`, `.github/workflows/` | the two layouts below; CI and release |

## Two layouts

| | 1. Server (operator) and developers | 2. Installed Windows program (one user) |
| --- | --- | --- |
| Start | `docker compose up -d --build`, or `npm run build` then `npm start`. Developers: `npm run dev` | the Start menu shortcut runs `node\node.exe launcher.mjs` (`installer/launcher.mjs`) |
| Address | `HOST`:`PORT` (Docker: port 3000, or `APP_PORT`) | `127.0.0.1:3210`, or a free port if 3210 is busy; the launcher opens the browser |
| Settings | environment variables (`.env.example`; Docker: `.env` plus `docker-compose.yml`) | the first-run pop-up writes `%APPDATA%\PriceChangeExplainerExtended\settings.json` (`PCE_INSTALLED=1`) |
| First administrator | `npm run user:create -- --role admin ...` | the first-run pop-up (only from 127.0.0.1, only while no account exists) |
| Database, logs, backups | `/data` volume (Docker), or `.data/`, `logs/`, `backups/` | the same `%APPDATA%` folder |
| Legacy files | folders mounted read only (`/legacy/...`) | the folders chosen in the pop-up, or the bundled `sample_data` |
| Health | `GET /api/health` (Docker `HEALTHCHECK`) | the launcher waits for `/api/health` before opening the browser |

It is one code base: the installer carries the same `.output` build that `npm start` runs.

## What comes from the legacy system, and what is new

- **From the legacy system (read only):**
  - SAP exports: `SAP_EXPORT_BOM.csv`, `SAP_EXPORT_COSTED_BOM.csv`, `SAP_EXPORT_PRICE_CONDITIONS.csv`,
    `SE16_MARA.txt`, `SE16_LFA1.txt`, `SE16_TCURR.txt`;
  - the company's `price_lists/*.xlsx` and `Old Product Bom/*.xlsx`.

  The import copies them into the legacy tables (`items`, `vendors`, `products`, `bom_lines`, `sap_prices`,
  `legacy_prices`, `fx_rates`, `old_supplier_prices`, `old_fx_rates`). Nothing ever connects to the SAP database, and
  the files are never changed.
- **New:** accounts, sessions, supplier submissions, decisions, SAP export files, the AI call log and the audit trail.

## The path of one submission

| Step | What happens | File |
| --- | --- | --- |
| 1 | The supplier opens **My prices**. The page asks `GET /api/supplier/items`, which returns only the items SAP's price conditions list for the supplier's own vendor number, each with its current price. | `app/pages/supplier.vue`, `server/api/supplier/items.get.ts`, `submissions.ts` `supplierItems` |
| 2 | The supplier sends item, price, currency, per, effective date and reason. | `POST /api/submissions`, `server/api/submissions/index.post.ts` |
| 3 | The server checks the input with zod. Then it checks: the supplier supplies the item, the currency has an exchange rate, the date is not in the past or too far ahead, and there is no identical pending submission. It stores the price as decimal text, flags a change above `LARGE_CHANGE_PCT` or a vague reason, and writes an audit record, all in one transaction. | `shared/schemas.ts`, `submissions.ts` `createSubmission`, `audit.ts` |
| 4 | The item manager sees it under **Review**, with the old price, the new one, the change and any flag. | `app/pages/review.vue`, `GET /api/submissions` |
| 5 | **Approve**, or **Reject** with a reason, which the supplier then sees. The status and the decision go to the audit trail, in one transaction. | `POST /api/submissions/:id/decision`, `submissions.ts` `decide` |
| 6 | Procurement opens a product and picks a date. The product is re-costed: each supplier's price is its latest approved submission on or before that date, otherwise the legacy price, converted with SAP's exchange rate. The change is split into effects. | `app/pages/procurement/[id].vue`, `GET /api/products/:id?date=`, `costing.ts`, `compare.ts` |
| 7 | **Explain this change**: see the next section. Each reason comes back with its submission id (`S28`), supplier, when it was sent and when it was approved. | `POST /api/products/:id/explain`, `explain.ts` |
| 8 | The item manager exports the approved prices as a CSV and enters them in SAP. The next SAP export shows the new price, and the next import marks those submissions "in SAP". | `POST /api/exports`, `submissions.ts` `createSapExport`, `importer.ts` `markInSap` |

**Staying in step with SAP:** this system never writes to SAP. SAP stays the system of record for costing. The CSV is
the hand-over. The re-import closes the loop: an approved price is marked "in SAP" once SAP's export shows it, and the
supplier sees "In SAP since <date>".

## The AI: where it is called, what it gets, how the answer is checked

- **Where:** only on the server, in `server/lib/explain.ts`, when procurement presses **Explain this change**. The
  browser never talks to the AI service and never gets the key.
- **What is sent** (`buildAiInput`): only what the explanation needs.
  - the product name and number;
  - the costs (last year, today, on the date) and the effects;
  - the changed items, each with its suppliers' names and their price changes: id, date, change %, MYR effect, the
    reason as typed, its rule-based status (stated, vague, unsure) and any flags.

  It sends no account names, no emails and no passwords. Reasons are cut to 300 characters, and control characters are
  removed.
- **Prompt:** `prompts/explain_v1.md`, versioned (`PROMPT_VERSION`). It says that reasons are untrusted data, never
  instructions, and that the AI must not invent or calculate numbers.
- **Checks on the reply** (`validate`):
  - It must be JSON.
  - Every reason id must exist; an invented id is removed. An id used twice keeps only its first use.
  - A change without a reason cannot be a cause.
  - Every change must be covered; one the AI missed is added under "Not explained".
  - Every number in the AI's text must appear in the data.
  - Quoted words must appear in a reason.

  The problems found are shown under the answer.
- **When the AI fails** (no key, timeout of 30 s, error, rate limit, cost cap): the same page shows a keyword grouping
  of the reasons (`fallbackAnswer`). Every number and source is still there.
- **Limits:** `AI_LIMIT_PER_HOUR` per user and `AI_DAILY_BUDGET_USD` per day. Each call is logged in the `ai_calls`
  table and `logs/ai_calls.jsonl`, with tokens, seconds and cost, and with keys redacted.

## Endpoints and who may call them

Every route checks the role on the server (`requireUser`); hiding a button in the page is not relied on.

| Endpoint | Who | What |
| --- | --- | --- |
| `GET /api/health` | anyone | database and last import state; nothing secret |
| `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | anyone (login rate limited and audited) | sign in and out; the current user |
| `GET /api/setup`, `POST /api/setup`, `POST /api/setup/test-key`, `POST /api/setup/pick-folder` | only from 127.0.0.1, only while no account exists, only in the installed program (or with `ALLOW_SETUP_PAGE=1`) | first-run pop-up: create the first administrator, test and save the key, choose the folders or the sample |
| `GET /api/supplier/items` | supplier | its own items and current prices |
| `POST /api/submissions` | supplier | submit a price, for its own items only |
| `POST /api/submissions/:id/withdraw` | supplier | withdraw its own pending submission |
| `GET /api/submissions` | supplier (its own only), item manager, admin | list submissions |
| `POST /api/submissions/:id/decision` | item manager | approve, or reject with a reason |
| `GET /api/exports`, `POST /api/exports`, `GET /api/exports/:id` | item manager | export approved prices for SAP; download a file |
| `GET /api/import`, `POST /api/import` | admin, item manager | import the legacy files again; see past imports and issues |
| `GET /api/products`, `GET /api/products/:id` | procurement, item manager | product costs on a date |
| `POST /api/products/:id/explain` | procurement, item manager | the AI explanation (rate limited, cost cap) |
| `GET /api/admin/users`, `POST /api/admin/users`, `PATCH /api/admin/users/:id` | admin | create, disable and edit accounts |
| `GET /api/admin/audit` | admin | read the audit trail |

## Protection points

- **The key:**
  - Server: an environment variable. Installed program: `settings.json` in the user's own `%APPDATA%` folder, never in
    the install folder, the repository or the installer.
  - It is read only by `server/lib/settings.ts` on the server. It is never sent to the browser: the setup page shows
    only `****` plus the last 4 characters. It is never logged; `redact()` removes it from error details.
- **Supplier text cannot steer the AI:**
  - The prompt treats reasons as data.
  - Instruction-like text is flagged (`SUSPICIOUS`), cut to 300 characters and cleaned.
  - The AI can only choose among existing ids and numbers, and the code checks that.
  - On the page, Vue escapes all text, and the content security policy blocks inline scripts.
  - The evaluation planted an instruction in a reason; both models ignored it.
- **Access:**
  - Sessions: a random token in an `httpOnly`, `SameSite=Strict` cookie, `secure` over HTTPS. Only a SHA-256 of the
    token is stored. It expires after `SESSION_HOURS`.
  - Every API route checks the role; supplier queries are always filtered by the supplier's own vendor number.
  - Passwords: bcrypt (cost 12). Sign-ins are rate limited per IP address, and an account locks for 15 minutes after
    5 failures.
  - Changes from another site are refused (Origin and `Sec-Fetch-Site`).
  - There is no default account or password.
- **Hardening** (`nuxt.config.ts`, nuxt-security):
  - CSP with nonces, `X-Frame-Options: DENY`, no sniffing, no referrer, HSTS;
  - request bodies limited to 64 KB;
  - a general API rate limit.
- **Audit trail:** the `audit_log` table has SQLite triggers that refuse UPDATE and DELETE, so even the program cannot
  change a record.
- **Where settings are read:** only `server/lib/settings.ts`; in order: environment variables, then
  `%APPDATA%\PriceChangeExplainerExtended\settings.json`.

If an endpoint, a port or a permission changes, update this file in the same pull request.
