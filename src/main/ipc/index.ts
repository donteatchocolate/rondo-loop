import { ipcMain, BrowserWindow, app, dialog } from 'electron'
import { logger } from '../logger'
import {
  createSession,
  getSession,
  listSessions,
  updateSession,
  deleteSession,
  addMessage,
  listMessages,
  getSetting,
  setSetting,
  getAllSettings,
  saveContextReceipt,
  getContextReceipt,
  getContextReceiptSummariesBySession,
  listCandidates,
  listActiveMemory,
  acceptMemoryCandidate,
  rejectMemoryCandidate,
  updateMemory,
  archiveMemory,
  getMemoryById,
  updateMemoryRecall,
  countCandidates,
  getCompressionRecordsBySession,
  exportSessionData,
  exportAllMemory,
  type MemoryItemData,
  deleteAllData,
} from '../database/queries'
import { getArkConfig, testConnection, streamChat, ArkApiError } from '../llm/ark'
import { assembleContext, assembleContextForRetry } from '../llm/context'
import { extractMemoryCandidates } from '../llm/memory'
import { compressIfNeeded } from '../llm/compression'
import { runAgentLoop, ApiError, type AgentMessage, type AgentCallbacks, type RunOptions } from '../agent/loop'
import { type ToolCall, type Plan } from '../agent/tools'
import { killSessionProcesses, killAllProcesses } from '../agent/process-manager'
import { getSessionWorkspace, getManagedWorkspace, isExternalWorkspace, resolveSafePath } from '../workspace'
import { writeFileSync, readdirSync, statSync, readFileSync, existsSync } from 'fs'
import { join, relative, basename } from 'path'

// ---------- Types ----------

interface FileTreeNode {
  name: string
  path: string
  type: 'file' | 'directory'
  children?: FileTreeNode[]
  // v0.3: directory has entries not yet loaded (lazy loading)
  hasChildren?: boolean
}

const FILE_TREE_IGNORED = new Set(['node_modules', 'dist', 'out', '.git', 'build', '.next', 'coverage'])

/**
 * Read a directory's immediate children only (no recursion). Directories are
 * flagged with hasChildren so the UI can lazily expand them.
 * @param dir  absolute path of the directory to read
 * @param root absolute workspace root (used to compute relative node paths)
 */
function readDirShallow(dir: string, root: string): FileTreeNode[] {
  const entries = readdirSync(dir).filter((e: string) => !e.startsWith('.') && !FILE_TREE_IGNORED.has(e))
  const nodes: FileTreeNode[] = []
  for (const entry of entries) {
    const abs = join(dir, entry)
    let isDir = false
    try {
      isDir = statSync(abs).isDirectory()
    } catch {
      continue // skip entries we can't stat (broken symlinks, permission)
    }
    const node: FileTreeNode = { name: entry, path: relative(root, abs), type: isDir ? 'directory' : 'file' }
    if (isDir) {
      // Cheap probe: does it have any visible children?
      try {
        node.hasChildren = readdirSync(abs).some((e: string) => !e.startsWith('.') && !FILE_TREE_IGNORED.has(e))
      } catch {
        node.hasChildren = false
      }
    }
    nodes.push(node)
  }
  // Directories first, then files, each alphabetical.
  nodes.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'directory' ? -1 : 1
    return a.name.localeCompare(b.name)
  })
  return nodes
}

// Track active abort controllers per session
const activeControllers = new Map<string, AbortController>()

// ---------- Export Helpers ----------

function sessionToMarkdown(data: {
  session: { id: string; title: string; createdAt: number; updatedAt: number }
  messages: Array<{ id: string; role: string; content: string; createdAt: number }>
  receipts: Array<{ messageId: string; totalTokens: number; itemCount: number }>
  compressionRecords: Array<{ summary: string; messageCount: number; originalTokens: number; summaryTokens: number; createdAt: number }>
}): string {
  const lines: string[] = []
  lines.push(`# ${data.session.title}`)
  lines.push('')
  lines.push(`> 导出时间: ${new Date().toLocaleString('zh-CN')}`)
  lines.push(`> 创建时间: ${new Date(data.session.createdAt).toLocaleString('zh-CN')}`)
  lines.push('')

  // Compression records
  if (data.compressionRecords.length > 0) {
    lines.push('## 压缩历史')
    lines.push('')
    for (const rec of data.compressionRecords) {
      lines.push(`### 压缩 ${rec.messageCount} 条消息 (${new Date(rec.createdAt).toLocaleString('zh-CN')})`)
      lines.push(`- 原始: ${rec.originalTokens} tokens`)
      lines.push(`- 摘要: ${rec.summaryTokens} tokens`)
      lines.push('')
      lines.push(rec.summary)
      lines.push('')
    }
  }

  // Messages
  lines.push('## 对话记录')
  lines.push('')
  const receiptMap = new Map(data.receipts.map(r => [r.messageId, r]))
  for (const msg of data.messages) {
    const role = msg.role === 'user' ? '🧑 用户' : msg.role === 'assistant' ? '🤖 Rondo Loop' : '系统'
    lines.push(`### ${role}`)
    lines.push(`> ${new Date(msg.createdAt).toLocaleString('zh-CN')}`)
    lines.push('')
    lines.push(msg.content)
    lines.push('')

    const receipt = receiptMap.get(msg.id)
    if (receipt) {
      lines.push(`<details><summary>Context Receipt: ${receipt.itemCount} items, ${receipt.totalTokens} tokens</summary></details>`)
      lines.push('')
    }
  }

  return lines.join('\n')
}

function memoryToMarkdown(data: {
  candidates: MemoryItemData[]
  active: MemoryItemData[]
  archived: MemoryItemData[]
}): string {
  const lines: string[] = []
  lines.push('# Rondo Loop 记忆导出')
  lines.push('')
  lines.push(`> 导出时间: ${new Date().toLocaleString('zh-CN')}`)
  lines.push('')

  const typeLabels: Record<string, string> = {
    preference: '偏好', decision: '决定', fact: '事实', constraint: '约束'
  }

  const formatMemory = (mem: MemoryItemData) => {
    const type = typeLabels[mem.type] || mem.type
    const scope = mem.scope === 'global' ? '全局' : '会话'
    return `- **[${type}]** (${scope}) ${mem.content}\n  - 原因: ${mem.reason}\n  - 召回次数: ${mem.recallCount}`
  }

  if (data.active.length > 0) {
    lines.push('## 已激活记忆')
    lines.push('')
    for (const mem of data.active) {
      lines.push(formatMemory(mem))
      lines.push('')
    }
  }

  if (data.candidates.length > 0) {
    lines.push('## 待确认记忆')
    lines.push('')
    for (const mem of data.candidates) {
      lines.push(formatMemory(mem))
      lines.push('')
    }
  }

  if (data.archived.length > 0) {
    lines.push('## 已归档记忆')
    lines.push('')
    for (const mem of data.archived) {
      lines.push(formatMemory(mem))
      lines.push('')
    }
  }

  if (data.active.length === 0 && data.candidates.length === 0 && data.archived.length === 0) {
    lines.push('暂无记忆数据。')
  }

  return lines.join('\n')
}

export function registerIpcHandlers(): void {
  // ---------- Sessions ----------

  ipcMain.handle('session:list', () => {
    return listSessions()
  })

  ipcMain.handle('session:create', () => {
    return createSession()
  })

  ipcMain.handle('session:get', (_event, id: string) => {
    const session = getSession(id)
    if (!session) return null
    const msgs = listMessages(id)
    return { ...session, messages: msgs }
  })

  ipcMain.handle('session:delete', (_event, id: string) => {
    deleteSession(id)
    return true
  })

  ipcMain.handle('session:update', (_event, id: string, data: { title?: string }) => {
    updateSession(id, data)
    return getSession(id)
  })

  // ---------- Settings ----------

  ipcMain.handle('settings:get', () => {
    return getAllSettings()
  })

  ipcMain.handle('settings:set', (_event, keyValues: Record<string, string>) => {
    for (const [key, value] of Object.entries(keyValues)) {
      setSetting(key, value)
    }
    return true
  })

  ipcMain.handle('settings:test', async (_event, config) => {
    return testConnection(config)
  })

  // ---------- Chat ----------

  ipcMain.handle('chat:send', async (event, sessionId: string, userMessage: string) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return

    try {
    const config = getArkConfig()
    if (!config) {
      win.webContents.send('chat:error', {
        sessionId,
        error: { code: 'config', message: '未配置 API Key 或模型 ID，请先完成设置' }
      })
      return
    }

    // Save user message and capture ID
    const userMsg = addMessage(sessionId, 'user', userMessage)

    // Auto-generate title from first message
    const existingMessages = listMessages(sessionId)
    if (existingMessages.length === 1) {
      const title = userMessage.slice(0, 40) + (userMessage.length > 40 ? '...' : '')
      updateSession(sessionId, { title })
    }

    const contextWindow = parseInt(getSetting('context_window') || '128000', 10)

    // Run compression if needed (before assembling context)
    try {
      await compressIfNeeded(
        config,
        sessionId,
        existingMessages.map((m) => ({
          id: m.id,
          role: m.role as 'user' | 'assistant' | 'system',
          content: m.content,
          createdAt: m.createdAt,
        })),
        contextWindow,
        config.maxTokens
      )
    } catch (err) {
      logger.error({ err, sessionId }, 'Compression check failed, continuing without compression')
    }

    // Load compression records and active memories for context assembly
    const compressionRecords = getCompressionRecordsBySession(sessionId)
    const activeMemories = listActiveMemory()

    // Assemble context
    const { apiMessages, receipt, recalledMemoryIds } = assembleContext(
      sessionId,
      existingMessages.map((m) => ({
        id: m.id,
        role: m.role as 'user' | 'assistant' | 'system',
        content: m.content,
        createdAt: m.createdAt,
      })),
      userMessage,
      config.modelId,
      contextWindow,
      config.maxTokens,
      activeMemories,
      compressionRecords
    )

    // Update memory recall stats
    if (recalledMemoryIds.length > 0) {
      updateMemoryRecall(recalledMemoryIds)
    }

    // Send preparing event with context summary
    if (!win.isDestroyed()) {
      win.webContents.send('chat:preparing', {
        sessionId,
        itemCount: receipt.items.length,
        totalTokens: receipt.totalTokens,
        categories: receipt.categories,
      })
    }

    // Create abort controller
    const controller = new AbortController()
    activeControllers.set(sessionId, controller)

    logger.info({ sessionId, messageCount: apiMessages.length, totalTokens: receipt.totalTokens }, 'Sending chat request')

    await streamChat(
      config,
      apiMessages,
      {
        onChunk: (chunk) => {
          if (!win.isDestroyed()) {
            win.webContents.send('chat:chunk', { sessionId, chunk })
          }
        },
        onDone: (fullText) => {
          let assistantMessageId: string | undefined
          if (fullText) {
            const msg = addMessage(sessionId, 'assistant', fullText)
            assistantMessageId = msg.id
          }
          activeControllers.delete(sessionId)

          let receiptId: string | undefined
          if (assistantMessageId) {
            receiptId = saveContextReceipt({
              sessionId,
              messageId: assistantMessageId,
              model: receipt.model,
              timestamp: receipt.timestamp,
              totalTokens: receipt.totalTokens,
              maxTokens: receipt.maxTokens,
              items: receipt.items,
              categories: receipt.categories,
              budget: receipt.budget,
            })
          }

          if (!win.isDestroyed()) {
            win.webContents.send('chat:done', {
              sessionId,
              receiptId,
              messageId: assistantMessageId,
              totalTokens: receipt.totalTokens,
              itemCount: receipt.items.length,
            })
          }
          logger.info({ sessionId, responseLength: fullText.length, receiptId }, 'Chat response complete')

          // Trigger memory extraction asynchronously (fire-and-forget)
          if (fullText && fullText.length > 10) {
            extractMemoryCandidates(config, sessionId, userMessage, fullText, userMsg.id)
              .then((newCandidates) => {
                if (newCandidates.length > 0 && !win.isDestroyed()) {
                  win.webContents.send('memory:candidatesReady', {
                    count: newCandidates.length,
                  })
                  logger.info({ sessionId, count: newCandidates.length }, 'Memory candidates ready')
                }
              })
              .catch((err) => {
                logger.error({ err, sessionId }, 'Memory extraction failed')
              })
          }
        },
        onError: async (error) => {
          activeControllers.delete(sessionId)
          const errInfo =
            error instanceof ArkApiError
              ? { code: error.code, message: error.message }
              : { code: 'unknown', message: error.message }

          // Auto-retry with aggressive compression on context_length error
          if (error instanceof ArkApiError && error.code === 'context_length') {
            logger.info({ sessionId }, 'Context length exceeded, triggering forced compression')
            try {
              const forcedConfig = { ...config }
              const allMessages = listMessages(sessionId).map((m) => ({
                id: m.id, role: m.role as 'user' | 'assistant' | 'system', content: m.content, createdAt: m.createdAt
              }))
              // Force compress with 50% threshold (more aggressive)
              const ctxWindow = parseInt(getSetting('context_window') || '128000', 10)
              await compressIfNeeded(forcedConfig, sessionId, allMessages, ctxWindow, config.maxTokens)
              // Reload compression records and reassemble context
              const newCompressionRecords = getCompressionRecordsBySession(sessionId)
              const activeMems = listActiveMemory()
              const { apiMessages: retryApiMessages, receipt: retryReceipt } = assembleContext(
                sessionId,
                allMessages.map((m) => ({ id: m.id, role: m.role, content: m.content, createdAt: m.createdAt })),
                userMessage,
                config.modelId,
                ctxWindow,
                config.maxTokens,
                activeMems,
                newCompressionRecords
              )
              logger.info({ sessionId, newMsgCount: retryApiMessages.length }, 'Retrying after forced compression')
              // Notify renderer that compression happened
              if (!win.isDestroyed()) {
                win.webContents.send('chat:preparing', {
                  sessionId,
                  itemCount: retryReceipt.items.length,
                  totalTokens: retryReceipt.totalTokens,
                  categories: retryReceipt.categories,
                })
              }
              // Re-send the request with compressed context
              const retryController = new AbortController()
              activeControllers.set(sessionId, retryController)
              await streamChat(config, retryApiMessages, {
                onChunk: (chunk) => {
                  if (!win.isDestroyed()) win.webContents.send('chat:chunk', { sessionId, chunk })
                },
                onDone: (fullText2) => {
                  let assistantMessageId: string | undefined
                  if (fullText2) {
                    const msg = addMessage(sessionId, 'assistant', fullText2)
                    assistantMessageId = msg.id
                  }
                  activeControllers.delete(sessionId)
                  let receiptId2: string | undefined
                  if (assistantMessageId) {
                    receiptId2 = saveContextReceipt({
                      sessionId, messageId: assistantMessageId, model: retryReceipt.model,
                      timestamp: retryReceipt.timestamp, totalTokens: retryReceipt.totalTokens,
                      maxTokens: retryReceipt.maxTokens, items: retryReceipt.items,
                      categories: retryReceipt.categories, budget: retryReceipt.budget,
                    })
                  }
                  if (!win.isDestroyed()) {
                    win.webContents.send('chat:done', {
                      sessionId, receiptId: receiptId2, messageId: assistantMessageId,
                      totalTokens: retryReceipt.totalTokens, itemCount: retryReceipt.items.length,
                    })
                  }
                  logger.info({ sessionId, receiptId: receiptId2 }, 'Auto-retry after compression succeeded')
                },
                onError: (err2) => {
                  activeControllers.delete(sessionId)
                  const errInfo2 = err2 instanceof ArkApiError
                    ? { code: err2.code, message: err2.message }
                    : { code: 'unknown', message: err2.message }
                  if (!win.isDestroyed()) {
                    win.webContents.send('chat:error', { sessionId, error: errInfo2 })
                  }
                  logger.error({ sessionId, err: errInfo2 }, 'Auto-retry after compression failed')
                },
              }, retryController.signal)
              return // Don't fall through to error
            } catch (compressErr) {
              logger.error({ sessionId, err: compressErr }, 'Forced compression failed')
              errInfo.message = '上下文过长，自动压缩失败，请尝试开启新会话'
              errInfo.code = 'context_length'
            }
          }

          if (!win.isDestroyed()) {
            win.webContents.send('chat:error', { sessionId, error: errInfo })
          }
          logger.error({ sessionId, err: errInfo }, 'Chat error')
        }
      },
      controller.signal
    )
    } catch (err) {
      // Bug 2 fix: catch all errors to prevent permanent stuck state
      const errMsg = err instanceof Error ? err.message : '未知错误'
      if (!win.isDestroyed()) {
        win.webContents.send('chat:error', {
          sessionId,
          error: { code: 'unknown', message: errMsg }
        })
      }
      logger.error({ sessionId, err }, 'Unexpected error in chat:send')
    }
  })

  ipcMain.handle('chat:stop', (_event, sessionId: string) => {
    const controller = activeControllers.get(sessionId)
    if (controller) {
      controller.abort()
      activeControllers.delete(sessionId)
      logger.info({ sessionId }, 'Generation stopped')
    }
    // Kill all processes spawned by this session (bash tool)
    killSessionProcesses(sessionId)
    return true
  })

  ipcMain.handle('chat:retry', async (event, sessionId: string) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return

    try {
    const config = getArkConfig()
    if (!config) {
      win.webContents.send('chat:error', {
        sessionId,
        error: { code: 'config', message: '未配置 API Key 或模型 ID，请先完成设置' }
      })
      return
    }

    const existingMessages = listMessages(sessionId)
    if (existingMessages.length === 0) return

    const contextWindow = parseInt(getSetting('context_window') || '128000', 10)

    // Run compression if needed
    try {
      await compressIfNeeded(
        config,
        sessionId,
        existingMessages.map((m) => ({
          id: m.id,
          role: m.role as 'user' | 'assistant' | 'system',
          content: m.content,
          createdAt: m.createdAt,
        })),
        contextWindow,
        config.maxTokens
      )
    } catch (err) {
      logger.error({ err, sessionId }, 'Compression check failed during retry')
    }

    const compressionRecords = getCompressionRecordsBySession(sessionId)
    const activeMemories = listActiveMemory()

    const { apiMessages, receipt, recalledMemoryIds } = assembleContextForRetry(
      sessionId,
      existingMessages.map((m) => ({
        id: m.id,
        role: m.role as 'user' | 'assistant' | 'system',
        content: m.content,
        createdAt: m.createdAt
      })),
      config.modelId,
      contextWindow,
      config.maxTokens,
      activeMemories,
      compressionRecords
    )

    if (recalledMemoryIds.length > 0) {
      updateMemoryRecall(recalledMemoryIds)
    }

    if (!win.isDestroyed()) {
      win.webContents.send('chat:preparing', {
        sessionId,
        itemCount: receipt.items.length,
        totalTokens: receipt.totalTokens,
        categories: receipt.categories,
      })
    }

    const controller = new AbortController()
    activeControllers.set(sessionId, controller)

    logger.info({ sessionId, messageCount: apiMessages.length, totalTokens: receipt.totalTokens }, 'Retrying chat request')

    // Find last user message for memory extraction
    const lastUserMsg = [...existingMessages].reverse().find((m) => m.role === 'user')

    await streamChat(
      config,
      apiMessages,
      {
        onChunk: (chunk) => {
          if (!win.isDestroyed()) {
            win.webContents.send('chat:chunk', { sessionId, chunk })
          }
        },
        onDone: (fullText) => {
          let assistantMessageId: string | undefined
          if (fullText) {
            const msg = addMessage(sessionId, 'assistant', fullText)
            assistantMessageId = msg.id
          }
          activeControllers.delete(sessionId)

          let receiptId: string | undefined
          if (assistantMessageId) {
            receiptId = saveContextReceipt({
              sessionId,
              messageId: assistantMessageId,
              model: receipt.model,
              timestamp: receipt.timestamp,
              totalTokens: receipt.totalTokens,
              maxTokens: receipt.maxTokens,
              items: receipt.items,
              categories: receipt.categories,
              budget: receipt.budget,
            })
          }

          if (!win.isDestroyed()) {
            win.webContents.send('chat:done', {
              sessionId,
              receiptId,
              messageId: assistantMessageId,
              totalTokens: receipt.totalTokens,
              itemCount: receipt.items.length,
            })
          }
          logger.info({ sessionId, responseLength: fullText.length, receiptId }, 'Retry response complete')

          // Fix: Also trigger memory extraction on retry
          if (fullText && fullText.length > 10 && lastUserMsg) {
            extractMemoryCandidates(config, sessionId, lastUserMsg.content, fullText, lastUserMsg.id)
              .then((newCandidates) => {
                if (newCandidates.length > 0 && !win.isDestroyed()) {
                  win.webContents.send('memory:candidatesReady', {
                    count: newCandidates.length,
                  })
                  logger.info({ sessionId, count: newCandidates.length }, 'Memory candidates ready (retry)')
                }
              })
              .catch((err) => {
                logger.error({ err, sessionId }, 'Memory extraction failed (retry)')
              })
          }
        },
        onError: (error) => {
          activeControllers.delete(sessionId)
          const errInfo =
            error instanceof ArkApiError
              ? { code: error.code, message: error.message }
              : { code: 'unknown', message: error.message }

          if (error instanceof ArkApiError && error.code === 'context_length') {
            errInfo.message = '上下文过长，已触发自动压缩，请点击重试'
            errInfo.code = 'context_length'
          }

          if (!win.isDestroyed()) {
            win.webContents.send('chat:error', { sessionId, error: errInfo })
          }
          logger.error({ sessionId, err: errInfo }, 'Retry error')
        }
      },
      controller.signal
    )
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : '未知错误'
      if (!win.isDestroyed()) {
        win.webContents.send('chat:error', {
          sessionId,
          error: { code: 'unknown', message: errMsg }
        })
      }
      logger.error({ sessionId, err }, 'Unexpected error in chat:retry')
    }
  })

  // ---------- Agent (v0.2) ----------

  // Marker prefix used to persist an approved plan as a renderable message.
  const PLAN_MESSAGE_PREFIX = '\u0000RONDO_PLAN\u0000'

  /**
   * Shared agent runner used by both agent:run and agent:executePlan.
   * - persistUserMessage: whether to store `userMessage` as a new user message.
   * - runOptions: mode/phase/approvedPlan for the loop.
   */
  async function runAgentSession(
    win: BrowserWindow,
    sessionId: string,
    userMessage: string,
    runOptions: RunOptions,
    persistUserMessage: boolean
  ): Promise<void> {
    try {
      const config = getArkConfig()
      if (!config) {
        win.webContents.send('chat:error', {
          sessionId,
          error: { code: 'config', message: '未配置 API Key 或模型 ID，请先完成设置' }
        })
        return
      }

      // Save user message (only for a fresh turn, not for plan execution)
      const userMsg = persistUserMessage
        ? addMessage(sessionId, 'user', userMessage)
        : { id: `exec-${Date.now()}` }

      // Auto-generate title from first message
      const existingMessages = listMessages(sessionId)
      if (persistUserMessage && existingMessages.length === 1) {
        const title = userMessage.slice(0, 40) + (userMessage.length > 40 ? '...' : '')
        updateSession(sessionId, { title })
      }

      const contextWindow = parseInt(getSetting('context_window') || '128000', 10)

      // Plan marker messages are UI-only (rendered as plan cards). They must never
      // reach the LLM — filter them out of everything fed into context/compression.
      const contextInputMessages = existingMessages.filter(
        (m) => !m.content.startsWith(PLAN_MESSAGE_PREFIX)
      )

      // Run compression if needed
      try {
        await compressIfNeeded(
          config,
          sessionId,
          contextInputMessages.map((m) => ({
            id: m.id,
            role: m.role as 'user' | 'assistant' | 'system',
            content: m.content,
            createdAt: m.createdAt,
          })),
          contextWindow,
          config.maxTokens
        )
      } catch (err) {
        logger.error({ err, sessionId }, 'Compression check failed, continuing')
      }

      // Load compression records + active memories
      const compressionRecords = getCompressionRecordsBySession(sessionId)
      const activeMemories = listActiveMemory()

      // Assemble context (system prompt + memory + recovery summary + history)
      const { apiMessages: contextMessages, receipt, recalledMemoryIds } = assembleContext(
        sessionId,
        contextInputMessages.map((m) => ({
          id: m.id,
          role: m.role as 'user' | 'assistant' | 'system',
          content: m.content,
          createdAt: m.createdAt,
        })),
        userMessage,
        config.modelId,
        contextWindow,
        config.maxTokens,
        activeMemories,
        compressionRecords
      )

      // Update memory recall stats
      if (recalledMemoryIds.length > 0) {
        updateMemoryRecall(recalledMemoryIds)
      }

      // Build agent messages from assembled context (skip system prompt, loop adds its own)
      const agentMessages: AgentMessage[] = contextMessages
        .filter(m => m.role !== 'system')
        .map(m => ({
          role: m.role as 'user' | 'assistant',
          content: m.content,
        }))

      // Ensure workspace exists
      getSessionWorkspace(sessionId)

      // Create abort controller
      const controller = new AbortController()
      activeControllers.set(sessionId, controller)

      // Notify frontend that agent is starting
      if (!win.isDestroyed()) {
        win.webContents.send('chat:preparing', {
          sessionId,
          itemCount: 0,
          totalTokens: 0,
          categories: [],
        })
      }

      logger.info({ sessionId, messageCount: agentMessages.length }, 'Agent loop starting')

      let fullText = ''

      const callbacks: AgentCallbacks = {
        onChunk: (chunk) => {
          fullText += chunk
          if (!win.isDestroyed()) {
            win.webContents.send('chat:chunk', { sessionId, chunk })
          }
        },
        onToolStart: (toolCall: ToolCall) => {
          if (!win.isDestroyed()) {
            let argsSummary = ''
            try {
              const args = JSON.parse(toolCall.function.arguments)
              if (args.path) argsSummary = args.path
              else if (args.command) argsSummary = args.command
            } catch { argsSummary = toolCall.function.arguments.slice(0, 80) }

            win.webContents.send('tool:start', {
              sessionId,
              toolCallId: toolCall.id,
              toolName: toolCall.function.name,
              argsSummary,
            })
          }
        },
        onToolOutput: (toolCall: ToolCall, chunk: string) => {
          if (!win.isDestroyed()) {
            win.webContents.send('tool:output', {
              sessionId,
              toolCallId: toolCall.id,
              output: chunk,
            })
          }
        },
        onToolDone: (toolCall: ToolCall, result: string, isError: boolean) => {
          if (!win.isDestroyed()) {
            win.webContents.send('tool:done', {
              sessionId,
              toolCallId: toolCall.id,
              toolName: toolCall.function.name,
              result,
              isError,
            })
          }
        },
        onDone: (finalText, agentTotalTokens) => {
          activeControllers.delete(sessionId)

          // Save assistant message
          let assistantMessageId: string | undefined
          if (finalText) {
            const msg = addMessage(sessionId, 'assistant', finalText)
            assistantMessageId = msg.id
          }

          // Save Context Receipt
          let receiptId: string | undefined
          if (assistantMessageId) {
            const totalTokens = agentTotalTokens + receipt.totalTokens
            receiptId = saveContextReceipt({
              sessionId,
              messageId: assistantMessageId,
              model: receipt.model,
              timestamp: receipt.timestamp,
              totalTokens,
              maxTokens: receipt.maxTokens,
              items: receipt.items,
              categories: receipt.categories,
              budget: receipt.budget,
            })
          }

          if (!win.isDestroyed()) {
            win.webContents.send('chat:done', {
              sessionId,
              receiptId,
              messageId: assistantMessageId,
              totalTokens: agentTotalTokens + receipt.totalTokens,
              itemCount: receipt.items.length,
            })
          }
          logger.info({ sessionId, responseLength: finalText.length, receiptId }, 'Agent loop completed')

          // Trigger memory extraction
          if (finalText && finalText.length > 10) {
            extractMemoryCandidates(config, sessionId, userMessage, finalText, userMsg.id)
              .then((newCandidates) => {
                if (newCandidates.length > 0 && !win.isDestroyed()) {
                  win.webContents.send('memory:candidatesReady', { count: newCandidates.length })
                }
              })
              .catch((err) => logger.error({ err, sessionId }, 'Memory extraction failed'))
          }
        },
        onError: (error) => {
          activeControllers.delete(sessionId)

          // Save partial text if any
          if (fullText) {
            addMessage(sessionId, 'assistant', fullText)
          }

          const code = error instanceof ApiError ? error.code : 'unknown'
          if (!win.isDestroyed()) {
            win.webContents.send('chat:error', {
              sessionId,
              error: { code, message: error.message },
            })
          }
          logger.error({ sessionId, code, err: error.message }, 'Agent loop error')
        },
        onPlanReady: (plan) => {
          activeControllers.delete(sessionId)
          // Persist the plan as a special assistant message so it survives reloads.
          const msg = addMessage(sessionId, 'assistant', PLAN_MESSAGE_PREFIX + JSON.stringify(plan))
          if (!win.isDestroyed()) {
            win.webContents.send('plan:ready', { sessionId, plan, messageId: msg.id })
            // Signal the turn is over (planning produced a plan, awaiting user).
            // No messageId → the plan card message won't get a (meaningless) receipt.
            win.webContents.send('chat:done', {
              sessionId,
              totalTokens: 0,
              itemCount: 0,
            })
          }
          logger.info({ sessionId, steps: plan.steps.length }, 'Plan ready for review')
        },
        onStepProgress: (stepIndex, status) => {
          if (!win.isDestroyed()) {
            win.webContents.send('plan:progress', { sessionId, stepIndex, status })
          }
        },
      }

      await runAgentLoop(config, sessionId, agentMessages, callbacks, runOptions, controller.signal)

    } catch (err) {
      const errMsg = err instanceof Error ? err.message : '未知错误'
      const code = err instanceof ApiError ? err.code : 'unknown'
      if (!win.isDestroyed()) {
        win.webContents.send('chat:error', {
          sessionId,
          error: { code, message: errMsg },
        })
      }
      logger.error({ sessionId, code, err }, 'Unexpected error in agent session')
    }
  }

  ipcMain.handle('agent:run', async (event, sessionId: string, userMessage: string, mode?: 'code' | 'plan') => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    // Persist selected mode on the session (immediate effect for next turns).
    const effectiveMode: 'code' | 'plan' = mode === 'plan' ? 'plan' : 'code'
    updateSession(sessionId, { agentMode: effectiveMode })
    const runOptions: RunOptions =
      effectiveMode === 'plan' ? { mode: 'plan', phase: 'planning' } : { mode: 'code' }
    await runAgentSession(win, sessionId, userMessage, runOptions, true)
  })

  ipcMain.handle('agent:executePlan', async (event, sessionId: string, approvedPlan: Plan) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    const runOptions: RunOptions = { mode: 'plan', phase: 'execution', approvedPlan }
    // Feed the approved plan in as the user turn content (not persisted as a new user msg;
    // the plan is already stored as a plan message).
    const planText = `请按已批准的计划执行。`
    await runAgentSession(win, sessionId, planText, runOptions, false)
  })

  // ---------- Context Receipts ----------

  ipcMain.handle('context:getReceipt', (_event, messageId: string) => {
    return getContextReceipt(messageId) || null
  })

  ipcMain.handle('context:getReceiptSummaries', (_event, sessionId: string) => {
    return getContextReceiptSummariesBySession(sessionId)
  })

  // ---------- Compression ----------

  ipcMain.handle('compression:listRecords', (_event, sessionId: string) => {
    return getCompressionRecordsBySession(sessionId)
  })

  // ---------- Memory ----------

  ipcMain.handle('memory:listCandidates', () => {
    return listCandidates()
  })

  ipcMain.handle('memory:listActive', () => {
    return listActiveMemory()
  })

  ipcMain.handle('memory:accept', (_event, id: string, edits?: { content?: string; type?: string; scope?: string }) => {
    return acceptMemoryCandidate(id, edits)
  })

  ipcMain.handle('memory:reject', (_event, id: string) => {
    rejectMemoryCandidate(id)
    return true
  })

  ipcMain.handle('memory:update', (_event, id: string, data: { content?: string; type?: string; scope?: string }) => {
    return updateMemory(id, data)
  })

  ipcMain.handle('memory:archive', (_event, id: string) => {
    archiveMemory(id)
    return true
  })

  ipcMain.handle('memory:get', (_event, id: string) => {
    return getMemoryById(id)
  })

  ipcMain.handle('memory:countCandidates', () => {
    return countCandidates()
  })

  // ---------- Settings check ----------

  ipcMain.handle('settings:isConfigured', () => {
    const apiKey = getSetting('api_key')
    const modelId = getSetting('model_id')
    return !!(apiKey && modelId)
  })

  // ---------- Data Export ----------

  ipcMain.handle('data:exportSession', async (_event, sessionId: string) => {
    const data = exportSessionData(sessionId)
    if (!data) return { success: false, message: '会话不存在' }

    const result = await dialog.showSaveDialog({
      title: '导出会话',
      defaultPath: `session-${data.session.title.slice(0, 20).replace(/[^a-zA-Z0-9\u4e00-\u9fff]/g, '_')}-${Date.now()}.md`,
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    })

    if (result.canceled || !result.filePath) return { success: false, message: '已取消' }

    const md = sessionToMarkdown(data)
    writeFileSync(result.filePath, md, 'utf-8')
    return { success: true, message: result.filePath }
  })

  ipcMain.handle('data:exportMemory', async () => {
    const data = exportAllMemory()

    const result = await dialog.showSaveDialog({
      title: '导出记忆',
      defaultPath: `memory-export-${Date.now()}.md`,
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    })

    if (result.canceled || !result.filePath) return { success: false, message: '已取消' }

    const md = memoryToMarkdown(data)
    writeFileSync(result.filePath, md, 'utf-8')
    return { success: true, message: result.filePath }
  })

  ipcMain.handle('data:deleteAll', async () => {
    const result = await dialog.showMessageBox({
      type: 'warning',
      buttons: ['确认删除', '取消'],
      defaultId: 1,
      title: '删除全部数据',
      message: '确认删除全部本地数据？',
      detail: '这将永久删除所有会话、消息、记忆、上下文回执和压缩记录。此操作不可撤销。',
    })

    if (result.response !== 0) return { success: false, message: '已取消' }

    deleteAllData()
    logger.info('All local data deleted')
    return { success: true, message: '已删除全部数据' }
  })

  ipcMain.handle('data:getDbPath', () => {
    return join(app.getPath('userData'), 'rondo-loop.db')
  })

  // ---------- Workspace (v0.2) ----------

  ipcMain.handle('workspace:listFiles', (_event, sessionId: string) => {
    let rootName = 'workspace'
    try {
      const root = getSessionWorkspace(sessionId)
      rootName = isExternalWorkspace(sessionId) ? basename(root) : 'workspace'
      // Lazy loading: only read the root's immediate children. Sub-directories are
      // marked hasChildren and loaded on demand via workspace:listDir.
      const rootNode: FileTreeNode = { name: rootName, path: '.', type: 'directory' }
      rootNode.children = readDirShallow(root, root)
      return rootNode
    } catch {
      return { name: rootName, path: '.', type: 'directory', children: [] }
    }
  })

  // Lazy-load a single directory's immediate children (v0.3).
  ipcMain.handle('workspace:listDir', (_event, sessionId: string, dirPath: string) => {
    try {
      const root = getSessionWorkspace(sessionId)
      const absPath = resolveSafePath(sessionId, dirPath)
      return readDirShallow(absPath, root)
    } catch (err) {
      logger.error({ err, sessionId, dirPath }, 'listDir failed')
      return []
    }
  })

  ipcMain.handle('workspace:readFile', (_event, sessionId: string, filePath: string) => {
    try {
      const absPath = resolveSafePath(sessionId, filePath)
      const content = readFileSync(absPath, 'utf-8')
      return { success: true, content }
    } catch (err) {
      return { success: false, content: '', error: err instanceof Error ? err.message : String(err) }
    }
  })

  // ---------- Workspace folder binding (v0.3) ----------

  ipcMain.handle('workspace:openFolder', async (event, sessionId: string) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const result = win
      ? await dialog.showOpenDialog(win, {
          properties: ['openDirectory', 'createDirectory'],
          title: '选择工作目录',
        })
      : await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'], title: '选择工作目录' })
    if (result.canceled || !result.filePaths[0]) return { canceled: true }
    const path = result.filePaths[0]
    updateSession(sessionId, { workspacePath: path })
    const hasGit = existsSync(join(path, '.git'))
    logger.info(`[workspace] session ${sessionId} bound to external folder: ${path}`)
    return { canceled: false, path, isExternal: true, hasGit }
  })

  ipcMain.handle('workspace:useManaged', (_event, sessionId: string) => {
    updateSession(sessionId, { workspacePath: null })
    return { path: getManagedWorkspace(sessionId), isExternal: false }
  })

  ipcMain.handle('workspace:current', (_event, sessionId: string) => {
    try {
      const path = getSessionWorkspace(sessionId)
      return { path, isExternal: isExternalWorkspace(sessionId) }
    } catch (err) {
      return { path: '', isExternal: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
}
