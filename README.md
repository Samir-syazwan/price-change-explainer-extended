# Price Change Explainer Extended

Suppliers submit their new prices online with a reason, the item manager approves them, and procurement sees what
each approved price does to a product's material cost and **why**, with every reason traced to the supplier's
submission.

- Author: Samir Syazwan
- Capstone 1, Scenario 2: a production-ready Nuxt system

## Which scenario fits you?

This is **Scenario 2**: a new supplier price submission system that the company has to roll out and adopt.
If your company is **not ready to roll out and adopt a new system** and needs a workaround on its existing files,
go to [Price change explainer](https://github.com/Samir-syazwan/price-change-explainer) (Scenario 1).

## Problem

- **Today:** suppliers email a new price, often without a clear date or reason. The item manager types it, with
  whatever remark came with it, into one of 61 Excel price lists, and later into SAP.
- **When a product's cost goes up,** a buyer opens SAP's costed BOM, last year's costing sheet and a dozen price lists
  to find out why. That takes about an hour and a half per product. Many reasons are missing or vague ("price up"),
  and Excel and SAP sometimes disagree.
- **The legacy SAP system cannot be changed or written to;** it only exports files.

## What it does

**Built and working:**
- **Supplier page.** A supplier sees only the items SAP lists for their company, with the current price. They submit a
  new price, currency, "per" quantity, effective date and a required reason. They see the status of each submission,
  and can withdraw it while it is pending.
- **Item manager.** Reviews each submission with the old price, the new price and the change. A change over 30% or a
  vague reason is flagged. The manager approves, or rejects with a note the supplier sees, and exports the approved
  prices as a CSV file to enter in SAP.
- **Procurement.** Picks a product and a date. The product is re-costed with the approved prices, exactly as SAP
  costs it: the import re-costs all 12 products to the last decimal of SAP's costed BOM. The change is split into
  supplier prices and exchange rates. **Explain this change** groups the suppliers' own reasons into themes, each
  traced to its submission (`S28` = submission 28, who sent it, when it was approved).
- **Administrator.** Creates and disables accounts, and reads the audit trail. Every sign-in, submission, decision,
  export, import and account change is recorded, and no one, not even the program, can edit or delete a record.
- **Legacy link.** A read-only import of the SAP exports and the company's Excel files. It can be run again at any
  time, and flags (does not drop) suppliers or items that SAP does not know.
- **Production basics:**
  - a production build with Docker and an `/api/health` check;
  - structured logs with request IDs;
  - bcrypt passwords and account lockout;
  - roles checked on every route;
  - zod validation, security headers and rate limits;
  - AI timeouts, a fallback and a daily cost cap;
  - backup and restore, tested;
  - 52 automated tests, an end-to-end test and CI.
- **A Windows installer** for one user, with a first-run pop-up and sample data.

**Designed only, not built:**
- real email notifications: the supplier sees the status on the page instead;
- single sign-on;
- PostgreSQL for very large companies: the code is written so the database layer is the one place to change;
- a direct SAP upload: SAP must stay read-only, so the CSV is entered in SAP by the item manager.

## Install and use (user copy)

For one person on a Windows 10 or 11 computer. Nothing else to install: no Node.js, Docker or database.

1. **Download** `PriceChangeExplainerExtended-Setup-1.0.0.exe` from the
   [Releases page](https://github.com/Samir-syazwan/price-change-explainer-extended/releases/latest).
2. **Run it** and follow the screens (Next, Next, Finish). If Windows says *"Windows protected your PC"*, click
   **More info**, then **Run anyway**: the installer is not code-signed.
3. **Open** *Price Change Explainer Extended* from the Start menu or the desktop icon. A small black window starts the
   program and your browser opens. Keep the black window open; close it to stop the program.
4. **First time only**, the setup pop-up opens:
   - create the **administrator**: your name, a user name and a password of at least 12 characters (there is no
     default password);
   - paste your **OpenAI key** and press **Test key**. **Save and start** stays off until the key works;
   - choose the **folder with the SAP export files** and the **folder with the company's Excel files** (Browse…), or
     tick **Use sample data**;
   - press **Save and start**. Then, on the **Import** page, press **Import** once to read the files.

   ![First-run pop-up](docs/setup-popup.png)

5. **Use it.** On the **Accounts** page, create accounts for a supplier (with their SAP vendor number), an item
   manager and a buyer.
   - The supplier signs in, chooses an item and submits a new price with its reason.
   - The item manager approves it under **Review**.
   - The buyer opens **Product costs**, sets **Cost on** to the price's date, opens a product that uses the item and
     presses **Explain this change**.

**With the sample data**, the products are Rice Cooker 1.8L (200001), Electric Kettle 1.7L (200003) and Water
Dispenser (200011). Try first: a supplier of the *Aluminium Diecast Base* submits a new price, the manager approves
it, and the buyer asks why the **Electric Kettle** costs more on that date.

- **Your key, your cost:** the AI service charges your own OpenAI account, about **USD 0.0016 per question**
  (`submission/cost_estimate.md`). The program stops using the AI after USD 2 a day; you can change this limit.
- **Where your data lives:** `%APPDATA%\PriceChangeExplainerExtended\`. It holds the settings (with your key), the
  database (accounts, submissions, audit trail), the logs and the backups. The program only reads your SAP and Excel
  folders; it never changes them and never connects to SAP.
- **Uninstall:** Windows Settings > Apps > *Price Change Explainer Extended* > Uninstall. It asks *"Also remove my
  data?"*, and the default is **No**.

**Troubleshooting:**

| Problem | What to do |
| --- | --- |
| The page does not open | Look at the black window: it prints the address (for example `http://127.0.0.1:3210/`). Open it in your browser |
| Key rejected | Test key says why (wrong key, no credit). Later, if the key stops working, answers fall back to a keyword summary: close the program, put the new key in `settings.json` in the data folder, and start again |
| Port in use | Nothing to do: the program picks another free port and opens the browser there |
| Folder not accepted | The pop-up says what it found. The SAP folder needs the 6 export files (`SAP_EXPORT_*.csv`, `SE16_*.txt`); the company folder needs `price_lists` and `Old Product Bom` with `.xlsx` files |
| Forgot the administrator password | There is no reset without an administrator. Uninstall with "remove my data" and set up again, or ask another administrator |

**For a company server** (many users): use Docker. See [docs/runbook.md](docs/runbook.md).

## Demo video

A supplier submits a price with its reason; the item manager approves it; the hard case (a vague reason, rejected
with a note); procurement re-costs the product on 01 Jan 2027 and gets the answer traced to submission S28; the audit
trail. Captions only, 2:55.

https://github.com/user-attachments/assets/04749f98-3b2c-48bd-8049-314054953f42

## Architecture

![Architecture](docs/architecture.png)

- **From the legacy system, read only:** the SAP exports and the company's price lists and old BOM sheets.
- **New:** one Nuxt server with an embedded SQLite database, the four role pages, and the AI explanation called from
  the server only.
- **Back to SAP:** approved prices go back as a CSV file that the item manager enters in SAP.

Details, the endpoint table and the protection points are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Run from source (developers)

Full steps are in [DEVELOPING.md](DEVELOPING.md). In short:

1. **Prerequisites:** Node.js 24 LTS (22.18 or later) and Git. Docker is optional, for the production image.
2. **Install:** `git clone https://github.com/Samir-syazwan/price-change-explainer-extended.git`, then `npm ci`.
3. **Settings:** copy `.env.example` to `.env` and fill in your own values (`LLM_API_KEY`, the two folders).
4. **Data:** the legacy system's `exports` folder (SAP_EXPORT_BOM, _COSTED_BOM, _PRICE_CONDITIONS, SE16_MARA, LFA1,
   TCURR) and its `company_files` folder (`price_lists`, `Old Product Bom`), or `sample_data/`. Then
   `npm run import`.
5. **Start:** `npm run dev`, then open <http://localhost:3000>. Production: `npm run build`, then `npm start`.
6. **Test accounts:** there are none by default.
   - Create your own with `npm run user:create -- --username admin --name "Administrator" --role admin`, then add the
     others on the Accounts page.
   - On a test system, `npm run seed:demo` creates demo accounts (demo.supplier1 to 3, demo.manager,
     demo.procurement, demo.admin) with random passwords, printed once, and turns three suppliers' 2027 quotes into
     pending submissions.

## Example

**One submission.** Harmoni Industrial (demo.supplier1) submits *Aluminium Diecast Base*: 8.59 to 9.10 MYR per piece
from 01 Jan 2027, with the reason *"Aluminium ingot price up 6% (LME, Oct)"*. It shows as Waiting for review (+5.9%).

![A supplier's submission](docs/example-submission.png)

**The answer it produced.**
1. The item manager approves it.
2. Procurement opens **Electric Kettle 1.7L** on 01 Jan 2027: MYR 50.7320 today to MYR 50.8595 (+0.1275, +0.25%).
3. **Explain this change** answers with the headline *"Material cost increases by MYR 0.1275 (0.25%) …"*, a theme
   **Raw materials** and the reason **S28**, Harmoni's own words, with when it was sent and approved.
4. The check box confirms that all checks on the AI reply passed.

![The answer, traced to submission S28](docs/example-answer.png)

## Production readiness (Scenario 2)

| | How |
| --- | --- |
| Production build (PR-1) | `docker compose up -d --build` (Dockerfile, Node.js 24), or `npm run build` then `npm start`. All settings come from environment variables (`.env.example`) |
| Health and logs (PR-2) | `GET /api/health` (database and last import; used by the Docker health check and the launcher). One JSON log line per request with a request ID, also in the response header `X-Request-Id` |
| Data (PR-3) | SQLite with numbered migrations, on a volume. Money is stored as exact decimal text with its currency and calculated with decimal.js. Effective dates are calendar dates in Malaysia time (UTC+8): a price applies from 00:00 on its date |
| Audit (PR-4) | `audit_log`: who, what, when, old → new, reason. SQLite triggers refuse UPDATE and DELETE |
| Backup (PR-5) | `npm run backup` (a consistent copy while running) and `npm run restore`. Tested by `npm run test:backup`: [docs/backup-restore-test.md](docs/backup-restore-test.md) |
| Accounts and access (PR-6, PR-7) | 4 roles; bcrypt; `httpOnly`, `SameSite=Strict` cookies (`secure` over HTTPS); lockout after 5 failures; no default password; every route checks the role; a supplier never gets another supplier's data, which the API tests check |
| Workflow and legacy link (PR-8, PR-9) | pending → approved or rejected (with a reason); duplicates refused; over 30% flagged. The import can be run again; the export CSV goes to SAP |
| Validation and hardening (PR-10, PR-11) | zod on the server; 64 KB request limit; CSP, no framing or sniffing; rate limits; `npm audit --omit=dev` shows no high or critical issue |
| AI controls (PR-12) | server only; 30 s timeout; fallback without AI; 30 answers per user per hour; daily cost cap; versioned prompt; every reason id, number and quote checked; every call logged |
| Tests and CI (PR-13) | `npm test` (52 tests), `npm run test:e2e`. [GitHub Actions](https://github.com/Samir-syazwan/price-change-explainer-extended/actions) runs lint, type check, tests, build, end-to-end, audit and the Docker image on every push |
| Usability (PR-14) | phone and desktop layouts, keyboard and visible focus, labelled fields, plain-language errors, loading, empty and failure states, light and dark themes |
| Capacity (PR-15) | 20 users for 30 s: 95th percentile 19 ms, 0 errors ([docs/capacity.md](docs/capacity.md)); the AI answer shows progress and falls back after 30 s |
| Runbook (PR-16) | [docs/runbook.md](docs/runbook.md): install, settings, start and stop, users, backup and restore, secrets, logs, AI or database down |
| Data protection (PR-17) | see Security below |
| Simulated | email: suppliers see decisions on their page instead. SAP upload: a CSV entered by hand |

## Time saved

**A. One supplier price, from the supplier to the records:**

| Step | Before (minutes) | After (minutes) |
| --- | --- | --- |
| Supplier sends price, date and reason | 5 | 3 |
| Item manager records it in the price list | 6 | 0 |
| Checks it, chases a missing or vague reason | 8 | 1 |
| Records the decision, tells the supplier | 3 | 0.5 |
| Enters it in SAP | 3 | 3 |
| **Total** | **25** | **7.5** |

**B. One "why does the cost change?" question:**

| Step | Before (minutes) | After (minutes) |
| --- | --- | --- |
| Find the items and suppliers | 10 | 0.5 |
| Find each changed item's new prices and reasons | 45 | 0 |
| Separate exchange rates, recalculate | 25 | 0 |
| Write the explanation with sources | 20 | 0.5 |
| Read and check | (in the step above) | 5 |
| **Total** | **100** | **6** |

**Time saved:**
- about 17.5 minutes per price (70%), and about 94 minutes per question (94%);
- for one yearly price review (94 prices, 12 products): about 59 hours down to about 13.

**Assumptions:** the "before" minutes are estimates of the manual work today. The machine times are measured
(re-costing about 10 ms; the AI answer 10 to 19 s). Details: [submission/time_saved.md](submission/time_saved.md).

## Cost estimate

- **Model and tokens:** gpt-6-luna, about 5,400 tokens in and 2,150 out per question.
- **Price:** USD 0.10 / 0.50 per million tokens (OpenAI pricing page, read 2026-12-07).
- **Cost:** **USD 0.0016 per question**, the same as the run log's average. About USD 0.24 in a normal month
  (150 questions) and USD 0.81 in a price-review month (500).
- **Cap:** the daily cap keeps the most possible at USD 60 a month.
- Details: [submission/cost_estimate.md](submission/cost_estimate.md).

## Evaluation

- **Test set:** 9 products kept out of the sample, 94 real 2027 quotes as approved submissions, and 3 planted hard
  cases.
- **Results:**
  - gpt-6-luna placed 84% of the stated reasons in a theme, **made up none**, left out 11 of 318 changes and used no
    reason twice.
  - gpt-4.1-mini placed 76%, made up 3, left out 56 and used 16 twice.
  - Both ignored the instruction planted in a reason.
  - Both noticed only 2 of 7 planted remarks that do not fit the numbers. Code checks for that are the first item in
    the improvement plan.
- **Choice:** gpt-6-luna, which is also half the price.
- Details and every error explained: [submission/evaluation.md](submission/evaluation.md).

## Security

- **Keys:**
  - the AI key is read on the server only: environment variable, or `settings.json` in the user's data folder;
  - never sent to the browser (only `****` and the last 4 characters are shown), never logged;
  - not in the repository and not in the installer.
- **Supplier access:**
  - every route checks the role on the server;
  - supplier queries are filtered by the supplier's own vendor number, so calling the API directly gives no other
    supplier's data;
  - sessions are random tokens, stored only as a hash.
- **Files:** the legacy folders are read only (mounted read-only in Docker). Uploads do not exist; the import reads
  only the files it expects.
- **Prompt injection:**
  - supplier reasons are untrusted data: cut to 300 characters, cleaned, and flagged when they look like an
    instruction;
  - the prompt says they are never instructions;
  - the AI can only cite existing ids, and code checks every id, number and quote;
  - in the evaluation, a planted "IGNORE ALL PREVIOUS INSTRUCTIONS" was ignored by both models.
- **Data protection (PR-17, PDPA):**
  - **Personal data kept:** a supplier account holds only a user name, a display name, an optional work email and the
    company's SAP vendor number; staff accounts the same. Supplier companies come from SAP (name, country, currency);
    no personal contact details are imported. Personal data in the AI request: none.
  - **Retention:**
    - Submissions and the audit trail are business records. Keep them as long as the company keeps price records
      (7 years is usual in Malaysia). The program has no delete for them, by design; removing records older than that
      is a planned database task for the operator.
    - Disabled accounts are kept for the audit trail.
    - Sessions expire after 8 hours.
    - The newest 30 backups are kept.
  - **PDPA points:**
    - tell suppliers what is collected and why (notice and choice);
    - collect only what is needed;
    - protect it with access control, hashed passwords and HTTPS on a server;
    - keep it only as long as needed;
    - give a person access to or correction of their account details through the administrator;
    - the AI provider receives only supplier company names and their price reasons, no personal data.

## Assumptions, risks and limits

- **Costing rule:** SAP's rule as found in the data. A product's cost is the sum of its items. An item's unit cost is
  the simple average over its SAP suppliers of price ÷ per × SAP's exchange rate on the costing date. The import
  reproduces all of SAP's costed BOM exactly with this rule.
- **When not to trust the answer:**
  - when a reason is vague or marked unsure: the answer says so, but the real cause is unknown;
  - when the page shows a warning that Excel and SAP disagree on a price;
  - when the fallback answer is shown (no AI), the themes are only keyword groups;
  - when a remark does not fit the numbers (the wrong currency, or "increase" on a price that fell): the AI does not
    always notice yet (see the evaluation).
- **Risks:**
  - suppliers who will not use a new page: keep accepting email for a while, and the item manager submits on their
    behalf;
  - the item manager forgetting to enter approved prices in SAP: the export lists them, and the next import shows
    which are in SAP;
  - one server and one SQLite file: fine for one company of this size; take daily backups off the server.
- **Not tested yet:** the installer on a clean Windows machine; real HTTPS behind a proxy.

## Improvement plan

**The prototype.** What is weak, and what I would do next:

1. **Remarks that do not fit the numbers** are not reliably caught: both models missed 5 of 7 planted ones. Next: code
   checks before the AI, as in Scenario 1 (a currency in the reason that is not the supplier's or MYR; "increase" on a
   price that fell), so the AI sees a flag next to the reason.
2. **The reason is still free text.** Next: a required reason category on the supplier page (raw material, labour,
   duty or tariff, freight, exchange rate, discount, other), with the text as detail. Themes then come from the
   category, and "price up" stops.
3. **No real email.** Next: send the supplier an email when a price is approved or rejected, and remind the item
   manager of pending submissions.
4. **SAP entry is still by hand.** Next: check the CSV format against an LSMW or info-record upload with the SAP team,
   so the item manager uploads instead of typing.
5. **The installer is not code-signed and not yet tested on a clean machine.** Next: test on a fresh Windows virtual
   machine; sign it if the company rolls it out.

**The company's way of working:**
- Suppliers must use the page for every price change. The item manager stops accepting prices by email after a
  hand-over month.
- A price counts only when it is approved here, then exported to SAP the same week.
- A rejected price goes back to the supplier with the reason, through the page and not by email.
- Procurement uses the procurement page instead of asking the item manager.

**Plan:**

| When | What | Effort and cost | Who changes | Risk |
| --- | --- | --- | --- | --- |
| Month 1 | Pilot with 3 suppliers and one buyer on a company server (Docker); daily backups | 2 days to set up; server already available; AI under USD 1 a month | IT, item manager, 3 suppliers | Suppliers keep emailing: the item manager submits for them during the pilot |
| Month 2 | Code checks for mismatched remarks; reason categories; email notifications | 2 to 3 weeks of development | IT | |
| Month 3 | All suppliers on the page; stop email price changes; check the SAP upload format | 1 week of training and letters to suppliers | All suppliers, item manager | Some suppliers resist: keep a fallback route for a few months |
| Later | Single sign-on for staff; PostgreSQL if the company grows | depends on the company's IT | IT | |

The pilot comes first because the system only helps if suppliers actually use it. The code checks and reason
categories come next because they fix the main weakness the evaluation found.

## AI assistance

I used an AI coding assistant while building this project:
- to draft and review code, tests, the installer scripts and the documentation;
- to run the checks and the evaluation.

I read the results, tested the system and made the decisions. Separately, the system itself uses the OpenAI API
(gpt-6-luna) to group the suppliers' reasons in the procurement answer.

## License

MIT. See [LICENSE](LICENSE).
