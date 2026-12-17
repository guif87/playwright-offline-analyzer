PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS traces (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  file_size INTEGER NOT NULL,
  modified_at TEXT NOT NULL,
  indexed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  event_count INTEGER NOT NULL DEFAULT 0,
  title TEXT,
  browser_name TEXT,
  error TEXT
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  trace_id INTEGER NOT NULL REFERENCES traces(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  timestamp REAL,
  payload_json TEXT NOT NULL,
  UNIQUE(trace_id, ordinal)
);

CREATE INDEX IF NOT EXISTS events_by_type ON events(event_type);
CREATE INDEX IF NOT EXISTS events_by_time ON events(trace_id, timestamp);
