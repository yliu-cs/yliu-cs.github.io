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

-- A place is a city, not a network address. Coordinates use a half-degree grid.
CREATE TABLE IF NOT EXISTS homepage_places (
  id INTEGER PRIMARY KEY,
  country TEXT NOT NULL,
  region TEXT NOT NULL,
  city TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  visitors INTEGER NOT NULL,
  views INTEGER NOT NULL,
  UNIQUE(country, region, city)
);
CREATE INDEX IF NOT EXISTS homepage_visible_places
  ON homepage_places(visitors DESC, id) WHERE visitors >= 1;
-- Retire the old three-visitor partial index after the replacement exists.
DROP INDEX IF EXISTS homepage_public_places;

-- PV follow the location of the request. UV use the first known city per day.
CREATE TABLE IF NOT EXISTS homepage_place_views (
  day TEXT NOT NULL,
  place INTEGER NOT NULL REFERENCES homepage_places(id),
  views INTEGER NOT NULL,
  PRIMARY KEY (day, place)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS homepage_place_first (
  day TEXT NOT NULL,
  tag TEXT NOT NULL,
  place INTEGER NOT NULL REFERENCES homepage_places(id),
  PRIMARY KEY (day, tag)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS homepage_first_browser ON homepage_place_first(tag, day);

-- Short-lived, keyed page-load identifiers. A retried visit can cross midnight.
CREATE TABLE IF NOT EXISTS homepage_receipts (
  receipt TEXT PRIMARY KEY,
  received_ms INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS homepage_receipt_time ON homepage_receipts(received_ms);
