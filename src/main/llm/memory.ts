import { logger } from '../logger'
import { chatCompletion, type ArkConfig, type ChatMessage } from './ark'
import {
  createMemoryCandidate,
  listActiveMemory,
  type MemoryItemData,
} from '../database/queries'
import { estimateTokens } from './tokens'

// ---------- Types ----------

export interface ExtractedCandidate {
  type: 'preference' | 'decision' | 'fact' | 'constraint'
  scope: 'global' | 'session'
  content: string
  reason: string
}

export interface RecalledMemory {
  memory: MemoryItemData
  reason: string
  matchedKeywords: string[]
}

// ---------- Extraction ----------

const EXTRACTION_SYSTEM_PROMPT = `你是一个记忆提取助手。分析用户与AI助手的对话，提取值得长期记忆的信息。

只提取明确的、具体的信息，不要推测。提取类型：
- preference: 用户偏好（如语言、风格、工具选择）
- decision: 用户做出的决定（如技术选型、方案选择）
- fact: 关于用户的客观事实（如职业、项目背景）
- constraint: 用户明确的约束或规则（如代码规范、时间限制）

以 JSON 数组格式返回，每条记忆包含 type, scope, content, reason 字段。
scope 为 "global"（跨会话通用）或 "session"（仅当前会话相关）。
如果没有值得记忆的信息，返回空数组 []。

示例：
[{"type":"preference","scope":"global","content":"用户偏好使用 TypeScript 开发","reason":"用户多次提到 TypeScript"}]`

/**
 * Extract memory candidates from a conversation turn.
 * Called asynchronously after each assistant response.
 */
export async function extractMemoryCandidates(
  config: ArkConfig,
  sessionId: string,
  userMessage: string,
  assistantMessage: string,
  userMessageId: string | null
): Promise<MemoryItemData[]> {
  try {
    const messages: ChatMessage[] = [
      { role: 'system', content: EXTRACTION_SYSTEM_PROMPT },
      {
        role: 'user',
        content: `用户消息: ${userMessage}\n\n助手回复: ${assistantMessage}\n\n请提取值得长期记忆的信息：`,
      },
    ]

    const result = await chatCompletion(config, messages, {
      maxTokens: 1024,
      temperature: 0.1,
    })

    const candidates = parseExtractionResult(result)
    if (candidates.length === 0) {
      return []
    }

    // Load active memories once for duplicate checking
    const activeMemories = listActiveMemory()

    const saved: MemoryItemData[] = []
    for (const candidate of candidates) {
      if (isDuplicateContent(candidate.content, activeMemories)) {
        logger.info({ content: candidate.content.slice(0, 50) }, 'Skipping duplicate memory candidate')
        continue
      }

      const item = createMemoryCandidate({
        type: candidate.type,
        scope: candidate.scope,
        content: candidate.content,
        reason: candidate.reason,
        sourceMessageId: userMessageId,
        sourceSessionId: sessionId,
        sourceContent: userMessage,
      })
      saved.push(item)
    }

    logger.info({ sessionId, extracted: candidates.length, saved: saved.length }, 'Memory candidates extracted')
    return saved
  } catch (err) {
    logger.error({ err, sessionId }, 'Failed to extract memory candidates')
    return []
  }
}

function parseExtractionResult(text: string): ExtractedCandidate[] {
  const jsonMatch = text.match(/\[[\s\S]*\]/)
  if (!jsonMatch) return []

  try {
    const parsed = JSON.parse(jsonMatch[0])
    if (!Array.isArray(parsed)) return []

    return parsed
      .filter((item: unknown): item is ExtractedCandidate => {
        if (typeof item !== 'object' || item === null) return false
        const obj = item as Record<string, unknown>
        return (
          typeof obj.content === 'string' &&
          typeof obj.reason === 'string' &&
          ['preference', 'decision', 'fact', 'constraint'].includes(obj.type as string) &&
          ['global', 'session'].includes(obj.scope as string)
        )
      })
      .map((item) => ({
        type: item.type as ExtractedCandidate['type'],
        scope: item.scope as ExtractedCandidate['scope'],
        content: (item.content as string).trim(),
        reason: (item.reason as string).trim(),
      }))
  } catch {
    return []
  }
}

// ---------- Duplicate Detection ----------

/**
 * Check if content duplicates an existing active memory.
 * Uses passed-in list to avoid repeated DB queries.
 */
export function isDuplicateContent(
  content: string,
  activeMemories: MemoryItemData[],
  threshold = 0.8
): boolean {
  const normalized = content.trim().toLowerCase()
  for (const mem of activeMemories) {
    const existing = mem.content.trim().toLowerCase()
    if (existing === normalized) return true
    if (existing.includes(normalized) || normalized.includes(existing)) return true
    // Token overlap check using the same tokenizer as recall
    const tokens1 = new Set(tokenize(normalized))
    const tokens2 = new Set(tokenize(existing))
    const intersection = [...tokens1].filter(w => tokens2.has(w)).length
    const union = new Set([...tokens1, ...tokens2]).size
    if (union > 0 && intersection / union >= threshold) return true
  }
  return false
}

// ---------- Recall ----------

const STOP_WORDS = new Set([
  // English
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'should',
  'could', 'may', 'might', 'must', 'can', 'to', 'of', 'in', 'on', 'at',
  'by', 'for', 'with', 'about', 'as', 'into', 'like', 'through', 'after',
  'over', 'between', 'out', 'against', 'during', 'without', 'before',
  'under', 'around', 'among', 'i', 'you', 'he', 'she', 'it', 'we', 'they',
  'me', 'him', 'her', 'us', 'them', 'my', 'your', 'his', 'its', 'our',
  'their', 'this', 'that', 'these', 'those', 'what', 'which', 'who',
  'when', 'where', 'why', 'how', 'all', 'each', 'every', 'some', 'any',
  'and', 'or', 'but', 'not', 'no', 'if', 'then', 'else', 'so', 'than',
  'too', 'very', 'just', 'also', 'only', 'up', 'down', 'from',
  // Chinese particles — single chars that are too common
  '的', '了', '是', '在', '和', '与', '或', '但', '不', '没', '就',
  '也', '都', '还', '又', '只', '要', '会', '能', '可', '以',
  '对', '为', '到', '把', '被', '让', '给', '向', '从', '跟',
])

function isCJK(code: number): boolean {
  return (
    (code >= 0x4e00 && code <= 0x9fff) ||  // CJK Unified Ideographs
    (code >= 0x3400 && code <= 0x4dbf)     // CJK Extension A
  )
}

/**
 * Tokenize text for keyword matching.
 * Handles both CJK (character + bigram) and ASCII (word) text.
 */
export function tokenize(text: string): string[] {
  const tokens: string[] = []
  const lowerText = text.toLowerCase()
  let i = 0

  while (i < lowerText.length) {
    const code = lowerText.charCodeAt(i)

    if (isCJK(code)) {
      // Collect consecutive CJK characters
      let cjkRun = ''
      while (i < lowerText.length && isCJK(lowerText.charCodeAt(i))) {
        cjkRun += lowerText[i]
        i++
      }
      // Generate single chars (non-stop-words) + bigrams
      for (let j = 0; j < cjkRun.length; j++) {
        const ch = cjkRun[j]
        if (!STOP_WORDS.has(ch) && ch.trim()) {
          tokens.push(ch)
        }
      }
      for (let j = 0; j < cjkRun.length - 1; j++) {
        const bigram = cjkRun[j] + cjkRun[j + 1]
        tokens.push(bigram)
      }
    } else if (/[a-z0-9]/.test(lowerText[i])) {
      // Collect word
      let word = ''
      while (i < lowerText.length && /[a-z0-9_]/.test(lowerText[i])) {
        word += lowerText[i]
        i++
      }
      if (word.length > 1 && !STOP_WORDS.has(word)) {
        tokens.push(word)
      }
    } else {
      i++
    }
  }

  return tokens
}

/**
 * Recall relevant active memories based on the current message.
 * Filters by session scope: session-scoped memories only match in their source session.
 */
export function recallMemories(
  currentMessage: string,
  activeMemories: MemoryItemData[],
  sessionId?: string
): RecalledMemory[] {
  if (activeMemories.length === 0) return []

  // Filter: session-scoped memories only apply in their source session
  const applicableMemories = activeMemories.filter((m) => {
    if (m.scope === 'global') return true
    if (m.scope === 'session' && sessionId) return m.sourceSessionId === sessionId
    return false
  })

  if (applicableMemories.length === 0) return []

  const messageKeywords = tokenize(currentMessage)
  if (messageKeywords.length === 0) return []

  const messageKeywordSet = new Set(messageKeywords)
  const recalled: RecalledMemory[] = []

  for (const memory of applicableMemories) {
    const memoryKeywords = tokenize(memory.content)
    const matched: string[] = []

    for (const kw of memoryKeywords) {
      if (messageKeywordSet.has(kw)) {
        matched.push(kw)
      }
    }

    // Also check substring matching for longer keywords
    for (const kw of messageKeywords) {
      if (kw.length > 2 && memory.content.toLowerCase().includes(kw) && !matched.includes(kw)) {
        matched.push(kw)
      }
    }

    if (matched.length > 0) {
      recalled.push({
        memory,
        reason: `关键词匹配: ${matched.slice(0, 5).join(', ')}`,
        matchedKeywords: matched,
      })
    }
  }

  return recalled
}

/**
 * Build the memory block for the system prompt.
 */
export function buildMemoryBlock(recalled: RecalledMemory[]): string {
  if (recalled.length === 0) return ''

  const lines = recalled.map((r) => `- ${r.memory.content}`)

  return `\n\n## 用户长期记忆\n以下是从用户长期记忆中召回的相关内容，请在回答时参考：\n${lines.join('\n')}`
}
