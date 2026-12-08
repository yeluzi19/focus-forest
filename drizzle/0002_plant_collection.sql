-- Extend the species CHECK without altering a published migration.
-- The adapter runs this entire migration in one transaction.
CREATE TABLE plantings_expanded (
  id TEXT PRIMARY KEY, uid TEXT NOT NULL,
  forest_id TEXT NOT NULL REFERENCES forests(id), grower TEXT NOT NULL,
  tree TEXT NOT NULL CHECK(tree IN ('oak','pine','sakura','ginkgo','maple','birch','osmanthus','crabapple','daisy','sunflower','hydrangea','lavender')),
  minutes INTEGER NOT NULL CHECK(minutes BETWEEN 1 AND 180),
  quick INTEGER NOT NULL DEFAULT 0, goal TEXT NOT NULL DEFAULT '',
  started_at INTEGER NOT NULL, ends_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('growing','completed','abandoned')), finished_at INTEGER
);
INSERT INTO plantings_expanded SELECT * FROM plantings;
DROP TABLE plantings;
ALTER TABLE plantings_expanded RENAME TO plantings;
CREATE UNIQUE INDEX one_growing_tree ON plantings(uid) WHERE status='growing';
CREATE INDEX plantings_forest ON plantings(forest_id,started_at DESC);
CREATE INDEX plantings_owner ON plantings(uid,started_at DESC);
