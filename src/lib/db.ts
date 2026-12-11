import 'server-only';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export type FileRecord = {
  id: string; object_key: string; name: string; content_type: string;
  size: number; status: 'pending' | 'complete'; created_at: string;
};

let connection: DatabaseSync | undefined;
export function db() {
  if (!connection) {
    mkdirSync(join(process.cwd(), 'data'), { recursive: true });
    connection = new DatabaseSync(join(process.cwd(), 'data', 'library.sqlite'));
    connection.exec(`PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS files (
        id TEXT PRIMARY KEY, object_key TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL, content_type TEXT NOT NULL, size INTEGER NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('pending', 'complete')),
        created_at TEXT NOT NULL
      );`);
  }
  return connection;
}

export function fileById(id: string) {
  return db().prepare('SELECT * FROM files WHERE id = ?').get(id) as FileRecord | undefined;
}

export function completedFiles() {
  return db().prepare("SELECT * FROM files WHERE status = 'complete' ORDER BY created_at DESC").all() as FileRecord[];
}
