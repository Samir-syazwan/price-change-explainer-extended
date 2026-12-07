# Design notes (Scenario 2): decisions made before building

These notes record the choices behind the system. ARCHITECTURE.md describes the finished result.

## Stack

| Part | Choice | Why |
| --- | --- | --- |
| Web page and back end | Nuxt 4 (Vue 3, TypeScript), server routes in `server/api` | required by the brief; one project does everything |
| Runtime | Node.js 24 LTS (22.13 or later works) | built-in `node:sqlite`, so there is no native database driver to compile or bundle |
| Database | SQLite file (`DATABASE_PATH`, default `.data/app.sqlite`), schema in numbered SQL migrations | embedded (installer), on a volume (Docker), survives restarts; `VACUUM INTO` gives a consistent backup |
| Money | stored as decimal **text** (`"0.7637"`), calculated with `decimal.js` | exact decimals, never floating point (PR-3) |
| Passwords | `bcryptjs` (bcrypt, cost 12) | bcrypt as PR-6 asks; pure JavaScript, nothing to compile |
| Validation | `zod` schemas in `shared/`, used by the page and the server | same rules in both places (PR-10) |
| Excel reading | `exceljs` | the legacy price lists and old BOM sheets are .xlsx |
| AI | `openai` package, called from the server only | as Scenario 1; the key never reaches the browser |
| Headers, CSP | `nuxt-security` | content security policy with nonces for Nuxt's own scripts, plus the other headers (PR-11) |
| Tests | Vitest (unit), Playwright (end-to-end, using the installed Edge locally and Chromium in CI) | PR-13 |

## The legacy link (PR-9)

SAP's price export rounds prices to 2 decimals (`0,76` when the price is `0.7637`), so SAP's own cost cannot be rebuilt
from SAP alone. The import job reads, read only:

- SAP exports: BOM, costed BOM (today's cost per item and product), price conditions (which supplier supplies which
  item: SAP decides), SE16 materials, vendors and exchange rates;
- the company's price lists: the exact price behind each SAP price (and the 2026 remarks, kept as the legacy history);
- the old product BOM sheets: last year's cost.

Rule found in Scenario 1 and re-checked by the import: unit cost = simple average over the item's SAP suppliers of
price / per x the SAP exchange rate valid on the costing date (01.12.2026). The price list gives the exact price; where
it disagrees with SAP beyond rounding, SAP's price is used and the disagreement is flagged. The import then re-costs
every product and compares it with SAP's costed BOM: the result is shown on the procurement page and in `/api/health`.

The import can be run again at any time (`npm run import`, or the button on the administration page). It replaces
the legacy tables in one transaction and never touches submissions, accounts or the audit trail. A supplier or item
in the files that SAP does not know is listed as an import issue, not dropped.

SAP is never written to. Approved prices are exported as a CSV file for the item manager to enter in SAP (ME12 / info
record upload). The next SAP export then shows the new price, and the import marks those submissions as "in SAP".

## Prices over time

A supplier's price for an item on a date = its latest approved submission with an effective date on or before that
date; otherwise the legacy price (price list, checked against SAP). The procurement page re-costs a product on a date
the user picks (default: SAP's costing date) and compares three costs: last year's (old BOM sheet), today's (SAP's
costed BOM) and the re-costed one with approved submissions.

## Roles (PR-6, PR-7)

| Role | Can |
| --- | --- |
| supplier | see its own items (from SAP's price conditions) and prices; submit; see its own submissions |
| item manager | see every submission; approve or reject with a reason; export approved prices for SAP; run the import |
| procurement | the procurement page and the AI answer |
| administrator | create and disable accounts, see the audit trail |

Every server route checks the role. Supplier queries are always filtered by the supplier's own vendor number on the server.

## Workflow (PR-8)

`pending` -> `approved` or `rejected` (rejection needs a reason) -> an approved price takes effect on its effective
date. A second identical pending submission (same supplier, item, effective date) is refused. A change of more than
30% from the latest price (setting `LARGE_CHANGE_PCT`) is flagged for the item manager. Suppliers see the status.

## Audit trail (PR-4)

`audit_log` table: who, what, when, old and new value, reason. SQLite triggers refuse any UPDATE or DELETE on it, so
the application cannot change or remove a record.

## AI (PR-12)

Same design as Scenario 1: code calculates, the AI groups the submitted reasons into themes and cites them by id; the
reply is checked (ids exist, blank or vague reasons are not used as explanations, every change is covered, numbers come
from the data); fallback answer without AI; per-user limit and a daily cost cap; prompts versioned in `prompts/`; every
call logged. Each reason is traced to its submission: supplier, date submitted, effective date.

## Two ways to run

| | Server (operator) | Windows installer (single user) |
| --- | --- | --- |
| Start | `docker compose up -d`, or `npm ci && npm run build && npm start` | Start menu shortcut |
| Settings | environment variables (`.env.example`) | first-run pop-up -> `%APPDATA%\PriceChangeExplainerExtended\settings.json` |
| First administrator | `npm run user:create -- --role admin` | the first-run pop-up |
| Database | volume `/data/app.sqlite` | `%APPDATA%\PriceChangeExplainerExtended\app.sqlite` |
