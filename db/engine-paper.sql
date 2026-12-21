CREATE TABLE IF NOT EXISTS engine_paper_snapshots (
  book_version TEXT NOT NULL,
  session_date TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (book_version, session_date)
);
CREATE TABLE IF NOT EXISTS engine_paper_state (
  book_version TEXT PRIMARY KEY,
  last_date TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  body TEXT NOT NULL
);

