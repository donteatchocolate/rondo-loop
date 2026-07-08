export interface SessionInfo {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  workspacePath?: string | null
  agentMode?: AgentMode
}

// ---------- Agent Mode / Plan Types (v0.3) ----------

export type AgentMode = 'code' | 'plan'

export type PlanStepKind = 'create' | 'edit' | 'delete' | 'command' | 'check'
export type PlanStepStatus = 'pending' | 'running' | 'done' | 'failed'

export interface PlanStep {
  title: string
  detail: string
  kind: PlanStepKind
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

export type ApiFormat = 'anthropic' | 'openai'

export interface Settings {
  apiKey: string
  baseUrl: string
  modelId: string
  contextWindow: string
  maxTokens: string
  apiFormat: ApiFormat
}

export interface ChatError {
  code: string
  message: string
}

// ---------- Context Types ----------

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

export interface ContextPreparingInfo {
  sessionId: string
  itemCount: number
  totalTokens: number
  categories: ContextCategorySummary[]
}

export interface ChatDoneInfo {
  sessionId: string
  receiptId?: string
  messageId?: string
  totalTokens?: number
  itemCount?: number
}

// ---------- Memory Types ----------

export type MemoryType = 'preference' | 'decision' | 'fact' | 'constraint'
export type MemoryScope = 'global' | 'session'
export type MemoryState = 'candidate' | 'active' | 'rejected' | 'archived'

export interface MemoryItem {
  id: string
  type: MemoryType
  scope: MemoryScope
  state: MemoryState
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

// ---------- Compression Types ----------

export interface CompressionRecord {
  id: string
  sessionId: string
  summary: string
  compressedMessageIds: string[]
  originalTokens: number
  summaryTokens: number
  messageCount: number
  createdAt: number
}

// ---------- Workspace Types ----------

export interface FileTreeNode {
  name: string
  path: string
  type: 'file' | 'directory'
  children?: FileTreeNode[]
  hasChildren?: boolean
}
