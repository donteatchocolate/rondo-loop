import { logger } from '../logger'
import { chatCompletion, type ArkConfig, type ChatMessage } from './ark'
import { estimateMessageTokens, estimateTokens } from './tokens'
import {
  saveCompressionRecord,
  getCompressionRecordsBySession,
  type CompressionRecordData,
} from '../database/queries'

export interface StoredMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  createdAt: number
}

const COMPRESSION_SYSTEM_PROMPT = `你是对话摘要助手。请将下面的对话历史压缩为简洁的摘要，要求：
1. 保留关键信息：用户的问题、AI的回答要点、重要决策
2. 保留上下文连贯性：确保摘要能让人理解后续对话的背景
3. 丢弃冗余信息：寒暄、重复内容、格式细节
4. 用简洁的叙述体书写，不要用列表
5. 摘要长度约为原文的 1/5 到 1/3`

/**
 * Compress old messages into a recovery summary via LLM call.
 */
async function compressMessages(
  config: ArkConfig,
  messages: StoredMessage[]
): Promise<string> {
  const conversationText = messages
    .map((m) => `${m.role === 'user' ? '用户' : '助手'}: ${m.content}`)
    .join('\n\n')

  const chatMessages: ChatMessage[] = [
    { role: 'system', content: COMPRESSION_SYSTEM_PROMPT },
    { role: 'user', content: `请压缩以下对话历史：\n\n${conversationText}` },
  ]

  const summary = await chatCompletion(config, chatMessages, {
    maxTokens: 2048,
    temperature: 0.3,
  })

  return summary.trim()
}

/**
 * Check if compression is needed and perform it.
 * Called before assembleContext in the chat:send / chat:retry flow.
 *
 * Logic:
 * 1. Estimate total history tokens (excluding current message)
 * 2. If > 75% of available budget, compress oldest messages
 * 3. Skip messages already covered by existing compression records
 */
export async function compressIfNeeded(
  config: ArkConfig,
  sessionId: string,
  messages: StoredMessage[],
  contextWindow: number,
  maxTokens: number
): Promise<boolean> {
  if (messages.length < 4) return false // Don't compress very short conversations

  // Exclude current message (last one)
  const historyMessages = messages.slice(0, -1)
  if (historyMessages.length < 3) return false

  // Load existing compression records
  const existingRecords = getCompressionRecordsBySession(sessionId)
  const compressedIds = new Set(existingRecords.flatMap((r) => r.compressedMessageIds))

  // Calculate tokens for non-compressed history
  let nonCompressedTokens = 0
  for (const msg of historyMessages) {
    if (!compressedIds.has(msg.id)) {
      nonCompressedTokens += estimateMessageTokens(msg.role, msg.content)
    }
  }

  // Add existing summary tokens
  const summaryTokens = existingRecords.reduce((s, r) => s + r.summaryTokens, 0)

  // Budget calculation
  const systemPromptTokens = estimateMessageTokens('system', '系统提示词')
  const currentMessageTokens = estimateMessageTokens('user', messages[messages.length - 1].content)
  const reserved = systemPromptTokens + currentMessageTokens + summaryTokens + maxTokens
  const availableForHistory = contextWindow - reserved
  const compressionThreshold = Math.floor(availableForHistory * 0.75)

  if (nonCompressedTokens <= compressionThreshold) {
    return false // No compression needed
  }

  // Find messages to compress: oldest non-compressed messages that don't fit
  // Go from newest backwards, accumulate tokens until budget is full
  let accumulatedTokens = 0
  let firstFittingIndex = historyMessages.length

  for (let i = historyMessages.length - 1; i >= 0; i--) {
    if (compressedIds.has(historyMessages[i].id)) {
      // Already compressed, skip
      continue
    }
    const msgTokens = estimateMessageTokens(historyMessages[i].role, historyMessages[i].content)
    if (accumulatedTokens + msgTokens <= availableForHistory) {
      accumulatedTokens += msgTokens
      firstFittingIndex = i
    } else {
      break
    }
  }

  // Messages[0..firstFittingIndex-1] that are not yet compressed need compression
  const toCompress = historyMessages
    .slice(0, firstFittingIndex)
    .filter((m) => !compressedIds.has(m.id))

  if (toCompress.length === 0) return false

  logger.info({
    sessionId,
    messageCount: toCompress.length,
    estimatedTokens: nonCompressedTokens,
    threshold: compressionThreshold,
  }, 'Starting compression')

  try {
    const summary = await compressMessages(config, toCompress)
    const originalTokens = toCompress.reduce(
      (s, m) => s + estimateMessageTokens(m.role, m.content),
      0
    )
    const newSummaryTokens = estimateTokens(summary) + 4

    saveCompressionRecord({
      sessionId,
      summary,
      compressedMessageIds: toCompress.map((m) => m.id),
      originalTokens,
      summaryTokens: newSummaryTokens,
      messageCount: toCompress.length,
    })

    logger.info({
      sessionId,
      originalTokens,
      summaryTokens: newSummaryTokens,
      reduction: originalTokens - newSummaryTokens,
    }, 'Compression complete')

    return true
  } catch (err) {
    logger.error({ err, sessionId }, 'Compression failed')
    return false
  }
}
