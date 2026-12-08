import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { dirname } from 'node:path';

export async function openDatabase(file) {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const sqlite = new DatabaseSync(file);
  try {
    sqlite.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;');
    sqlite.exec('CREATE TABLE IF NOT EXISTS __forest_migrations (name TEXT PRIMARY KEY, sha256 TEXT NOT NULL)');
    const migrations = new URL('../drizzle/', import.meta.url);
    for (const name of (await readdir(migrations)).filter(f => f.endsWith('.sql')).sort()) {
      const sql = await readFile(new URL(name, migrations), 'utf8');
      const digest = createHash('sha256').update(sql).digest('hex');
      const prior = sqlite.prepare('SELECT sha256 FROM __forest_migrations WHERE name=?').get(name);
      if (prior) {
        if (prior.sha256 !== digest) throw new Error('Applied migration changed: ' + name);
        continue;
      }
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        sqlite.exec(sql);
        sqlite.prepare('INSERT INTO __forest_migrations VALUES (?,?)').run(name, digest);
        sqlite.exec('COMMIT');
      } catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    }
    const db = {
      prepare(sql) {
        return { bind(...args) {
          return {
            async all() { return { results: sqlite.prepare(sql).all(...args) }; },
            async first() { return sqlite.prepare(sql).get(...args) ?? null; },
            async run() { return this._run(); },
            _run() { return { meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }; },
          };
        } };
      },
      async batch(statements) {
        sqlite.exec('BEGIN IMMEDIATE');
        try { const result = statements.map(s => s._run()); sqlite.exec('COMMIT'); return result; }
        catch (error) { sqlite.exec('ROLLBACK'); throw error; }
      },
    };
    return { db, sqlite };
  } catch (error) { sqlite.close(); throw error; }
}
