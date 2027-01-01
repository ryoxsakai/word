-- Separate single-owner review workspace; never mutates the idiom catalog.
CREATE TABLE crossover_idiom_selection_draft (
  owner_key TEXT PRIMARY KEY CHECK(owner_key = 'crossover-owner'),
  revision INTEGER NOT NULL CHECK(revision >= 1),
  decisions_json TEXT NOT NULL CHECK(json_valid(decisions_json)),
  updated_at TEXT NOT NULL,
  shared_revision INTEGER,
  shared_json TEXT CHECK(shared_json IS NULL OR json_valid(shared_json)),
  shared_at TEXT
);
