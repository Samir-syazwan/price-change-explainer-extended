# Capacity (PR-15)

**Target:** 20 users at once; pages (not the AI answer) respond in under 1 second at the 95th percentile; the AI answer
shows progress and finishes in 30 seconds or falls back.

## Pages: measured

Run on 2026-12-07 on a Windows 11 laptop:
- **Server:** the **production build** (`node .output/server/index.mjs`), on a copy of the full demo database: 12
  products, 214 BOM lines, the full legacy import and the demo submissions.
- **Command:**

  ```powershell
  $env:LOADTEST_USER = "<procurement test account>"; $env:LOADTEST_PASSWORD = "<its password>"
  npm run load-test -- http://127.0.0.1:3111
  ```

- **What it does:** 20 simulated people for 30 seconds. Each one repeatedly opens the product list, a product's
  re-costed detail on a later date, and the health page, with about 1 second between clicks. That is far faster than a
  person who reads each page.
- **Raw output:** [load-test-raw.txt](load-test-raw.txt).

| Request | Count | Median ms | p95 ms | Max ms |
| --- | --- | --- | --- | --- |
| Product list (all 12 products re-costed) | 207 | 3 | 205 | 207 |
| Product detail on a date | 207 | 10 | 18 | 29 |
| Health | 207 | 2 | 11 | 25 |
| **All** | **621** | **3** | **19** | **207** |

18.5 requests a second, **0 errors**. **PASS:** the 95th percentile is 19 ms, far under 1,000 ms. The product list is
the slowest page, at most 207 ms, because it re-costs all 12 products when its cached copy is not yet built.

## The AI answer

- **Progress:** the button shows "Working… (up to 30 seconds)" while it waits.
- **Time limit:** one try of at most 30 seconds (`LLM_TIMEOUT_SECONDS=30`, `LLM_MAX_RETRIES=0`). After that, the page
  shows the keyword answer with every reason and its source.
- **Measured:** in the evaluation (`submission/evaluation.md`), 17 of 18 answers took 10 to 19 s. One took 54.8 s
  under the old 60-second limit; with the 30-second limit it falls back instead.
- **Rate limits:** each user may ask 30 AI answers an hour, and there is a daily cost cap.

## Why this is enough

- **Single process:** the whole system runs in one Node.js process with an embedded SQLite database.
- **Fast re-costing:** a product's detail is re-costed in about 10 ms (median above).
- **Cached list:** the product list is computed once per date and kept until an import or a decision changes the data
  (`server/lib/compare.ts`).
- **Rare writes:** writes (submissions, decisions, audit records) are a few per minute, and each write is one short
  transaction.

20 users is well within one process. For many more users, run the Docker image behind a reverse proxy (see
[runbook.md](runbook.md)); there is no state in memory that a restart would lose.
