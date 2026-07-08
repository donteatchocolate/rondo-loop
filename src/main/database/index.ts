import Database from 'better-sqlite3'
import { drizzle, BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { app } from 'electron'
import { join } from 'path'
import { existsSync, mkdirSync } from 'fs'
import * as schema from './schema'

let db: BetterSQLite3Database<typeof schema>
let sqlite: Database.Database

export function initDatabase(): void {
  const userDataPath = app.getPath('userData')
  if (!existsSync(userDataPath)) {
    mkdirSync(userDataPath, { recursive: true })
  }
  const dbPath = join(userDataPath, 'rondo-loop.db')
  sqlite = new Database(dbPath)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')

  db = drizzle(sqlite, { schema })

  // Create tables if not exist
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS context_receipts (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      model TEXT NOT NULL,
      timestamp INTEGER NOT NULL,
      total_tokens INTEGER NOT NULL,
      max_tokens INTEGER NOT NULL,
      items TEXT NOT NULL,
      categories TEXT NOT NULL,
      budget TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS memory_items (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      scope TEXT NOT NULL,
      state TEXT NOT NULL,
      content TEXT NOT NULL,
      reason TEXT NOT NULL,
      source_message_id TEXT,
      source_session_id TEXT NOT NULL,
      source_content TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      accepted_at INTEGER,
      last_recalled_at INTEGER,
      recall_count INTEGER NOT NULL DEFAULT 0,
      archived_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS compression_records (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      summary TEXT NOT NULL,
      compressed_message_ids TEXT NOT NULL,
      original_tokens INTEGER NOT NULL,
      summary_tokens INTEGER NOT NULL,
      message_count INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_messages_session_id ON messages(session_id);
    CREATE INDEX IF NOT EXISTS idx_messages_created_at ON messages(created_at);
    CREATE INDEX IF NOT EXISTS idx_context_receipts_message_id ON context_receipts(message_id);
    CREATE INDEX IF NOT EXISTS idx_memory_items_state ON memory_items(state);
    CREATE INDEX IF NOT EXISTS idx_memory_items_source_session ON memory_items(source_session_id);
    CREATE INDEX IF NOT EXISTS idx_compression_records_session ON compression_records(session_id);
  `)

  // v0.3: additive column migration for existing sessions tables.
  ensureColumn('sessions', 'workspace_path', 'TEXT')
  ensureColumn('sessions', 'agent_mode', `TEXT NOT NULL DEFAULT 'code'`)

  // Simple migration: bump schema version
  const CURRENT_SCHEMA_VERSION = 3
  const versionRow = sqlite.pragma('user_version') as Array<{ user_version?: number }> | number[]
  const currentVersion = Array.isArray(versionRow)
    ? (versionRow[0] as { user_version?: number })?.user_version ?? (versionRow[0] as number) ?? 0
    : 0
  if (currentVersion < CURRENT_SCHEMA_VERSION) {
    sqlite.pragma(`user_version = ${CURRENT_SCHEMA_VERSION}`)
  }
}

/** Add a column to a table if it does not already exist (idempotent migration). */
function ensureColumn(table: string, column: string, definition: string): void {
  const cols = sqlite.pragma(`table_info(${table})`) as Array<{ name: string }>
  if (!cols.some((c) => c.name === column)) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}

export function getDb(): BetterSQLite3Database<typeof schema> {
  if (!db) throw new Error('Database not initialized')
  return db
}

export function closeDatabase(): void {
  if (sqlite) {
    sqlite.close()
  }
}
