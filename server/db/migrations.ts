// Database schema migrations, applied in order at start-up (server/lib/db.ts) and by the scripts.
// Add a new entry for every change; never edit one that has been released.
// Money is decimal TEXT; effective dates are YYYY-MM-DD in Malaysia time (Asia/Kuala_Lumpur); timestamps are UTC ISO-8601.

export interface Migration { id: number, name: string, sql: string }

export const MIGRATIONS: Migration[] = [
  {
    id: 1,
    name: 'init',
    sql: `
-- 001: first schema.
-- Money is stored as decimal TEXT (for example '0.7637') and calculated with decimal.js: never floating point.
-- Dates are ISO text: effective dates 'YYYY-MM-DD' (Malaysia time, Asia/Kuala_Lumpur), timestamps UTC ISO-8601.

-- ---------- accounts ----------
CREATE TABLE users (
  id              INTEGER PRIMARY KEY,
  username        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name    TEXT NOT NULL,
  email           TEXT,                                  -- work email only (PR-17)
  role            TEXT NOT NULL CHECK (role IN ('supplier', 'item_manager', 'procurement', 'admin')),
  vendor_id       TEXT,                                  -- suppliers only: their SAP vendor number
  password_hash   TEXT NOT NULL,
  disabled        INTEGER NOT NULL DEFAULT 0,
  failed_logins   INTEGER NOT NULL DEFAULT 0,
  locked_until    TEXT,
  created_at      TEXT NOT NULL,
  last_login_at   TEXT,
  CHECK ((role = 'supplier') = (vendor_id IS NOT NULL))
);

CREATE TABLE sessions (
  id_hash     TEXT PRIMARY KEY,                          -- SHA-256 of the cookie value; the value itself is never stored
  user_id     INTEGER NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

-- ---------- legacy data, replaced by each import (read-only copies of the exported files) ----------
CREATE TABLE import_runs (
  id            INTEGER PRIMARY KEY,
  started_at    TEXT NOT NULL,
  finished_at   TEXT,
  started_by    TEXT NOT NULL,
  exports_dir   TEXT NOT NULL,
  company_dir   TEXT NOT NULL,
  ok            INTEGER NOT NULL DEFAULT 0,
  summary       TEXT                                     -- JSON: counts, re-costing check
);

CREATE TABLE import_issues (
  id          INTEGER PRIMARY KEY,
  run_id      INTEGER NOT NULL REFERENCES import_runs(id),
  severity    TEXT NOT NULL CHECK (severity IN ('error', 'warning', 'info')),
  file        TEXT NOT NULL,
  sheet       TEXT,
  row         INTEGER,
  message     TEXT NOT NULL
);

CREATE TABLE vendors (
  vendor_id   TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  country     TEXT,
  currency    TEXT,
  source      TEXT NOT NULL
);

CREATE TABLE items (
  item_id     TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  material_group TEXT,
  uom         TEXT,
  source      TEXT NOT NULL
);

CREATE TABLE products (
  product_id        TEXT PRIMARY KEY,
  description       TEXT NOT NULL,
  sap_material_cost TEXT,                                -- today's cost from SAP's costed BOM
  sap_costing_date  TEXT,
  old_material_cost TEXT,                                -- last year's frozen cost (Old Product BOM sheet)
  old_costing_date  TEXT,
  old_source        TEXT
);

CREATE TABLE bom_lines (
  product_id    TEXT NOT NULL REFERENCES products(product_id),
  item_no       TEXT NOT NULL,
  item_id       TEXT NOT NULL,
  qty           TEXT NOT NULL,
  sap_unit_cost TEXT,                                    -- SAP's costed BOM
  sap_value     TEXT,
  old_unit_cost TEXT,                                    -- last year's sheet
  old_ext_cost  TEXT,
  source        TEXT NOT NULL,
  PRIMARY KEY (product_id, item_no)
);

-- SAP's price conditions (info records). They decide WHICH suppliers are in an item's cost on a date.
-- SAP's export shows prices with 2 decimals only, so the exact price comes from the price lists (legacy_prices).
CREATE TABLE sap_prices (
  id          INTEGER PRIMARY KEY,
  item_id     TEXT NOT NULL,
  vendor_id   TEXT NOT NULL,
  price       TEXT NOT NULL,
  currency    TEXT NOT NULL,
  per         INTEGER NOT NULL,
  valid_from  TEXT NOT NULL,
  valid_to    TEXT NOT NULL,
  source      TEXT NOT NULL
);
CREATE INDEX sap_prices_lookup ON sap_prices(item_id, vendor_id, valid_from);

-- Last year's supplier prices, as frozen on each Old Product BOM sheet
CREATE TABLE old_supplier_prices (
  id          INTEGER PRIMARY KEY,
  product_id  TEXT NOT NULL,
  item_id     TEXT NOT NULL,
  vendor_id   TEXT,                                      -- NULL when the sheet's name matches no SAP vendor (flagged)
  supplier    TEXT NOT NULL,                             -- the name as written on the sheet
  price       TEXT,
  currency    TEXT,
  per         INTEGER,
  source      TEXT NOT NULL
);

-- Legacy prices over time: the exact price list price, checked against SAP's (2-decimal) price condition
CREATE TABLE legacy_prices (
  id              INTEGER PRIMARY KEY,
  item_id         TEXT NOT NULL,
  vendor_id       TEXT NOT NULL,
  price           TEXT NOT NULL,
  currency        TEXT NOT NULL,
  per             INTEGER NOT NULL,
  effective_date  TEXT NOT NULL,
  reason          TEXT,                                  -- the remark the item manager typed (legacy history)
  sap_price       TEXT,                                  -- SAP's price condition on that date, if any
  conflict        TEXT,                                  -- why Excel and SAP disagree, if they do
  source          TEXT NOT NULL                          -- file, sheet, row
);
CREATE INDEX legacy_prices_lookup ON legacy_prices(item_id, vendor_id, effective_date);

CREATE TABLE fx_rates (
  currency    TEXT NOT NULL,
  valid_from  TEXT NOT NULL,
  rate        TEXT NOT NULL,                             -- MYR per 1 unit of currency
  source      TEXT NOT NULL,
  PRIMARY KEY (currency, valid_from)
);

CREATE TABLE old_fx_rates (                              -- each old BOM sheet has its own rates
  product_id  TEXT NOT NULL,
  currency    TEXT NOT NULL,
  valid_from  TEXT NOT NULL,
  rate        TEXT NOT NULL,
  source      TEXT NOT NULL,
  PRIMARY KEY (product_id, currency, valid_from)
);

-- ---------- the new system's own data (never touched by an import) ----------
CREATE TABLE submissions (
  id              INTEGER PRIMARY KEY,
  vendor_id       TEXT NOT NULL,
  item_id         TEXT NOT NULL,
  price           TEXT NOT NULL,
  currency        TEXT NOT NULL,
  per             INTEGER NOT NULL CHECK (per IN (1, 100, 1000)),
  effective_date  TEXT NOT NULL,
  reason          TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  previous_price  TEXT,                                  -- latest price per unit in this currency when submitted
  change_pct      TEXT,
  flagged         INTEGER NOT NULL DEFAULT 0,            -- change above LARGE_CHANGE_PCT
  flag_note       TEXT,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
  submitted_by    INTEGER NOT NULL REFERENCES users(id),
  submitted_at    TEXT NOT NULL,
  decided_by      INTEGER REFERENCES users(id),
  decided_at      TEXT,
  decision_reason TEXT,
  exported_at     TEXT,                                  -- put in an export file for SAP
  export_id       INTEGER REFERENCES sap_exports(id),
  in_sap_at       TEXT                                   -- seen in a later SAP export
);
CREATE INDEX submissions_vendor ON submissions(vendor_id, submitted_at);
CREATE INDEX submissions_status ON submissions(status);
-- double submissions: one open submission per supplier, item and effective date
CREATE UNIQUE INDEX submissions_one_pending ON submissions(vendor_id, item_id, effective_date) WHERE status = 'pending';

CREATE TABLE sap_exports (
  id          INTEGER PRIMARY KEY,
  created_at  TEXT NOT NULL,
  created_by  INTEGER NOT NULL REFERENCES users(id),
  file_name   TEXT NOT NULL,
  rows        INTEGER NOT NULL,
  content     TEXT NOT NULL                              -- the CSV as exported, kept for re-download
);

-- ---------- audit trail: append only (PR-4) ----------
CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY,
  at          TEXT NOT NULL,
  actor_id    INTEGER,
  actor       TEXT NOT NULL,                             -- username at the time, or 'system'
  action      TEXT NOT NULL,                             -- login, login_failed, submission_created, approved, ...
  entity      TEXT,
  entity_id   TEXT,
  old_value   TEXT,                                      -- JSON
  new_value   TEXT,                                      -- JSON
  reason      TEXT,
  request_id  TEXT
);
CREATE INDEX audit_at ON audit_log(at);
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;

-- ---------- AI calls (PR-12) ----------
CREATE TABLE ai_calls (
  id              INTEGER PRIMARY KEY,
  at              TEXT NOT NULL,
  user_id         INTEGER REFERENCES users(id),
  product_id      TEXT NOT NULL,
  model           TEXT NOT NULL,
  prompt_version  TEXT NOT NULL,
  mode            TEXT NOT NULL,                         -- ai or fallback
  fallback_reason TEXT,
  input_tokens    INTEGER,
  output_tokens   INTEGER,
  cost_usd        TEXT,
  seconds         REAL
);
CREATE INDEX ai_calls_at ON ai_calls(at);
`,
  },
]
