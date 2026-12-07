# Time saved (draft for the README)

> **To do before handing in:** the "Before" minutes are my estimates. Time one price change by hand (or ask the item
> manager and a buyer how long it takes) and replace them. The machine times in the "After" column are measured.

Scenario 2 changes two jobs: getting a supplier's new price into the company's records, and answering procurement's
"why does this product's cost change?" afterwards.

**Assumptions** (from the real data):
- Suppliers sent 94 dated 2027 prices with a remark for the 12 products, about 8 per product.
- A product has about 18 items, each with about 4 suppliers.
- Today a price arrives by email; the item manager types it with the remark into that item's Excel price list (61
  files, 4 layouts) and later into SAP.
- The person knows SAP and Excel.

## A. One supplier price change, from the supplier to the records

| Step | Before (minutes) | After (minutes) |
| --- | --- | --- |
| 1. Supplier tells the company the new price and why | 5 (email, often without a clear date or reason) | 3 (supplier page: item, price, date, reason, all required and checked) |
| 2. Item manager finds the right price list and row, types price, date and remark | 6 | 0 (stored on submit) |
| 3. Checks the change against the old price; chases a missing or vague reason by email | 8 | 1 (old price, new price and change % shown; vague reasons and big changes flagged) |
| 4. Records the decision and tells the supplier | 3 | 0.5 (Approve, or Reject with a note the supplier sees) |
| 5. Enters the price in SAP | 3 | 3 (unchanged: SAP cannot be written to; the export file lists every approved price) |
| **Total per price** | **25** | **7.5** |

## B. One "why does the cost change?" question

| Step | Before (minutes) | After (minutes) |
| --- | --- | --- |
| 1. Find the product's items and suppliers (SAP BOM, costed BOM) | 10 | 0.5 (pick the product and the date) |
| 2. Find each changed item's new prices and remarks (about 15 items × 3 min) | 45 | 0 (re-costed on the chosen date in about 10 ms, measured, `docs/capacity.md`) |
| 3. Separate exchange rates from real supplier changes; recalculate the cost | 25 | 0 (done by code) |
| 4. Write the explanation with the source of each reason | 20 | 0.5 (**Explain this change**: 10 to 19 s, measured, `submission/evaluation.md`) |
| 5. Read and check the answer | (part of step 4) | 5 |
| **Total per question** | **100** | **6** |

**Time saved:**
- **Per supplier price:** about 17.5 minutes (70%).
- **Per question:** about 94 minutes (94%).
- **For one price review** (94 prices and 12 product questions): about 59 hours by hand (94 × 25 + 12 × 100 minutes) against about 13 hours (94 × 7.5 + 12 × 6) with
  the system.

The "after" human steps (choosing, reading, checking) are my estimates of the clicks and reading involved. Time them
while recording the demo video and update this table.
