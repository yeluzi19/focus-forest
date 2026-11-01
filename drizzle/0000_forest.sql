CREATE TABLE rooms (code TEXT PRIMARY KEY, state TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE records (id TEXT PRIMARY KEY, uid TEXT NOT NULL, ended_at INTEGER NOT NULL, payload TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX records_uid_ended ON records(uid, ended_at DESC);
