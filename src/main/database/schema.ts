import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core'

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  // v0.3: null = 使用托管默认目录；否则为用户打开的外部目录绝对路径
  workspacePath: text('workspace_path'),
  // v0.3: 'code' | 'plan'
  agentMode: text('agent_mode').notNull().default('code'),
})

export const messages = sqliteTable('messages', {
  id: text('id').primaryKey(),
  sessionId: text('session_id')
    .notNull()
    .references(() => sessions.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  content: text('content').notNull(),
  createdAt: integer('created_at').notNull(),
})

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
})

export const contextReceipts = sqliteTable('context_receipts', {
  id: text('id').primaryKey(),
  sessionId: text('session_id')
    .notNull()
    .references(() => sessions.id, { onDelete: 'cascade' }),
  messageId: text('message_id')
    .notNull()
    .references(() => messages.id, { onDelete: 'cascade' }),
  model: text('model').notNull(),
  timestamp: integer('timestamp').notNull(),
  totalTokens: integer('total_tokens').notNull(),
  maxTokens: integer('max_tokens').notNull(),
  items: text('items').notNull(),
  categories: text('categories').notNull(),
  budget: text('budget').notNull(),
})

export const memoryItems = sqliteTable('memory_items', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),           // 'preference' | 'decision' | 'fact' | 'constraint'
  scope: text('scope').notNull(),          // 'global' | 'session'
  state: text('state').notNull(),          // 'candidate' | 'active' | 'rejected' | 'archived'
  content: text('content').notNull(),
  reason: text('reason').notNull(),
  sourceMessageId: text('source_message_id'),
  sourceSessionId: text('source_session_id').notNull(),
  sourceContent: text('source_content'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  acceptedAt: integer('accepted_at'),
  lastRecalledAt: integer('last_recalled_at'),
  recallCount: integer('recall_count').notNull().default(0),
  archivedAt: integer('archived_at'),
})

export const compressionRecords = sqliteTable('compression_records', {
  id: text('id').primaryKey(),
  sessionId: text('session_id')
    .notNull()
    .references(() => sessions.id, { onDelete: 'cascade' }),
  summary: text('summary').notNull(),
  compressedMessageIds: text('compressed_message_ids').notNull(), // JSON array
  originalTokens: integer('original_tokens').notNull(),
  summaryTokens: integer('summary_tokens').notNull(),
  messageCount: integer('message_count').notNull(),
  createdAt: integer('created_at').notNull(),
})

export type Session = typeof sessions.$inferSelect
export type Message = typeof messages.$inferSelect
export type Setting = typeof settings.$inferSelect
export type ContextReceiptRow = typeof contextReceipts.$inferSelect
export type MemoryItemRow = typeof memoryItems.$inferSelect
export type CompressionRecordRow = typeof compressionRecords.$inferSelect
