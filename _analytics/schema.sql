-- Compatible with the original homepage counter. Keep past daily aggregates.
CREATE TABLE IF NOT EXISTS homepage_counts (
  day TEXT PRIMARY KEY,
  views INTEGER NOT NULL,
  visitors INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS homepage_seen (
  day TEXT NOT NULL,
  tag TEXT NOT NULL,
  last_ms INTEGER NOT NULL,
  PRIMARY KEY (day, tag)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS homepage_browser ON homepage_seen(tag);
