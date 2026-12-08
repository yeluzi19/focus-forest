// VACUUM INTO produces a consistent standalone snapshot, including WAL data.
import { DatabaseSync } from 'node:sqlite';
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
const source = resolve(process.env.DATA_FILE || 'data/forest.sqlite');
const destination = process.argv[2];
if (!destination) throw new Error('Usage: node server/backup.mjs /backups/unique-name.sqlite');
const target = resolve(destination);
if (target === source) throw new Error('Backup must use a different file');
await mkdir(dirname(target), { recursive: true, mode: 0o700 });
const db = new DatabaseSync(source, { readOnly: true });
try {
  db.exec('PRAGMA busy_timeout=5000');
  db.exec("VACUUM INTO '" + target.replaceAll("'", "''") + "'");
  console.log('Backup completed. Keep this private: it contains account identities.');
} finally { db.close(); }
