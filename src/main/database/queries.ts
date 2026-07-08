import { getDb } from './index'
import { sessions, messages, settings, contextReceipts, memoryItems, compressionRecords } from './schema'
import { eq, desc, inArray, sql } from 'drizzle-orm'
import { randomUUID } from 'crypto'

// ---------- Sessions ----------

export function createSession(title = 'New Session'): Session {
  const db = getDb()
  const now = Date.now()
  const id = randomUUID()
  db.insert(sessions)
    .values({ id, title, createdAt: now, updatedAt: now })
    .run()
  return getSession(id)!
}

export function getSession(id: string): Session | undefined {
  const db = getDb()
  return db.select().from(sessions).where(eq(sessions.id, id)).get()
}

export function listSessions(): Session[] {
  const db = getDb()
  return db.select().from(sessions).orderBy(sessions.updatedAt).all().reverse()
}

export function updateSession(
  id: string,
  data: { title?: string; workspacePath?: string | null; agentMode?: 'code' | 'plan' }
): void {
  const db = getDb()
  const updates: Record<string, unknown> = { updatedAt: Date.now() }
  if (data.title !== undefined) updates.title = data.title
  if (data.workspacePath !== undefined) updates.workspacePath = data.workspacePath
  if (data.agentMode !== undefined) updates.agentMode = data.agentMode
  db.update(sessions).set(updates).where(eq(sessions.id, id)).run()
}

export function deleteSession(id: string): void {
  const db = getDb()
  db.delete(sessions).where(eq(sessions.id, id)).run()
}

// ---------- Messages ----------

export function addMessage(
  sessionId: string,
  role: 'user' | 'assistant' | 'system',
  content: string
): Message {
  const db = getDb()
  const id = randomUUID()
  const now = Date.now()
  db.insert(messages)
    .values({ id, sessionId, role, content, createdAt: now })
    .run()
  db.update(sessions).set({ updatedAt: now }).where(eq(sessions.id, sessionId)).run()
  return getMessage(id)!
}

export function getMessage(id: string): Message | undefined {
  const db = getDb()
  return db.select().from(messages).where(eq(messages.id, id)).get()
}

export function listMessages(sessionId: string): Message[] {
  const db = getDb()
  return db
    .select()
    .from(messages)
    .where(eq(messages.sessionId, sessionId))
    .orderBy(messages.createdAt)
    .all()
}

// ---------- Settings ----------

export function getSetting(key: string): string | undefined {
  const db = getDb()
  const row = db.select().from(settings).where(eq(settings.key, key)).get()
  return row?.value
}

export function setSetting(key: string, value: string): void {
  const db = getDb()
  db.insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } })
    .run()
}

export function getAllSettings(): Record<string, string> {
  const db = getDb()
  const rows = db.select().from(settings).all()
  const result: Record<string, string> = {}
  for (const row of rows) {
    result[row.key] = row.value
  }
  return result
}

// ---------- Type re-exports ----------

type Session = typeof sessions.$inferSelect
type Message = typeof messages.$inferSelect

// ---------- Context Receipts ----------

export function saveContextReceipt(receipt: {
  sessionId: string
  messageId: string
  model: string
  timestamp: number
  totalTokens: number
  maxTokens: number
  items: unknown
  categories: unknown
  budget: unknown
}): string {
  const db = getDb()
  const id = randomUUID()
  db.insert(contextReceipts)
    .values({
      id,
      sessionId: receipt.sessionId,
      messageId: receipt.messageId,
      model: receipt.model,
      timestamp: receipt.timestamp,
      totalTokens: receipt.totalTokens,
      maxTokens: receipt.maxTokens,
      items: JSON.stringify(receipt.items),
      categories: JSON.stringify(receipt.categories),
      budget: JSON.stringify(receipt.budget),
    })
    .run()
  return id
}

export function getContextReceiptSummariesBySession(sessionId: string): {
  messageId: string
  totalTokens: number
  itemCount: number
}[] {
  const db = getDb()
  const rows = db
    .select({
      messageId: contextReceipts.messageId,
      totalTokens: contextReceipts.totalTokens,
      items: contextReceipts.items,
    })
    .from(contextReceipts)
    .where(eq(contextReceipts.sessionId, sessionId))
    .all()

  return rows.map((row) => ({
    messageId: row.messageId,
    totalTokens: row.totalTokens,
    itemCount: JSON.parse(row.items).length,
  }))
}

export function getContextReceipt(messageId: string): {
  id: string
  sessionId: string
  messageId: string
  model: string
  timestamp: number
  totalTokens: number
  maxTokens: number
  items: unknown[]
  categories: unknown[]
  budget: unknown
} | undefined {
  const db = getDb()
  const row = db.select().from(contextReceipts).where(eq(contextReceipts.messageId, messageId)).get()
  if (!row) return undefined
  return {
    id: row.id,
    sessionId: row.sessionId,
    messageId: row.messageId,
    model: row.model,
    timestamp: row.timestamp,
    totalTokens: row.totalTokens,
    maxTokens: row.maxTokens,
    items: JSON.parse(row.items),
    categories: JSON.parse(row.categories),
    budget: JSON.parse(row.budget),
  }
}

// ---------- Memory Items ----------

export interface MemoryItemData {
  id: string
  type: string
  scope: string
  state: string
  content: string
  reason: string
  sourceMessageId: string | null
  sourceSessionId: string
  sourceContent: string | null
  createdAt: number
  updatedAt: number
  acceptedAt: number | null
  lastRecalledAt: number | null
  recallCount: number
  archivedAt: number | null
}

function rowToMemoryData(row: typeof memoryItems.$inferSelect): MemoryItemData {
  return {
    id: row.id,
    type: row.type,
    scope: row.scope,
    state: row.state,
    content: row.content,
    reason: row.reason,
    sourceMessageId: row.sourceMessageId,
    sourceSessionId: row.sourceSessionId,
    sourceContent: row.sourceContent,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    acceptedAt: row.acceptedAt,
    lastRecalledAt: row.lastRecalledAt,
    recallCount: row.recallCount,
    archivedAt: row.archivedAt,
  }
}

export function createMemoryCandidate(data: {
  type: string
  scope: string
  content: string
  reason: string
  sourceMessageId: string | null
  sourceSessionId: string
  sourceContent: string | null
}): MemoryItemData {
  const db = getDb()
  const id = randomUUID()
  const now = Date.now()
  db.insert(memoryItems).values({
    id,
    type: data.type,
    scope: data.scope,
    state: 'candidate',
    content: data.content,
    reason: data.reason,
    sourceMessageId: data.sourceMessageId,
    sourceSessionId: data.sourceSessionId,
    sourceContent: data.sourceContent,
    createdAt: now,
    updatedAt: now,
    recallCount: 0,
  }).run()
  return rowToMemoryData(db.select().from(memoryItems).where(eq(memoryItems.id, id)).get()!)
}

export function listMemoryByState(state: string): MemoryItemData[] {
  const db = getDb()
  return db.select().from(memoryItems).where(eq(memoryItems.state, state)).orderBy(desc(memoryItems.createdAt)).all().map(rowToMemoryData)
}

export function listActiveMemory(): MemoryItemData[] {
  return listMemoryByState('active')
}

export function listCandidates(): MemoryItemData[] {
  return listMemoryByState('candidate')
}

export function acceptMemoryCandidate(id: string, edits?: { content?: string; type?: string; scope?: string }): MemoryItemData | undefined {
  const db = getDb()
  const now = Date.now()
  const update: Partial<typeof memoryItems.$inferInsert> = {
    state: 'active',
    acceptedAt: now,
    updatedAt: now,
  }
  if (edits?.content !== undefined) update.content = edits.content
  if (edits?.type !== undefined) update.type = edits.type
  if (edits?.scope !== undefined) update.scope = edits.scope
  db.update(memoryItems).set(update).where(eq(memoryItems.id, id)).run()
  const row = db.select().from(memoryItems).where(eq(memoryItems.id, id)).get()
  return row ? rowToMemoryData(row) : undefined
}

export function rejectMemoryCandidate(id: string): void {
  const db = getDb()
  db.update(memoryItems).set({ state: 'rejected', updatedAt: Date.now() }).where(eq(memoryItems.id, id)).run()
}

export function updateMemory(id: string, data: { content?: string; type?: string; scope?: string }): MemoryItemData | undefined {
  const db = getDb()
  const update: Partial<typeof memoryItems.$inferInsert> = { updatedAt: Date.now() }
  if (data.content !== undefined) update.content = data.content
  if (data.type !== undefined) update.type = data.type
  if (data.scope !== undefined) update.scope = data.scope
  db.update(memoryItems).set(update).where(eq(memoryItems.id, id)).run()
  const row = db.select().from(memoryItems).where(eq(memoryItems.id, id)).get()
  return row ? rowToMemoryData(row) : undefined
}

export function archiveMemory(id: string): void {
  const db = getDb()
  db.update(memoryItems).set({ state: 'archived', archivedAt: Date.now(), updatedAt: Date.now() }).where(eq(memoryItems.id, id)).run()
}

export function getMemoryById(id: string): MemoryItemData | undefined {
  const db = getDb()
  const row = db.select().from(memoryItems).where(eq(memoryItems.id, id)).get()
  return row ? rowToMemoryData(row) : undefined
}

// Fix: Batch update instead of N+1 queries
export function updateMemoryRecall(ids: string[]): void {
  if (ids.length === 0) return
  const db = getDb()
  const now = Date.now()
  db.update(memoryItems)
    .set({
      recallCount: sql`${memoryItems.recallCount} + 1`,
      lastRecalledAt: now,
      updatedAt: now,
    })
    .where(inArray(memoryItems.id, ids))
    .run()
}

export function countCandidates(): number {
  const db = getDb()
  return db.select().from(memoryItems).where(eq(memoryItems.state, 'candidate')).all().length
}

// ---------- Compression Records ----------

export interface CompressionRecordData {
  id: string
  sessionId: string
  summary: string
  compressedMessageIds: string[]
  originalTokens: number
  summaryTokens: number
  messageCount: number
  createdAt: number
}

function rowToCompressionData(row: typeof compressionRecords.$inferSelect): CompressionRecordData {
  return {
    id: row.id,
    sessionId: row.sessionId,
    summary: row.summary,
    compressedMessageIds: JSON.parse(row.compressedMessageIds),
    originalTokens: row.originalTokens,
    summaryTokens: row.summaryTokens,
    messageCount: row.messageCount,
    createdAt: row.createdAt,
  }
}

export function saveCompressionRecord(data: {
  sessionId: string
  summary: string
  compressedMessageIds: string[]
  originalTokens: number
  summaryTokens: number
  messageCount: number
}): CompressionRecordData {
  const db = getDb()
  const id = randomUUID()
  const now = Date.now()
  db.insert(compressionRecords).values({
    id,
    sessionId: data.sessionId,
    summary: data.summary,
    compressedMessageIds: JSON.stringify(data.compressedMessageIds),
    originalTokens: data.originalTokens,
    summaryTokens: data.summaryTokens,
    messageCount: data.messageCount,
    createdAt: now,
  }).run()
  return rowToCompressionData(db.select().from(compressionRecords).where(eq(compressionRecords.id, id)).get()!)
}

export function getCompressionRecordsBySession(sessionId: string): CompressionRecordData[] {
  const db = getDb()
  return db.select().from(compressionRecords)
    .where(eq(compressionRecords.sessionId, sessionId))
    .orderBy(desc(compressionRecords.createdAt))
    .all()
    .map(rowToCompressionData)
}

// ---------- Data Export ----------

export function exportSessionData(sessionId: string): {
  session: Session
  messages: Message[]
  receipts: Array<{ messageId: string; totalTokens: number; itemCount: number; timestamp: number }>
  compressionRecords: CompressionRecordData[]
} | null {
  const session = getSession(sessionId)
  if (!session) return null

  const msgs = listMessages(sessionId)
  const receipts = getContextReceiptSummariesBySession(sessionId)
  const records = getCompressionRecordsBySession(sessionId)

  return {
    session,
    messages: msgs,
    receipts: receipts.map((r) => ({
      messageId: r.messageId,
      totalTokens: r.totalTokens,
      itemCount: r.itemCount,
      timestamp: 0,
    })),
    compressionRecords: records,
  }
}

export function exportAllMemory(): {
  candidates: MemoryItemData[]
  active: MemoryItemData[]
  archived: MemoryItemData[]
} {
  return {
    candidates: listCandidates(),
    active: listActiveMemory(),
    archived: listMemoryByState('archived'),
  }
}

// ---------- Data Deletion ----------

export function deleteAllData(): void {
  const db = getDb()
  db.delete(contextReceipts).run()
  db.delete(compressionRecords).run()
  db.delete(memoryItems).run()
  db.delete(messages).run()
  db.delete(sessions).run()
  db.delete(settings).run()
}
