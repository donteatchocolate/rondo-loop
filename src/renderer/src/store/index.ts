import { create } from 'zustand'
import type {
  SessionInfo,
  MessageInfo,
  Settings,
  ChatError,
  ContextReceipt,
  ContextPreparingInfo,
  ChatDoneInfo,
  MemoryItem,
  CompressionRecord,
  AgentMode,
  Plan,
  PlanStepStatus,
  WorkspaceInfo,
} from '../types'

export interface ActivePlan {
  plan: Plan
  messageId: string
  // per-step status, index-aligned with plan.steps
  stepStatus: PlanStepStatus[]
  // review = awaiting user approval; executing = approved & running; done = finished
  phase: 'review' | 'executing' | 'done'
}

export interface ToolCallState {
  id: string
  toolName: string
  argsSummary: string
  status: 'running' | 'done' | 'error'
  result?: string
  isError?: boolean
  output?: string  // accumulated stdout/stderr for bash
}

export interface TerminalEntry {
  id: string
  command: string
  output: string
  status: 'running' | 'done' | 'error'
}

interface AppState {
  // Sessions
  sessions: SessionInfo[]
  currentSessionId: string | null
  messages: MessageInfo[]

  // Streaming
  isStreaming: boolean
  streamingSessionId: string | null  // which session is currently streaming
  isPreparingContext: boolean
  streamingContent: string
  preparingInfo: ContextPreparingInfo | null

  // Settings
  settings: Settings
  isConfigured: boolean
  showSettings: boolean
  testStatus: 'idle' | 'testing' | 'success' | 'error'
  testMessage: string

  // Error
  error: string | null
  // Non-error informational notice (amber, dismissible)
  notice: string | null

  // Inspector
  inspectorOpen: boolean
  inspectorTab: 'context' | 'memory' | 'files' | 'compression'
  selectedReceipt: ContextReceipt | null
  isLoadingReceipt: boolean

  // Receipt cache: messageId -> { totalTokens, itemCount }
  receiptSummaries: Record<string, { totalTokens: number; itemCount: number }>

  // Agent tool calls (current session)
  toolCalls: ToolCallState[]

  // Terminal panel
  terminalOpen: boolean
  terminalOutput: TerminalEntry[]
  terminalHeight: number

  // File tree
  fileTree: import('../types').FileTreeNode | null
  selectedFilePath: string | null
  selectedFileContent: string | null
  isLoadingFileTree: boolean

  // Agent mode & workspace (v0.3)
  agentMode: AgentMode
  workspaceInfo: WorkspaceInfo | null
  activePlan: ActivePlan | null

  // Memory
  candidates: MemoryItem[]
  activeMemories: MemoryItem[]
  candidateBadge: number

  // Compression
  compressionRecords: CompressionRecord[]

  // Actions
  init: () => Promise<void>
  loadSessions: () => Promise<void>
  selectSession: (id: string) => Promise<void>
  createSession: () => Promise<void>
  deleteSession: (id: string) => Promise<void>
  sendMessage: (content: string) => Promise<void>
  retry: () => Promise<void>
  stopGeneration: () => Promise<void>
  sendMessageAgent: (content: string) => Promise<void>

  // File tree
  loadFileTree: () => Promise<void>
  selectFile: (path: string) => Promise<void>
  closeFile: () => void

  // Agent mode & workspace (v0.3)
  setAgentMode: (mode: AgentMode) => Promise<void>
  loadWorkspaceInfo: () => Promise<void>
  openFolder: () => Promise<void>
  useManagedWorkspace: () => Promise<void>
  approvePlan: (plan: Plan) => Promise<void>
  rejectPlan: (feedback: string) => Promise<void>
  dismissPlan: () => void

  // Terminal panel
  toggleTerminal: () => void
  setTerminalOpen: (open: boolean) => void
  setTerminalHeight: (height: number) => void
  clearTerminal: () => void
  loadSettings: () => Promise<void>
  saveSettings: (settings: Settings) => Promise<void>
  testConnection: (settings: Settings) => Promise<void>
  setShowSettings: (show: boolean) => void
  clearError: () => void
  clearNotice: () => void

  // Inspector actions
  toggleInspector: () => void
  setInspectorOpen: (open: boolean) => void
  setInspectorTab: (tab: 'context' | 'memory' | 'files' | 'compression') => void
  loadReceipt: (messageId: string) => Promise<void>
  closeReceipt: () => void

  // Memory actions
  loadCandidates: () => Promise<void>
  loadActiveMemories: () => Promise<void>
  acceptCandidate: (id: string, edits?: { content?: string; type?: string; scope?: string }) => Promise<void>
  rejectCandidate: (id: string) => Promise<void>
  updateActiveMemory: (id: string, data: { content?: string; type?: string; scope?: string }) => Promise<void>
  archiveActiveMemory: (id: string) => Promise<void>

  // Compression actions
  loadCompressionRecords: (sessionId: string) => Promise<void>

  // Data management
  exportSession: (sessionId: string) => Promise<{ success: boolean; message: string }>
  exportMemory: () => Promise<{ success: boolean; message: string }>
  deleteAllData: () => Promise<{ success: boolean; message: string }>
}

const defaultSettings: Settings = {
  apiKey: '',
  baseUrl: 'https://ark.cn-beijing.volces.com/api/coding/v3',
  modelId: '',
  contextWindow: '128000',
  maxTokens: '4096',
}

export const useStore = create<AppState>((set, get) => {
  let unsubscribeChunk: (() => void) | null = null
  let unsubscribeDone: (() => void) | null = null
  let unsubscribeError: (() => void) | null = null
  let unsubscribePreparing: (() => void) | null = null
  let unsubscribeCandidatesReady: (() => void) | null = null

  return {
    sessions: [],
    currentSessionId: null,
    messages: [],
    isStreaming: false,
    streamingSessionId: null,
    isPreparingContext: false,
    streamingContent: '',
    preparingInfo: null,
    settings: defaultSettings,
    isConfigured: false,
    showSettings: false,
    testStatus: 'idle',
    testMessage: '',
    error: null,
    notice: null,
    inspectorOpen: false,
    inspectorTab: 'context',
    selectedReceipt: null,
    isLoadingReceipt: false,
    receiptSummaries: {},
    toolCalls: [],
    terminalOpen: false,
    terminalOutput: [],
    terminalHeight: 200,
    fileTree: null,
    selectedFilePath: null,
    selectedFileContent: null,
    isLoadingFileTree: false,
    agentMode: 'code',
    workspaceInfo: null,
    activePlan: null,
    candidates: [],
    activeMemories: [],
    candidateBadge: 0,
    compressionRecords: [],

    init: async () => {
      // Setup IPC listeners
      unsubscribeChunk = window.api.chat.onChunk(({ sessionId, chunk }) => {
        const state = get()
        if (state.currentSessionId === sessionId) {
          set({ streamingContent: state.streamingContent + chunk })
        }
      })

      unsubscribePreparing = window.api.chat.onPreparing((data) => {
        const state = get()
        if (state.streamingSessionId === data.sessionId) {
          set({ isPreparingContext: true, preparingInfo: data })
        }
      })

      unsubscribeDone = window.api.chat.onDone((data: ChatDoneInfo) => {
        const state = get()
        // Always refresh sidebar
        get().loadSessions()

        if (state.streamingSessionId === data.sessionId) {
          // If a plan was executing, mark it done. A plan awaiting review is untouched.
          const active = state.activePlan
          const nextPlan =
            active && active.phase === 'executing' ? { ...active, phase: 'done' as const } : active

          set({
            isStreaming: false,
            streamingSessionId: null,
            isPreparingContext: false,
            streamingContent: '',
            preparingInfo: null,
            activePlan: nextPlan,
          })

          if (state.currentSessionId === data.sessionId) {
            // Reload messages from DB to get the saved assistant response
            // But preserve toolCalls so user can review what happened
            window.api.session.get(data.sessionId).then((session) => {
              if (session && get().currentSessionId === data.sessionId) {
                set({ messages: session.messages })
              }
            })

            // Cache receipt summary
            if (data.messageId && data.totalTokens !== undefined && data.itemCount !== undefined) {
              set({
                receiptSummaries: {
                  ...get().receiptSummaries,
                  [data.messageId]: {
                    totalTokens: data.totalTokens,
                    itemCount: data.itemCount,
                  },
                },
              })
            }
          }
        }
      })

      unsubscribeError = window.api.chat.onError(({ sessionId, error }) => {
        const state = get()
        if (state.streamingSessionId === sessionId) {
          set({
            isStreaming: false,
            streamingSessionId: null,
            isPreparingContext: false,
            streamingContent: '',
            preparingInfo: null,
            error: error.message,
          })
        }
      })

      unsubscribeCandidatesReady = window.api.memory.onCandidatesReady(() => {
        get().loadCandidates()
      })

      // Agent tool call events
      window.api.agent.onToolStart(({ sessionId, toolCallId, toolName, argsSummary }) => {
        const state = get()
        if (state.streamingSessionId === sessionId) {
          set({
            toolCalls: [
              ...state.toolCalls,
              { id: toolCallId, toolName, argsSummary, status: 'running' },
            ],
          })

          // If bash command, add terminal entry and auto-open panel
          if (toolName === 'bash') {
            set({
              terminalOpen: true,
              terminalOutput: [
                ...get().terminalOutput,
                { id: toolCallId, command: argsSummary, output: '', status: 'running' },
              ],
            })
          }
        }
      })

      window.api.agent.onToolOutput(({ sessionId, toolCallId, output }) => {
        const state = get()
        if (state.streamingSessionId === sessionId) {
          // Update toolCalls
          set({
            toolCalls: state.toolCalls.map(tc =>
              tc.id === toolCallId
                ? { ...tc, output: (tc.output || '') + output }
                : tc
            ),
          })

          // Update terminal entries
          const termEntries = get().terminalOutput
          set({
            terminalOutput: termEntries.map(te =>
              te.id === toolCallId
                ? { ...te, output: te.output + output }
                : te
            ),
          })
        }
      })

      window.api.agent.onToolDone(({ sessionId, toolCallId, toolName, result, isError }) => {
        const state = get()
        if (state.streamingSessionId === sessionId) {
          set({
            toolCalls: state.toolCalls.map(tc =>
              tc.id === toolCallId
                ? { ...tc, status: isError ? 'error' : 'done', result, isError }
                : tc
            ),
          })

          // Update terminal entry status
          const termEntries = get().terminalOutput
          set({
            terminalOutput: termEntries.map(te =>
              te.id === toolCallId
                ? { ...te, status: isError ? 'error' : 'done' }
                : te
            ),
          })

          // Refresh file tree after file operations
          if (['write_file', 'str_replace', 'delete_file'].includes(toolName)) {
            get().loadFileTree()
          }
        }
      })

      // Plan mode: planning phase produced a plan → show for review
      window.api.agent.onPlanReady(({ sessionId, plan, messageId }) => {
        const state = get()
        if (state.currentSessionId === sessionId) {
          set({
            activePlan: {
              plan,
              messageId,
              stepStatus: plan.steps.map(() => 'pending'),
              phase: 'review',
            },
          })
        }
      })

      // Plan mode: execution phase step progress
      window.api.agent.onStepProgress(({ sessionId, stepIndex, status }) => {
        const state = get()
        if (state.currentSessionId === sessionId && state.activePlan) {
          const stepStatus = [...state.activePlan.stepStatus]
          if (stepIndex >= 0 && stepIndex < stepStatus.length) {
            stepStatus[stepIndex] = status
          }
          set({ activePlan: { ...state.activePlan, stepStatus } })
        }
      })

      await get().loadSessions()
      await get().loadSettings()
      await get().loadCandidates()
      await get().loadActiveMemories()
      const badge = await window.api.memory.countCandidates()
      set({ candidateBadge: badge })
    },

    loadSessions: async () => {
      const sessions = await window.api.session.list()
      set({ sessions })
    },

    selectSession: async (id: string) => {
      const session = await window.api.session.get(id)
      if (session) {
        // Load receipt summaries for all assistant messages in this session
        const summaries = await window.api.context.getReceiptSummaries(id)
        const summaryMap: Record<string, { totalTokens: number; itemCount: number }> = {}
        for (const s of summaries) {
          summaryMap[s.messageId] = { totalTokens: s.totalTokens, itemCount: s.itemCount }
        }

        const state = get()
        const isThisSessionStreaming = state.streamingSessionId === id

        set({
          currentSessionId: id,
          messages: session.messages,
          // Preserve streaming state only if this is the actively streaming session
          isStreaming: isThisSessionStreaming,
          isPreparingContext: isThisSessionStreaming ? state.isPreparingContext : false,
          streamingContent: isThisSessionStreaming ? state.streamingContent : '',
          preparingInfo: isThisSessionStreaming ? state.preparingInfo : null,
          error: null,
          selectedReceipt: null,
          receiptSummaries: summaryMap,
          toolCalls: isThisSessionStreaming ? state.toolCalls : [],
          terminalOutput: isThisSessionStreaming ? state.terminalOutput : [],
          terminalOpen: isThisSessionStreaming ? state.terminalOpen : false,
          // restore this session's saved mode; clear plan card unless still streaming
          agentMode: (session.agentMode as AgentMode) || 'code',
          activePlan: isThisSessionStreaming ? state.activePlan : null,
        })
        // Load compression records for this session
        await get().loadCompressionRecords(id)
        // Load file tree + workspace info for this session
        await get().loadFileTree()
        await get().loadWorkspaceInfo()
      }
    },

    createSession: async () => {
      const session = await window.api.session.create()
      set({ sessions: [session, ...get().sessions] })
      await get().selectSession(session.id)
    },

    deleteSession: async (id: string) => {
      await window.api.session.delete(id)
      if (get().currentSessionId === id) {
        set({ currentSessionId: null, messages: [] })
      }
      await get().loadSessions()
    },

    sendMessage: async (content: string) => {
      const sessionId = get().currentSessionId
      if (!sessionId || get().isStreaming) return

      // Check configuration
      if (!get().isConfigured) {
        set({ showSettings: true, error: '请先配置 API Key 和模型 ID' })
        return
      }

      // Optimistic: add user message to UI immediately
      const optimisticMessage: MessageInfo = {
        id: `optimistic-${Date.now()}`,
        sessionId,
        role: 'user',
        content,
        createdAt: Date.now(),
      }
      set({
        messages: [...get().messages, optimisticMessage],
        isStreaming: true,
        streamingSessionId: sessionId,
        isPreparingContext: true,
        streamingContent: '',
        preparingInfo: null,
        error: null,
      })

      try {
        await window.api.chat.send(sessionId, content)
      } catch (err) {
        // Bug 2 fix: catch IPC errors to prevent permanent stuck state
        set({
          isStreaming: false,
          streamingSessionId: null,
          isPreparingContext: false,
          streamingContent: '',
          preparingInfo: null,
          error: err instanceof Error ? err.message : '发送失败，请重试',
        })
      }
    },

    sendMessageAgent: async (content: string) => {
      const sessionId = get().currentSessionId
      if (!sessionId || get().isStreaming) return

      if (!get().isConfigured) {
        set({ showSettings: true, error: '请先配置 API Key 和模型 ID' })
        return
      }

      const optimisticMessage: MessageInfo = {
        id: `optimistic-${Date.now()}`,
        sessionId,
        role: 'user',
        content,
        createdAt: Date.now(),
      }
      const mode = get().agentMode
      set({
        messages: [...get().messages, optimisticMessage],
        isStreaming: true,
        streamingSessionId: sessionId,
        isPreparingContext: true,
        streamingContent: '',
        preparingInfo: null,
        error: null,
        toolCalls: [],
        // starting a new turn clears any stale plan card
        activePlan: null,
      })

      try {
        await window.api.agent.run(sessionId, content, mode)
      } catch (err) {
        set({
          isStreaming: false,
          streamingSessionId: null,
          isPreparingContext: false,
          streamingContent: '',
          preparingInfo: null,
          error: err instanceof Error ? err.message : '执行失败，请重试',
        })
      }
    },

    retry: async () => {
      const sessionId = get().currentSessionId
      if (!sessionId || get().isStreaming) return

      set({
        isStreaming: true,
        streamingSessionId: sessionId,
        isPreparingContext: true,
        streamingContent: '',
        error: null,
        preparingInfo: null,
      })

      try {
        await window.api.chat.retry(sessionId)
      } catch (err) {
        set({
          isStreaming: false,
          streamingSessionId: null,
          isPreparingContext: false,
          streamingContent: '',
          preparingInfo: null,
          error: err instanceof Error ? err.message : '重试失败，请再试',
        })
      }
    },

    stopGeneration: async () => {
      const sessionId = get().currentSessionId
      if (!sessionId) return
      await window.api.chat.stop(sessionId)
      set({ isStreaming: false, streamingSessionId: null, isPreparingContext: false, streamingContent: '', preparingInfo: null })
      await get().selectSession(sessionId)
    },

    // ---------- File Tree ----------

    loadFileTree: async () => {
      const sessionId = get().currentSessionId
      if (!sessionId) { set({ fileTree: null }); return }
      set({ isLoadingFileTree: true })
      try {
        const tree = await window.api.workspace.listFiles(sessionId)
        set({ fileTree: tree, isLoadingFileTree: false })
      } catch {
        set({ fileTree: null, isLoadingFileTree: false })
      }
    },

    selectFile: async (path: string) => {
      const sessionId = get().currentSessionId
      if (!sessionId) return
      set({ selectedFilePath: path, selectedFileContent: null })
      try {
        const result = await window.api.workspace.readFile(sessionId, path)
        if (result.success) {
          set({ selectedFileContent: result.content })
        } else {
          set({ selectedFileContent: `Error: ${result.error || 'Failed to read file'}` })
        }
      } catch (err) {
        set({ selectedFileContent: `Error: ${err instanceof Error ? err.message : String(err)}` })
      }
    },

    closeFile: () => set({ selectedFilePath: null, selectedFileContent: null }),

    // ---------- Agent Mode & Workspace (v0.3) ----------

    setAgentMode: async (mode) => {
      // Switching mode discards a plan still awaiting review to avoid stale state.
      const active = get().activePlan
      const clearPlan = active && active.phase === 'review'
      set({ agentMode: mode, ...(clearPlan ? { activePlan: null } : {}) })
      const sessionId = get().currentSessionId
      if (sessionId) {
        await window.api.session.update(sessionId, { agentMode: mode })
      }
    },

    loadWorkspaceInfo: async () => {
      const sessionId = get().currentSessionId
      if (!sessionId) return
      try {
        const info = await window.api.workspace.current(sessionId)
        set({ workspaceInfo: info })
      } catch (err) {
        console.error('Failed to load workspace info', err)
      }
    },

    openFolder: async () => {
      const sessionId = get().currentSessionId
      if (!sessionId) return
      const result = await window.api.workspace.openFolder(sessionId)
      if (result && !result.canceled && result.path) {
        set({ workspaceInfo: { path: result.path, isExternal: true } })
        await get().loadFileTree()
        if (result.hasGit) {
          set({ notice: 'Agent 将直接修改此目录内的文件，建议先提交或备份。' })
        }
      }
    },

    useManagedWorkspace: async () => {
      const sessionId = get().currentSessionId
      if (!sessionId) return
      const info = await window.api.workspace.useManaged(sessionId)
      set({ workspaceInfo: info })
      await get().loadFileTree()
    },

    approvePlan: async (plan) => {
      const sessionId = get().currentSessionId
      if (!sessionId) return
      const active = get().activePlan
      // Use the (possibly edited) plan being executed as the source of truth so
      // that step-progress indices stay aligned with what the backend runs.
      set({
        activePlan: active
          ? { ...active, plan, stepStatus: plan.steps.map(() => 'pending'), phase: 'executing' }
          : null,
        isStreaming: true,
        streamingSessionId: sessionId,
        // Clear planning-phase tool blocks so execution starts with a clean view.
        toolCalls: [],
      })
      try {
        await window.api.agent.executePlan(sessionId, plan)
      } catch (err) {
        set({ error: err instanceof Error ? err.message : String(err) })
      }
    },

    rejectPlan: async (feedback) => {
      const sessionId = get().currentSessionId
      set({ activePlan: null })
      if (!sessionId) return
      const msg = feedback.trim()
        ? `这个计划不太行，请重新规划。反馈：${feedback.trim()}`
        : '这个计划不太行，请重新规划。'
      await get().sendMessageAgent(msg)
    },

    dismissPlan: () => set({ activePlan: null }),

    // ---------- Terminal Panel ----------

    toggleTerminal: () => set((s) => ({ terminalOpen: !s.terminalOpen })),
    setTerminalOpen: (open: boolean) => set({ terminalOpen: open }),
    setTerminalHeight: (height: number) => set({ terminalHeight: Math.max(100, Math.min(400, height)) }),
    clearTerminal: () => set({ terminalOutput: [] }),

    loadSettings: async () => {
      const allSettings = await window.api.settings.get()
      const apiFormat = (allSettings.api_format as ApiFormat) || 'anthropic'
      const settings: Settings = {
        apiKey: allSettings.api_key || '',
        baseUrl: allSettings.base_url || (apiFormat === 'openai' ? 'https://ark.cn-beijing.volces.com/api/v3' : 'https://api.anthropic.com'),
        modelId: allSettings.model_id || '',
        contextWindow: allSettings.context_window || '128000',
        maxTokens: allSettings.max_tokens || '4096',
        apiFormat,
      }
      const isConfigured = await window.api.settings.isConfigured()
      set({ settings, isConfigured })
    },

    saveSettings: async (settings: Settings) => {
      await window.api.settings.set({
        api_key: settings.apiKey,
        base_url: settings.baseUrl,
        model_id: settings.modelId,
        context_window: settings.contextWindow,
        max_tokens: settings.maxTokens,
        api_format: settings.apiFormat,
      })
      const isConfigured = await window.api.settings.isConfigured()
      set({ settings, isConfigured, showSettings: false })
    },

    testConnection: async (settings: Settings) => {
      set({ testStatus: 'testing' })
      try {
        const result = await window.api.settings.test({
          apiKey: settings.apiKey,
          baseUrl: settings.baseUrl,
          modelId: settings.modelId,
          maxTokens: parseInt(settings.maxTokens, 10) || 4096,
          apiFormat: settings.apiFormat,
        })
        set({ testStatus: result.success ? 'success' : 'error', testMessage: result.message || '' })
      } catch {
        set({ testStatus: 'error' })
      }
    },

    setShowSettings: (show: boolean) => set({ showSettings: show, testStatus: 'idle' }),
    clearError: () => set({ error: null }),
    clearNotice: () => set({ notice: null }),

    toggleInspector: () => set((s) => ({ inspectorOpen: !s.inspectorOpen })),
    setInspectorOpen: (open: boolean) => set({ inspectorOpen: open }),
    setInspectorTab: (tab: 'context' | 'memory' | 'compression') => set({ inspectorTab: tab }),

    loadReceipt: async (messageId: string) => {
      set({ isLoadingReceipt: true })
      try {
        const receipt = await window.api.context.getReceipt(messageId)
        set({ selectedReceipt: receipt, isLoadingReceipt: false, inspectorOpen: true, inspectorTab: 'context' })
      } catch {
        set({ isLoadingReceipt: false })
      }
    },

    closeReceipt: () => set({ selectedReceipt: null }),

    // ---------- Memory ----------

    loadCandidates: async () => {
      const candidates = await window.api.memory.listCandidates()
      set({ candidates, candidateBadge: candidates.length })
    },

    loadActiveMemories: async () => {
      const activeMemories = await window.api.memory.listActive()
      set({ activeMemories })
    },

    acceptCandidate: async (id: string, edits?: { content?: string; type?: string; scope?: string }) => {
      await window.api.memory.accept(id, edits)
      await get().loadCandidates()
      await get().loadActiveMemories()
    },

    rejectCandidate: async (id: string) => {
      await window.api.memory.reject(id)
      await get().loadCandidates()
    },

    updateActiveMemory: async (id: string, data: { content?: string; type?: string; scope?: string }) => {
      await window.api.memory.update(id, data)
      await get().loadActiveMemories()
    },

    archiveActiveMemory: async (id: string) => {
      await window.api.memory.archive(id)
      await get().loadActiveMemories()
    },

    // ---------- Compression ----------

    loadCompressionRecords: async (sessionId: string) => {
      const records = await window.api.compression.listRecords(sessionId)
      set({ compressionRecords: records })
    },

    // ---------- Data Management ----------

    exportSession: async (sessionId: string) => {
      return window.api.data.exportSession(sessionId)
    },

    exportMemory: async () => {
      return window.api.data.exportMemory()
    },

    deleteAllData: async () => {
      const result = await window.api.data.deleteAll()
      if (result.success) {
        set({
          sessions: [],
          currentSessionId: null,
          messages: [],
          candidates: [],
          activeMemories: [],
          candidateBadge: 0,
          compressionRecords: [],
          receiptSummaries: {},
          selectedReceipt: null,
          isConfigured: false,
          showSettings: false,
        })
      }
      return result
    },
  }
})
