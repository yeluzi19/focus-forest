CREATE TABLE forests (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE visitors (uid TEXT PRIMARY KEY, name TEXT NOT NULL, last_seen INTEGER NOT NULL, preferences TEXT NOT NULL DEFAULT '{}');
--> statement-breakpoint
CREATE TABLE forest_members (uid TEXT PRIMARY KEY, forest_id TEXT NOT NULL REFERENCES forests(id), joined_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX members_forest ON forest_members(forest_id);
--> statement-breakpoint
CREATE TRIGGER forest_capacity_insert BEFORE INSERT ON forest_members WHEN (SELECT count(*) FROM forest_members WHERE forest_id=NEW.forest_id)>=2 BEGIN SELECT RAISE(ABORT,'FOREST_FULL'); END;
--> statement-breakpoint
CREATE TRIGGER forest_capacity_update BEFORE UPDATE OF forest_id ON forest_members WHEN NEW.forest_id<>OLD.forest_id AND (SELECT count(*) FROM forest_members WHERE forest_id=NEW.forest_id)>=2 BEGIN SELECT RAISE(ABORT,'FOREST_FULL'); END;
--> statement-breakpoint
CREATE TABLE forest_invites (token_hash TEXT PRIMARY KEY, forest_id TEXT NOT NULL REFERENCES forests(id), created_by TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, used_by TEXT, accept_nonce TEXT);
--> statement-breakpoint
CREATE INDEX invites_creator ON forest_invites(created_by,created_at);
--> statement-breakpoint
CREATE TABLE plantings (id TEXT PRIMARY KEY, uid TEXT NOT NULL, forest_id TEXT NOT NULL REFERENCES forests(id), grower TEXT NOT NULL, tree TEXT NOT NULL CHECK(tree IN ('oak','pine','sakura')), minutes INTEGER NOT NULL CHECK(minutes BETWEEN 1 AND 180), quick INTEGER NOT NULL DEFAULT 0, goal TEXT NOT NULL DEFAULT '', started_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('growing','completed','abandoned')), finished_at INTEGER);
--> statement-breakpoint
CREATE UNIQUE INDEX one_growing_tree ON plantings(uid) WHERE status='growing';
--> statement-breakpoint
CREATE INDEX plantings_forest ON plantings(forest_id,started_at DESC);
--> statement-breakpoint
CREATE INDEX plantings_owner ON plantings(uid,started_at DESC);
--> statement-breakpoint
CREATE TABLE forest_notifications (id TEXT PRIMARY KEY, recipient_uid TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL, read_at INTEGER);
--> statement-breakpoint
CREATE INDEX forest_notification_recipient ON forest_notifications(recipient_uid,created_at DESC);
--> statement-breakpoint
CREATE TABLE device_tokens (token_hash TEXT PRIMARY KEY, uid TEXT NOT NULL, expires_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0);
