import { estimateMessageTokens, estimateTokens } from './tokens'
import { recallMemories, buildMemoryBlock, type RecalledMemory } from './memory'
import type { MemoryItemData, CompressionRecordData } from '../database/queries'
import { randomUUID } from 'crypto'

// ---------- Types ----------

export type ContextItemType =
  | 'system'
  | 'current_message'
  | 'conversation_history'
  | 'memory'
  | 'recovery_summary'

export type ContextItemStatus = 'included' | 'excluded' | 'compacted'

export type ContextPriority = 'P0' | 'P1' | 'P2' | 'P3'

export interface ContextItem {
  id: string
  type: ContextItemType
  summary: string
  source: string
  reason: string
  priority: ContextPriority
  tokenEstimate: number
  status: ContextItemStatus
}

export interface ContextCategorySummary {
  type: ContextItemType
  label: string
  count: number
  tokens: number
  percentage: number
}

export interface ContextBudget {
  modelWindow: number
  usedTokens: number
  remainingTokens: number
  compressionThreshold: number
  status: 'normal' | 'approaching' | 'compression_required'
}

export interface ContextReceipt {
  id: string
  sessionId: string
  messageId: string
  model: string
  timestamp: number
  totalTokens: number
  maxTokens: number
  items: ContextItem[]
  categories: ContextCategorySummary[]
  budget: ContextBudget
}

export interface AssembleResult {
  apiMessages: { role: 'system' | 'user' | 'assistant'; content: string }[]
  receipt: Omit<ContextReceipt, 'id' | 'messageId'>
  recalledMemoryIds: string[]
}

export interface StoredMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  createdAt: number
}

// ---------- Constants ----------

const SYSTEM_PROMPT =
  '你是 Rondo Loop，一个有帮助的 AI 助手。请用中文回答用户的问题。'

const CATEGORY_LABELS: Record<ContextItemType, string> = {
  system: 'System',
  current_message: 'Current Message',
  conversation_history: 'Conversation History',
  memory: 'Memory',
  recovery_summary: 'Recovery Summary',
}

// ---------- Context Assembly ----------

/**
 * Assemble context for a chat request.
 * Builds a context manifest, applies budget, and generates a receipt
 * that matches the actual API request.
 */
export function assembleContext(
  sessionId: string,
  messages: StoredMessage[],
  currentMessageContent: string,
  modelId: string,
  contextWindow: number,
  maxTokens: number,
  activeMemories?: MemoryItemData[],
  compressionRecords?: CompressionRecordData[]
): AssembleResult {
  const items: ContextItem[] = []
  let turnCounter = 0

  // --- P0: System prompt (base only) ---
  const systemTokens = estimateMessageTokens('system', SYSTEM_PROMPT)
  items.push({
    id: randomUUID(),
    type: 'system',
    summary: 'System prompt defining assistant behavior',
    source: 'System Prompt',
    reason: 'Core system rules — always included',
    priority: 'P0',
    tokenEstimate: systemTokens,
    status: 'included',
  })

  // --- P1: Recovery Summaries ---
  const compressedIds = new Set(
    (compressionRecords || []).flatMap((r) => r.compressedMessageIds)
  )

  for (const record of compressionRecords || []) {
    const recSummaryTokens = estimateTokens(record.summary) + 4
    items.push({
      id: randomUUID(),
      type: 'recovery_summary',
      summary: truncate(record.summary, 80),
      source: 'Recovery Summary',
      reason: `Compressed ${record.messageCount} messages, saved ${record.originalTokens - record.summaryTokens} tokens`,
      priority: 'P1',
      tokenEstimate: recSummaryTokens,
      status: 'included',
    })
  }

  // --- P1: Recalled Memories ---
  let recalledMemoryIds: string[] = []
  let recalledMemories: RecalledMemory[] = []
  let memoryBlock = ''

  if (activeMemories && activeMemories.length > 0) {
    recalledMemories = recallMemories(currentMessageContent, activeMemories, sessionId)
    recalledMemoryIds = recalledMemories.map((r) => r.memory.id)
    memoryBlock = buildMemoryBlock(recalledMemories)
  }

  for (const recalled of recalledMemories) {
    const memTokens = estimateTokens(recalled.memory.content) + 4
    items.push({
      id: randomUUID(),
      type: 'memory',
      summary: truncate(recalled.memory.content, 80),
      source: `Memory: ${recalled.memory.type}`,
      reason: recalled.reason,
      priority: 'P1',
      tokenEstimate: memTokens,
      status: 'included',
    })
  }

  // --- P0: Current user message ---
  const currentTokens = estimateMessageTokens('user', currentMessageContent)
  items.push({
    id: randomUUID(),
    type: 'current_message',
    summary: truncate(currentMessageContent, 80),
    source: 'User Current Message',
    reason: 'User current input — always included',
    priority: 'P0',
    tokenEstimate: currentTokens,
    status: 'included',
  })

  // --- P2/P3: Conversation History ---
  const historyMessages = messages.slice(0, -1) // Exclude current message
  const historyItems: ContextItem[] = []

  for (let i = 0; i < historyMessages.length; i++) {
    const msg = historyMessages[i]
    turnCounter++
    const tokens = estimateMessageTokens(msg.role, msg.content)

    if (compressedIds.has(msg.id)) {
      // Already compressed — mark as compacted
      historyItems.push({
        id: randomUUID(),
        type: 'conversation_history',
        summary: truncate(msg.content, 80),
        source: `Turn #${turnCounter} (${roleLabel(msg.role)})`,
        reason: 'Compressed into Recovery Summary',
        priority: 'P3',
        tokenEstimate: tokens,
        status: 'compacted',
      })
    } else {
      historyItems.push({
        id: randomUUID(),
        type: 'conversation_history',
        summary: truncate(msg.content, 80),
        source: `Turn #${turnCounter} (${roleLabel(msg.role)})`,
        reason: 'Recent conversation context',
        priority: 'P2',
        tokenEstimate: tokens,
        status: 'included',
      })
    }
  }

  // Apply budget to non-compressed history
  const p1Tokens = items
    .filter((i) => i.priority === 'P1' && i.status === 'included')
    .reduce((s, i) => s + i.tokenEstimate, 0)
  const reserved = systemTokens + currentTokens + p1Tokens + maxTokens
  const availableForHistory = contextWindow - reserved

  let historyUsed = 0
  for (let i = historyItems.length - 1; i >= 0; i--) {
    const item = historyItems[i]
    if (item.status === 'compacted') continue
    if (historyUsed + item.tokenEstimate <= availableForHistory) {
      historyUsed += item.tokenEstimate
    } else {
      item.status = 'excluded'
      item.reason = 'Exceeded context budget — older message truncated'
    }
  }

  items.push(...historyItems)

  // --- Build API messages ---
  // System prompt includes memory block + recovery summary block
  let recoveryBlock = ''
  if (compressionRecords && compressionRecords.length > 0) {
    const summaries = compressionRecords.map((r) => r.summary).join('\n\n')
    recoveryBlock = `\n\n## 对话历史摘要\n以下是之前对话的摘要：\n${summaries}`
  }

  const fullSystemPrompt = SYSTEM_PROMPT + memoryBlock + recoveryBlock

  const apiMessages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
    { role: 'system', content: fullSystemPrompt },
  ]

  // Add included history in chronological order (skip compacted and excluded)
  for (let i = 0; i < historyMessages.length; i++) {
    if (historyItems[i].status === 'included') {
      apiMessages.push({
        role: historyMessages[i].role as 'user' | 'assistant',
        content: historyMessages[i].content,
      })
    }
  }

  // Add current message
  apiMessages.push({ role: 'user', content: currentMessageContent })

  // --- Generate receipt ---
  // totalTokens = sum of all included items (consistent with categories)
  const totalTokens = items
    .filter((i) => i.status === 'included')
    .reduce((s, i) => s + i.tokenEstimate, 0)

  const categories = buildCategorySummary(items)
  const budget = buildBudget(contextWindow, totalTokens, maxTokens)

  return {
    apiMessages,
    receipt: {
      sessionId,
      model: modelId,
      timestamp: Date.now(),
      totalTokens,
      maxTokens,
      items,
      categories,
      budget,
    },
    recalledMemoryIds,
  }
}

/**
 * Assemble context for a retry (no new user message added).
 * Uses existing messages as-is.
 */
export function assembleContextForRetry(
  sessionId: string,
  messages: StoredMessage[],
  modelId: string,
  contextWindow: number,
  maxTokens: number,
  activeMemories?: MemoryItemData[],
  compressionRecords?: CompressionRecordData[]
): AssembleResult {
  if (messages.length === 0) {
    throw new Error('No messages to retry')
  }

  const items: ContextItem[] = []
  let turnCounter = 0

  // Find last user message for recall + current_message labeling
  let lastUserIdx = -1
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') {
      lastUserIdx = i
      break
    }
  }

  // --- P0: System prompt (base only) ---
  const systemTokens = estimateMessageTokens('system', SYSTEM_PROMPT)
  items.push({
    id: randomUUID(),
    type: 'system',
    summary: 'System prompt defining assistant behavior',
    source: 'System Prompt',
    reason: 'Core system rules — always included',
    priority: 'P0',
    tokenEstimate: systemTokens,
    status: 'included',
  })

  // --- P1: Recovery Summaries ---
  const compressedIds = new Set(
    (compressionRecords || []).flatMap((r) => r.compressedMessageIds)
  )

  for (const record of compressionRecords || []) {
    const recSummaryTokens = estimateTokens(record.summary) + 4
    items.push({
      id: randomUUID(),
      type: 'recovery_summary',
      summary: truncate(record.summary, 80),
      source: 'Recovery Summary',
      reason: `Compressed ${record.messageCount} messages, saved ${record.originalTokens - record.summaryTokens} tokens`,
      priority: 'P1',
      tokenEstimate: recSummaryTokens,
      status: 'included',
    })
  }

  // --- P1: Recalled Memories ---
  let recalledMemoryIds: string[] = []
  let recalledMemories: RecalledMemory[] = []
  let memoryBlock = ''

  if (activeMemories && activeMemories.length > 0 && lastUserIdx >= 0) {
    recalledMemories = recallMemories(messages[lastUserIdx].content, activeMemories, sessionId)
    recalledMemoryIds = recalledMemories.map((r) => r.memory.id)
    memoryBlock = buildMemoryBlock(recalledMemories)
  }

  for (const recalled of recalledMemories) {
    const memTokens = estimateTokens(recalled.memory.content) + 4
    items.push({
      id: randomUUID(),
      type: 'memory',
      summary: truncate(recalled.memory.content, 80),
      source: `Memory: ${recalled.memory.type}`,
      reason: recalled.reason,
      priority: 'P1',
      tokenEstimate: memTokens,
      status: 'included',
    })
  }

  // --- P0/P2/P3: All messages ---
  const historyItems: ContextItem[] = []

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]
    turnCounter++
    const tokens = estimateMessageTokens(msg.role, msg.content)

    if (compressedIds.has(msg.id)) {
      historyItems.push({
        id: randomUUID(),
        type: 'conversation_history',
        summary: truncate(msg.content, 80),
        source: `Turn #${turnCounter} (${roleLabel(msg.role)})`,
        reason: 'Compressed into Recovery Summary',
        priority: 'P3',
        tokenEstimate: tokens,
        status: 'compacted',
      })
    } else if (i === lastUserIdx) {
      // Only the last user message is "current_message"
      historyItems.push({
        id: randomUUID(),
        type: 'current_message',
        summary: truncate(msg.content, 80),
        source: `Turn #${turnCounter} (User)`,
        reason: 'Most recent user message',
        priority: 'P0',
        tokenEstimate: tokens,
        status: 'included',
      })
    } else {
      historyItems.push({
        id: randomUUID(),
        type: 'conversation_history',
        summary: truncate(msg.content, 80),
        source: `Turn #${turnCounter} (${roleLabel(msg.role)})`,
        reason: 'Conversation history',
        priority: 'P2',
        tokenEstimate: tokens,
        status: 'included',
      })
    }
  }

  // Apply budget to P2 history (P0 and P1 always included)
  const p1Tokens = items
    .filter((i) => i.priority === 'P1' && i.status === 'included')
    .reduce((s, i) => s + i.tokenEstimate, 0)
  const p0Tokens = items
    .filter((i) => i.priority === 'P0' && i.status === 'included')
    .reduce((s, i) => s + i.tokenEstimate, 0)
  const reserved = p0Tokens + p1Tokens + maxTokens
  const availableForHistory = contextWindow - reserved

  let historyUsed = 0
  for (let i = historyItems.length - 1; i >= 0; i--) {
    const item = historyItems[i]
    if (item.status === 'compacted') continue
    if (item.priority === 'P0') {
      // Always include P0
      historyUsed += item.tokenEstimate
    } else if (historyUsed + item.tokenEstimate <= availableForHistory) {
      historyUsed += item.tokenEstimate
    } else {
      item.status = 'excluded'
      item.reason = 'Exceeded context budget — older message truncated'
    }
  }

  items.push(...historyItems)

  // --- Build API messages ---
  let recoveryBlock = ''
  if (compressionRecords && compressionRecords.length > 0) {
    const summaries = compressionRecords.map((r) => r.summary).join('\n\n')
    recoveryBlock = `\n\n## 对话历史摘要\n以下是之前对话的摘要：\n${summaries}`
  }

  const fullSystemPrompt = SYSTEM_PROMPT + memoryBlock + recoveryBlock

  const apiMessages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
    { role: 'system', content: fullSystemPrompt },
  ]

  for (let i = 0; i < historyItems.length; i++) {
    if (historyItems[i].status === 'included') {
      apiMessages.push({
        role: messages[i].role as 'user' | 'assistant',
        content: messages[i].content,
      })
    }
  }

  // --- Generate receipt ---
  const totalTokens = items
    .filter((i) => i.status === 'included')
    .reduce((s, i) => s + i.tokenEstimate, 0)

  const categories = buildCategorySummary(items)
  const budget = buildBudget(contextWindow, totalTokens, maxTokens)

  return {
    apiMessages,
    receipt: {
      sessionId,
      model: modelId,
      timestamp: Date.now(),
      totalTokens,
      maxTokens,
      items,
      categories,
      budget,
    },
    recalledMemoryIds,
  }
}

// ---------- Helpers ----------

function buildCategorySummary(items: ContextItem[]): ContextCategorySummary[] {
  const map = new Map<ContextItemType, { count: number; tokens: number }>()

  for (const item of items) {
    if (item.status !== 'included') continue
    const existing = map.get(item.type) || { count: 0, tokens: 0 }
    existing.count++
    existing.tokens += item.tokenEstimate
    map.set(item.type, existing)
  }

  const totalTokens = Array.from(map.values()).reduce((s, v) => s + v.tokens, 0)

  return Array.from(map.entries()).map(([type, { count, tokens }]) => ({
    type,
    label: CATEGORY_LABELS[type],
    count,
    tokens,
    percentage: totalTokens > 0 ? Math.round((tokens / totalTokens) * 100) : 0,
  }))
}

function buildBudget(
  contextWindow: number,
  usedTokens: number,
  maxTokens: number
): ContextBudget {
  const compressionThreshold = Math.floor(contextWindow * 0.75)
  const remainingTokens = contextWindow - usedTokens

  let status: 'normal' | 'approaching' | 'compression_required'
  if (usedTokens >= compressionThreshold) {
    status = 'compression_required'
  } else if (usedTokens >= contextWindow * 0.5) {
    status = 'approaching'
  } else {
    status = 'normal'
  }

  return {
    modelWindow: contextWindow,
    usedTokens,
    remainingTokens,
    compressionThreshold,
    status,
  }
}

function truncate(text: string, maxLen: number): string {
  const trimmed = text.trim().replace(/\n/g, ' ')
  if (trimmed.length <= maxLen) return trimmed
  return trimmed.slice(0, maxLen) + '...'
}

function roleLabel(role: string): string {
  switch (role) {
    case 'user':
      return 'User'
    case 'assistant':
      return 'Assistant'
    case 'system':
      return 'System'
    default:
      return role
  }
}
