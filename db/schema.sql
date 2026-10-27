-- Run once per database:  turso db shell <name> < db/schema.sql
-- Lists and objects are JSON text; SQLite has no arrays.

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  device_id TEXT NOT NULL,
  name TEXT NOT NULL,
  path TEXT,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS events_created_at ON events (created_at);

CREATE TABLE IF NOT EXISTS screening_submissions (
  id INTEGER PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  device_id TEXT NOT NULL,
  birth_date TEXT,
  birth_date_type TEXT,
  gender TEXT,
  height REAL,
  weight REAL,
  bmi REAL,
  is_pregnant TEXT,
  smoking_status TEXT,
  pack_years REAL,
  years_since_quit REAL,
  risk_factors TEXT NOT NULL,
  recommendations TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS screening_submissions_created_at ON screening_submissions (created_at);
