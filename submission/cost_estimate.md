# Cost estimate (Scenario 2)

Only one action uses the AI: **Explain this change** on the procurement page. Supplier submissions, approvals, the
re-costing, exports and imports do not call the AI and cost nothing to run.

## Run log

- **Log:** [`logs/ai_calls.jsonl`](../logs/ai_calls.jsonl), 21 calls on 2026-12-07:
  - 3 gpt-6-luna calls from the demo;
  - 9 gpt-6-luna and 9 gpt-4.1-mini calls from the evaluation run (`evaluation.md`).
- **Model in use:** `gpt-6-luna` (the setting `LLM_MODEL`).
- **Each log line holds:** the time, model, prompt version, the data sent, the reply, the tokens in and out, the
  seconds and the cost. It holds no key and no account data.

## Price

| Model | Input, per 1M tokens | Output, per 1M tokens |
| --- | --- | --- |
| gpt-6-luna | USD 0.10 | USD 0.50 |
| gpt-4.1-mini | USD 0.40 | USD 1.60 |

Source: OpenAI API pricing page, <https://developers.openai.com/api/docs/pricing>, read 2026-12-07.
The program uses `LLM_PRICE_INPUT_PER_M` and `LLM_PRICE_OUTPUT_PER_M` for the `cost_usd` field and for the daily cap.

## Tokens and cost per question

The 9 evaluation questions are full-size, with every supplier's 2027 price approved, so they are used as the typical
question. The 3 demo calls asked about one approved price each and were much smaller (1,154 tokens in).

| | gpt-6-luna (in use) | gpt-4.1-mini (compared) |
| --- | --- | --- |
| Tokens in per question (average; range) | 5,367 (4,518 to 5,704) | 5,368 |
| Tokens out per question (average) | 2,150 | 595 |
| Cost per question | 5,367 × 0.10 / 1M + 2,150 × 0.50 / 1M = **USD 0.0016** | 5,368 × 0.40 / 1M + 595 × 1.60 / 1M = USD 0.0031 |

**Check against the log:**
- **gpt-6-luna:** the log's own `cost_usd` for the 9 evaluation calls averages **USD 0.00161**, the same as the
  estimate (0% gap). All 12 gpt-6-luna calls together cost USD 0.0152.
- **gpt-4.1-mini:** its 9 calls were logged with the gpt-6-luna prices from `.env`, so their `cost_usd` field is too
  low. At gpt-4.1-mini's own price they cost USD 0.0279 in total, USD 0.0031 each, which matches the table.

## Per month

**Volume:** the company has 12 finished products, and suppliers send new prices mainly around the yearly price review.
- **Normal month:** a buyer checks each product a few times after approvals: about **150 questions**.
- **Price-review month:** every product is asked about after each batch of approvals: about **500 questions**.
- **Most possible:** the program refuses AI answers once a day's spend reaches `AI_DAILY_BUDGET_USD` (default USD 2),
  and allows each user at most 30 answers an hour (`AI_LIMIT_PER_HOUR`).

| Month | Questions | gpt-6-luna | gpt-4.1-mini |
| --- | --- | --- | --- |
| Normal | 150 | **USD 0.24** | USD 0.47 |
| Price-review month | 500 | **USD 0.81** | USD 1.55 |
| Cap reached every day (30 days × USD 2) | about 1,240 a day | USD 60.00 | USD 60.00 |

The AI service charges the user's own key. When the cap is reached, or the AI is off or fails, the page still answers
with the keyword grouping at no cost; only the theme wording is lost.
