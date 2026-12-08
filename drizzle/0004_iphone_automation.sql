CREATE TABLE iphone_tokens (token_hash TEXT PRIMARY KEY,uid TEXT NOT NULL REFERENCES visitors(uid),expires_at INTEGER NOT NULL,revoked INTEGER NOT NULL DEFAULT 0);
CREATE INDEX iphone_tokens_uid ON iphone_tokens(uid);
