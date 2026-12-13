-- Ravion Lead Finder - D1 schema
CREATE TABLE IF NOT EXISTS leads (
  id             TEXT PRIMARY KEY,          -- e.g. google:ChIJ...
  name           TEXT NOT NULL,
  category       TEXT NOT NULL,
  city           TEXT DEFAULT '',
  address        TEXT DEFAULT '',
  phone          TEXT DEFAULT '',
  whatsapp       TEXT DEFAULT '',
  website        TEXT DEFAULT '',
  website_status TEXT DEFAULT 'none',       -- none | social_only | has_website
  rating         REAL,
  reviews        INTEGER DEFAULT 0,
  price          TEXT DEFAULT '',
  branches       INTEGER DEFAULT 1,
  reach          INTEGER DEFAULT 0,
  tier           TEXT DEFAULT 'D · Small/New',
  lead_score     INTEGER DEFAULT 0,
  why            TEXT DEFAULT '',
  pitch          TEXT DEFAULT '',
  maps           TEXT DEFAULT '',
  source         TEXT DEFAULT 'google',
  first_found    TEXT,
  last_updated   TEXT,
  -- your columns (a new search never overwrites these)
  status         TEXT DEFAULT 'New',
  contacted_on   TEXT DEFAULT '',
  next_followup  TEXT DEFAULT '',
  notes          TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS leads_cat ON leads(category);
CREATE INDEX IF NOT EXISTS leads_status ON leads(status);

CREATE TABLE IF NOT EXISTS calls (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  day       TEXT NOT NULL,                  -- YYYY-MM-DD (Sri Lanka time)
  time      TEXT DEFAULT '',
  lead_id   TEXT DEFAULT '',
  business  TEXT DEFAULT '',
  category  TEXT DEFAULT '',
  city      TEXT DEFAULT '',
  phone     TEXT DEFAULT '',
  tier      TEXT DEFAULT '',
  outcome   TEXT NOT NULL,
  result    TEXT NOT NULL,                  -- success | fail | pending | no_answer | messaged
  note      TEXT DEFAULT '',
  followup  TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS calls_day ON calls(day);
CREATE UNIQUE INDEX IF NOT EXISTS calls_uniq ON calls(day, time, lead_id, outcome);

CREATE TABLE IF NOT EXISTS searches (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  ts         TEXT NOT NULL,
  month      TEXT NOT NULL,                 -- YYYY-MM, for the Google free-calls counter
  source     TEXT DEFAULT 'google',
  categories TEXT DEFAULT '',
  cities     TEXT DEFAULT '',
  calls      INTEGER DEFAULT 0,
  found      INTEGER DEFAULT 0,
  kept       INTEGER DEFAULT 0,
  added      INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);
