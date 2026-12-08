CREATE TABLE accounts (
 uid TEXT PRIMARY KEY REFERENCES visitors(uid), username TEXT NOT NULL UNIQUE,
 salt TEXT NOT NULL, password_hash TEXT NOT NULL, iterations INTEGER NOT NULL,
 created_at INTEGER NOT NULL
);
CREATE TABLE auth_sessions (token_hash TEXT PRIMARY KEY,uid TEXT NOT NULL REFERENCES visitors(uid),expires_at INTEGER NOT NULL);
CREATE INDEX sessions_uid ON auth_sessions(uid);
CREATE TABLE auth_limits (key TEXT PRIMARY KEY,window_start INTEGER NOT NULL,attempts INTEGER NOT NULL);
CREATE TABLE plantings_timer (
 id TEXT PRIMARY KEY,uid TEXT NOT NULL,forest_id TEXT NOT NULL REFERENCES forests(id),grower TEXT NOT NULL,
 tree TEXT NOT NULL CHECK(tree IN ('oak','pine','sakura','ginkgo','maple','birch','osmanthus','crabapple','daisy','sunflower','hydrangea','lavender')),
 minutes INTEGER NOT NULL CHECK(minutes BETWEEN 0 AND 1440),quick INTEGER NOT NULL DEFAULT 0,goal TEXT NOT NULL DEFAULT '',
 started_at INTEGER NOT NULL,ends_at INTEGER NOT NULL,status TEXT NOT NULL CHECK(status IN ('growing','completed','abandoned')),finished_at INTEGER,
 mode TEXT NOT NULL DEFAULT 'countdown' CHECK(mode IN ('countdown','stopwatch'))
);
INSERT INTO plantings_timer (id,uid,forest_id,grower,tree,minutes,quick,goal,started_at,ends_at,status,finished_at) SELECT * FROM plantings;
DROP TABLE plantings;
ALTER TABLE plantings_timer RENAME TO plantings;
CREATE UNIQUE INDEX one_growing_tree ON plantings(uid) WHERE status='growing';
CREATE INDEX plantings_forest ON plantings(forest_id,started_at DESC);
CREATE INDEX plantings_owner ON plantings(uid,started_at DESC);
