import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron'

export interface SessionInfo {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  workspacePath?: string | null
  agentMode?: 'code' | 'plan'
}

export type AgentMode = 'code' | 'plan'

export interface PlanStep {
  title: string
  detail: string
  kind: 'create' | 'edit' | 'delete' | 'command' | 'check'
}

export interface Plan {
  summary: string
  steps: PlanStep[]
  risks?: string
}

export interface WorkspaceInfo {
  path: string
  isExternal: boolean
  error?: string
}

export interface MessageInfo {
  id: string
  sessionId: string
  role: 'user' | 'assistant' | 'system'
  content: string
  createdAt: number
}

export interface ChatError {
  code: string
  message: string
}

export interface ContextPreparingInfo {
  sessionId: string
  itemCount: number
  totalTokens: number
  categories: unknown[]
}

export interface ChatDoneInfo {
  sessionId: string
  receiptId?: string
  messageId?: string
  totalTokens?: number
  itemCount?: number
}

export interface ContextReceiptInfo {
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
}

export interface MemoryItemInfo {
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

export interface CompressionRecordInfo {
  id: string
  sessionId: string
  summary: string
  compressedMessageIds: string[]
  originalTokens: number
  summaryTokens: number
  messageCount: number
  createdAt: number
}

export interface FileTreeNode {
  name: string
  path: string
  type: 'file' | 'directory'
  children?: FileTreeNode[]
  hasChildren?: boolean
}

export interface Api {
  session: {
    list: () => Promise<SessionInfo[]>
    create: () => Promise<SessionInfo>
    get: (id: string) => Promise<(SessionInfo & { messages: MessageInfo[] }) | null>
    delete: (id: string) => Promise<boolean>
    update: (id: string, data: { title?: string; agentMode?: AgentMode }) => Promise<SessionInfo | null>
  }
  chat: {
    send: (sessionId: string, message: string) => Promise<void>
    stop: (sessionId: string) => Promise<boolean>
    retry: (sessionId: string) => Promise<void>
    onChunk: (callback: (data: { sessionId: string; chunk: string }) => void) => () => void
    onDone: (callback: (data: ChatDoneInfo) => void) => () => void
    onError: (callback: (data: { sessionId: string; error: ChatError }) => void) => () => void
    onPreparing: (callback: (data: ContextPreparingInfo) => void) => () => void
  }
  agent: {
    run: (sessionId: string, message: string, mode?: AgentMode) => Promise<void>
    executePlan: (sessionId: string, plan: Plan) => Promise<void>
    onToolStart: (callback: (data: { sessionId: string; toolCallId: string; toolName: string; argsSummary: string }) => void) => () => void
    onToolOutput: (callback: (data: { sessionId: string; toolCallId: string; output: string }) => void) => () => void
    onToolDone: (callback: (data: { sessionId: string; toolCallId: string; toolName: string; result: string; isError: boolean }) => void) => () => void
    onPlanReady: (callback: (data: { sessionId: string; plan: Plan; messageId: string }) => void) => () => void
    onStepProgress: (callback: (data: { sessionId: string; stepIndex: number; status: 'running' | 'done' | 'failed' }) => void) => () => void
  }
  settings: {
    get: () => Promise<Record<string, string>>
    set: (keyValues: Record<string, string>) => Promise<boolean>
    test: (config: {
      apiKey: string
      baseUrl: string
      modelId: string
      maxTokens: number
    }) => Promise<{ success: boolean; message: string }>
    isConfigured: () => Promise<boolean>
  }
  context: {
    getReceipt: (messageId: string) => Promise<ContextReceiptInfo | null>
    getReceiptSummaries: (sessionId: string) => Promise<{ messageId: string; totalTokens: number; itemCount: number }[]>
  }
  memory: {
    listCandidates: () => Promise<MemoryItemInfo[]>
    listActive: () => Promise<MemoryItemInfo[]>
    accept: (id: string, edits?: { content?: string; type?: string; scope?: string }) => Promise<MemoryItemInfo | undefined>
    reject: (id: string) => Promise<boolean>
    update: (id: string, data: { content?: string; type?: string; scope?: string }) => Promise<MemoryItemInfo | undefined>
    archive: (id: string) => Promise<boolean>
    get: (id: string) => Promise<MemoryItemInfo | undefined>
    countCandidates: () => Promise<number>
    onCandidatesReady: (callback: (data: { count: number }) => void) => () => void
  }
  compression: {
    listRecords: (sessionId: string) => Promise<CompressionRecordInfo[]>
  }
  data: {
    exportSession: (sessionId: string) => Promise<{ success: boolean; message: string }>
    exportMemory: () => Promise<{ success: boolean; message: string }>
    deleteAll: () => Promise<{ success: boolean; message: string }>
    getDbPath: () => Promise<string>
  }
  workspace: {
    listFiles: (sessionId: string) => Promise<FileTreeNode>
    listDir: (sessionId: string, dirPath: string) => Promise<FileTreeNode[]>
    readFile: (sessionId: string, filePath: string) => Promise<{ success: boolean; content: string; error?: string }>
    openFolder: (sessionId: string) => Promise<{ canceled: boolean; path?: string; isExternal?: boolean; hasGit?: boolean }>
    useManaged: (sessionId: string) => Promise<{ path: string; isExternal: boolean }>
    current: (sessionId: string) => Promise<WorkspaceInfo>
  }
}

const api: Api = {
  session: {
    list: () => ipcRenderer.invoke('session:list'),
    create: () => ipcRenderer.invoke('session:create'),
    get: (id) => ipcRenderer.invoke('session:get', id),
    delete: (id) => ipcRenderer.invoke('session:delete', id),
    update: (id, data) => ipcRenderer.invoke('session:update', id, data),
  },
  chat: {
    send: (sessionId, message) => ipcRenderer.invoke('chat:send', sessionId, message),
    stop: (sessionId) => ipcRenderer.invoke('chat:stop', sessionId),
    retry: (sessionId) => ipcRenderer.invoke('chat:retry', sessionId),
    onChunk: (callback) => {
      const handler = (_event: IpcRendererEvent, data: { sessionId: string; chunk: string }) => callback(data)
      ipcRenderer.on('chat:chunk', handler)
      return () => ipcRenderer.removeListener('chat:chunk', handler)
    },
    onDone: (callback) => {
      const handler = (_event: IpcRendererEvent, data: ChatDoneInfo) => callback(data)
      ipcRenderer.on('chat:done', handler)
      return () => ipcRenderer.removeListener('chat:done', handler)
    },
    onError: (callback) => {
      const handler = (_event: IpcRendererEvent, data: { sessionId: string; error: ChatError }) => callback(data)
      ipcRenderer.on('chat:error', handler)
      return () => ipcRenderer.removeListener('chat:error', handler)
    },
    onPreparing: (callback) => {
      const handler = (_event: IpcRendererEvent, data: ContextPreparingInfo) => callback(data)
      ipcRenderer.on('chat:preparing', handler)
      return () => ipcRenderer.removeListener('chat:preparing', handler)
    },
  },
  agent: {
    run: (sessionId, message, mode) => ipcRenderer.invoke('agent:run', sessionId, message, mode),
    executePlan: (sessionId, plan) => ipcRenderer.invoke('agent:executePlan', sessionId, plan),
    onToolStart: (callback) => {
      const handler = (_event: IpcRendererEvent, data: { sessionId: string; toolCallId: string; toolName: string; argsSummary: string }) => callback(data)
      ipcRenderer.on('tool:start', handler)
      return () => ipcRenderer.removeListener('tool:start', handler)
    },
    onToolOutput: (callback) => {
      const handler = (_event: IpcRendererEvent, data: { sessionId: string; toolCallId: string; output: string }) => callback(data)
      ipcRenderer.on('tool:output', handler)
      return () => ipcRenderer.removeListener('tool:output', handler)
    },
    onToolDone: (callback) => {
      const handler = (_event: IpcRendererEvent, data: { sessionId: string; toolCallId: string; toolName: string; result: string; isError: boolean }) => callback(data)
      ipcRenderer.on('tool:done', handler)
      return () => ipcRenderer.removeListener('tool:done', handler)
    },
    onPlanReady: (callback) => {
      const handler = (_event: IpcRendererEvent, data: { sessionId: string; plan: Plan; messageId: string }) => callback(data)
      ipcRenderer.on('plan:ready', handler)
      return () => ipcRenderer.removeListener('plan:ready', handler)
    },
    onStepProgress: (callback) => {
      const handler = (_event: IpcRendererEvent, data: { sessionId: string; stepIndex: number; status: 'running' | 'done' | 'failed' }) => callback(data)
      ipcRenderer.on('plan:progress', handler)
      return () => ipcRenderer.removeListener('plan:progress', handler)
    },
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (keyValues) => ipcRenderer.invoke('settings:set', keyValues),
    test: (config) => ipcRenderer.invoke('settings:test', config),
    isConfigured: () => ipcRenderer.invoke('settings:isConfigured'),
  },
  context: {
    getReceipt: (messageId) => ipcRenderer.invoke('context:getReceipt', messageId),
    getReceiptSummaries: (sessionId) => ipcRenderer.invoke('context:getReceiptSummaries', sessionId),
  },
  memory: {
    listCandidates: () => ipcRenderer.invoke('memory:listCandidates'),
    listActive: () => ipcRenderer.invoke('memory:listActive'),
    accept: (id, edits) => ipcRenderer.invoke('memory:accept', id, edits),
    reject: (id) => ipcRenderer.invoke('memory:reject', id),
    update: (id, data) => ipcRenderer.invoke('memory:update', id, data),
    archive: (id) => ipcRenderer.invoke('memory:archive', id),
    get: (id) => ipcRenderer.invoke('memory:get', id),
    countCandidates: () => ipcRenderer.invoke('memory:countCandidates'),
    onCandidatesReady: (callback) => {
      const handler = (_event: IpcRendererEvent, data: { count: number }) => callback(data)
      ipcRenderer.on('memory:candidatesReady', handler)
      return () => ipcRenderer.removeListener('memory:candidatesReady', handler)
    },
  },
  compression: {
    listRecords: (sessionId) => ipcRenderer.invoke('compression:listRecords', sessionId),
  },
  data: {
    exportSession: (sessionId) => ipcRenderer.invoke('data:exportSession', sessionId),
    exportMemory: () => ipcRenderer.invoke('data:exportMemory'),
    deleteAll: () => ipcRenderer.invoke('data:deleteAll'),
    getDbPath: () => ipcRenderer.invoke('data:getDbPath'),
  },
  workspace: {
    listFiles: (sessionId) => ipcRenderer.invoke('workspace:listFiles', sessionId),
    listDir: (sessionId, dirPath) => ipcRenderer.invoke('workspace:listDir', sessionId, dirPath),
    readFile: (sessionId, filePath) => ipcRenderer.invoke('workspace:readFile', sessionId, filePath),
    openFolder: (sessionId) => ipcRenderer.invoke('workspace:openFolder', sessionId),
    useManaged: (sessionId) => ipcRenderer.invoke('workspace:useManaged', sessionId),
    current: (sessionId) => ipcRenderer.invoke('workspace:current', sessionId),
  },
}

contextBridge.exposeInMainWorld('api', api)
