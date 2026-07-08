import { useState, useMemo } from 'react'
import { useStore } from '../store'
import type { ContextItem, ContextCategorySummary, ContextBudget, ContextItemType, MemoryItem, CompressionRecord } from '../types'
import { X, FileText, Circle, Loader2, ChevronRight, ChevronDown, Check, Archive, Edit3, Brain, Zap } from 'lucide-react'
import FileTree from './FileTree'

const STATUS_COLORS: Record<string, string> = {
  included: 'text-success bg-success/10',
  excluded: 'text-text-tertiary bg-bg-tertiary',
  compacted: 'text-warning bg-warning/10',
}
const PRIORITY_COLORS: Record<string, string> = {
  P0: 'text-danger', P1: 'text-warning', P2: 'text-accent', P3: 'text-text-tertiary',
}
const BUDGET_COLORS: Record<string, string> = {
  normal: 'bg-success', approaching: 'bg-warning', compression_required: 'bg-danger',
}
const BUDGET_LABELS: Record<string, string> = {
  normal: 'Normal', approaching: 'Approaching Limit', compression_required: 'Compression Required',
}
const ALL_CATEGORY_TYPES: ContextItemType[] = [
  'system', 'current_message', 'conversation_history', 'memory', 'recovery_summary',
]
const CATEGORY_LABELS: Record<ContextItemType, string> = {
  system: 'System', current_message: 'Current Message', conversation_history: 'Conversation History', memory: 'Memory', recovery_summary: 'Recovery Summary',
}
const MEMORY_TYPE_LABELS: Record<string, string> = { preference: '偏好', decision: '决定', fact: '事实', constraint: '约束' }
const MEMORY_SCOPE_LABELS: Record<string, string> = { global: '全局', session: '会话' }
const MEMORY_TYPE_COLORS: Record<string, string> = {
  preference: 'bg-accent/10 text-accent', decision: 'bg-purple-500/10 text-purple-400',
  fact: 'bg-success/10 text-success', constraint: 'bg-warning/10 text-warning',
}

export default function Inspector() {
  const inspectorOpen = useStore((s) => s.inspectorOpen)
  const setInspectorOpen = useStore((s) => s.setInspectorOpen)
  const inspectorTab = useStore((s) => s.inspectorTab)
  const setInspectorTab = useStore((s) => s.setInspectorTab)
  const selectedReceipt = useStore((s) => s.selectedReceipt)
  const isLoadingReceipt = useStore((s) => s.isLoadingReceipt)
  const closeReceipt = useStore((s) => s.closeReceipt)

  if (!inspectorOpen) return null

  return (
    <aside className="flex h-full flex-col border-l border-border-subtle bg-bg-secondary">
      {/* Header */}
      <div className="drag-region flex h-[38px] shrink-0 items-center justify-between px-4">
        <div className="flex items-center gap-2">
          <FileText size={14} className="text-text-tertiary" />
          <span className="text-[13px] font-semibold text-text-primary">Inspector</span>
        </div>
        <button onClick={() => { closeReceipt(); setInspectorOpen(false) }}
          className="no-drag rounded-md p-1 text-text-tertiary hover:bg-bg-tertiary hover:text-text-primary">
          <X size={16} />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border-subtle px-3">
        {(['context', 'memory', 'files', 'compression'] as const).map((tab) => (
          <button key={tab} onClick={() => setInspectorTab(tab)}
            className={`no-drag border-b-2 px-3 py-2 text-[12px] font-medium transition-colors ${
              inspectorTab === tab ? 'border-accent text-text-primary' : 'border-transparent text-text-tertiary hover:text-text-secondary'
            }`}>
            {tab === 'context' ? 'Context' : tab === 'memory' ? 'Memory' : tab === 'files' ? '文件' : 'Compression'}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        {inspectorTab === 'context' && (
          isLoadingReceipt ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 size={20} className="animate-spin text-text-tertiary" />
            </div>
          ) : selectedReceipt ? <ReceiptView receipt={selectedReceipt} /> : <EmptyState />
        )}
        {inspectorTab === 'memory' && <MemoryView />}
        {inspectorTab === 'files' && <FileTree />}
        {inspectorTab === 'compression' && <CompressionView />}
      </div>
    </aside>
  )
}

// ---------- Context Tab ----------

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-6 text-center">
      <FileText size={28} className="mb-3 text-border" />
      <p className="text-[12px] text-text-tertiary">点击模型回答下方的 Context 标签查看上下文回执</p>
    </div>
  )
}

function ReceiptView({ receipt }: { receipt: NonNullable<ReturnType<typeof useStore.getState>['selectedReceipt']> }) {
  const categoryMap = useMemo(() => {
    const map = new Map<ContextItemType, ContextCategorySummary>()
    for (const cat of receipt.categories as ContextCategorySummary[]) map.set(cat.type, cat)
    for (const type of ALL_CATEGORY_TYPES) {
      if (!map.has(type)) map.set(type, { type, label: CATEGORY_LABELS[type], count: 0, tokens: 0, percentage: 0 })
    }
    return ALL_CATEGORY_TYPES.map((type) => map.get(type)!)
  }, [receipt.categories])

  const itemsByType = useMemo(() => {
    const map = new Map<ContextItemType, ContextItem[]>()
    for (const item of receipt.items as ContextItem[]) {
      const arr = map.get(item.type) || []; arr.push(item); map.set(item.type, arr)
    }
    return map
  }, [receipt.items])

  const [expandedTypes, setExpandedTypes] = useState<Set<ContextItemType>>(new Set())
  const toggleType = (type: ContextItemType) => {
    setExpandedTypes((prev) => { const next = new Set(prev); next.has(type) ? next.delete(type) : next.add(type); return next })
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-col gap-1">
        <div className="text-[12px] font-semibold text-text-primary">{receipt.model}</div>
        <div className="text-[11px] text-text-tertiary">{new Date(receipt.timestamp).toLocaleString('zh-CN')}</div>
      </div>

      <BudgetView budget={receipt.budget as ContextBudget} />

      <div className="flex flex-col gap-1.5">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-text-tertiary">上下文分类</div>
        {categoryMap.map((cat) => {
          const items = itemsByType.get(cat.type) || []
          const isExpanded = expandedTypes.has(cat.type)
          const hasItems = items.length > 0
          const isUnused = cat.count === 0
          return (
            <div key={cat.type} className="rounded-lg border border-border bg-bg-elevated">
              <button onClick={() => hasItems && toggleType(cat.type)}
                className={`no-drag flex w-full items-center justify-between px-3 py-2 text-left ${hasItems ? 'cursor-pointer hover:bg-bg-tertiary' : 'cursor-default'}`}>
                <div className="flex items-center gap-2">
                  {hasItems ? (isExpanded ? <ChevronDown size={12} className="text-text-tertiary" /> : <ChevronRight size={12} className="text-text-tertiary" />) : <span className="w-3" />}
                  <Circle size={6} className={`fill-current ${isUnused ? 'text-border' : 'text-text-secondary'}`} />
                  <span className={`text-[12px] ${isUnused ? 'text-text-tertiary' : 'text-text-primary'}`}>{cat.label}</span>
                  {hasItems && <span className="text-[10px] text-text-tertiary">({cat.count})</span>}
                </div>
                <div className="flex items-center gap-2">
                  {isUnused ? <span className="text-[10px] italic text-border">未使用</span> : (
                    <>
                      <span className="text-[11px] text-text-tertiary">{formatTokens(cat.tokens)}</span>
                      <span className="text-[10px] font-medium text-text-secondary">{cat.percentage}%</span>
                    </>
                  )}
                </div>
              </button>
              {isExpanded && hasItems && (
                <div className="flex flex-col gap-1.5 border-t border-border-subtle p-2">
                  {items.map((item) => <ItemRow key={item.id} item={item} />)}
                </div>
              )}
            </div>
          )
        })}
      </div>
      <div className="text-[11px] text-text-tertiary">共 {(receipt.items as ContextItem[]).length} 个上下文项</div>
    </div>
  )
}

function BudgetView({ budget }: { budget: ContextBudget }) {
  const usedPercent = Math.min(100, (budget.usedTokens / budget.modelWindow) * 100)
  const thresholdPercent = (budget.compressionThreshold / budget.modelWindow) * 100
  return (
    <div className="rounded-lg border border-border bg-bg-elevated p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-text-tertiary">上下文预算</span>
        <span className={`text-[11px] font-medium ${budget.status === 'normal' ? 'text-success' : budget.status === 'approaching' ? 'text-warning' : 'text-danger'}`}>
          {BUDGET_LABELS[budget.status]}
        </span>
      </div>
      <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-bg-tertiary">
        <div className={`h-full rounded-full ${BUDGET_COLORS[budget.status]}`} style={{ width: `${usedPercent}%` }} />
        <div className="absolute top-0 h-full w-0.5 bg-text-tertiary" style={{ left: `${thresholdPercent}%` }} />
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-text-secondary">
        <span>{formatTokens(budget.usedTokens)} used</span>
        <span>{formatTokens(budget.remainingTokens)} remaining</span>
      </div>
      <div className="mt-1 text-[10px] text-text-tertiary">Window: {formatTokens(budget.modelWindow)} · Compression at {formatTokens(budget.compressionThreshold)}</div>
    </div>
  )
}

function ItemRow({ item }: { item: ContextItem }) {
  return (
    <div className="rounded-lg border border-border-subtle bg-bg-primary p-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className={`text-[10px] font-bold ${PRIORITY_COLORS[item.priority]}`}>{item.priority}</span>
            <span className="truncate text-[11px] font-medium text-text-primary">{item.source}</span>
          </div>
          <p className="mt-1 line-clamp-2 text-[11px] text-text-secondary">{item.summary}</p>
          <p className="mt-1 text-[10px] text-text-tertiary">{item.reason}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className={`rounded px-1.5 py-0.5 text-[9px] font-medium ${STATUS_COLORS[item.status]}`}>{item.status}</span>
          <span className="text-[10px] text-text-tertiary">{item.tokenEstimate} tok</span>
        </div>
      </div>
    </div>
  )
}

// ---------- Memory Tab ----------

function MemoryView() {
  const [subTab, setSubTab] = useState<'candidates' | 'active'>('candidates')
  const candidates = useStore((s) => s.candidates)
  const activeMemories = useStore((s) => s.activeMemories)
  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex gap-2">
        <button onClick={() => setSubTab('candidates')}
          className={`no-drag rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${subTab === 'candidates' ? 'bg-accent text-white' : 'border border-border bg-bg-elevated text-text-tertiary hover:text-text-secondary'}`}>
          待确认 ({candidates.length})
        </button>
        <button onClick={() => setSubTab('active')}
          className={`no-drag rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${subTab === 'active' ? 'bg-accent text-white' : 'border border-border bg-bg-elevated text-text-tertiary hover:text-text-secondary'}`}>
          已激活 ({activeMemories.length})
        </button>
      </div>
      {subTab === 'candidates' ? (
        candidates.length === 0 ? <MemoryEmpty text="暂无待确认记忆" /> : (
          <div className="flex flex-col gap-2">{candidates.map((item) => <CandidateCard key={item.id} item={item} />)}</div>
        )
      ) : (
        activeMemories.length === 0 ? <MemoryEmpty text="暂无已激活记忆" /> : (
          <div className="flex flex-col gap-2">{activeMemories.map((item) => <ActiveMemoryCard key={item.id} item={item} />)}</div>
        )
      )}
    </div>
  )
}

function MemoryEmpty({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      <Brain size={24} className="mb-2 text-border" />
      <p className="text-[12px] text-text-tertiary">{text}</p>
    </div>
  )
}

function CandidateCard({ item }: { item: MemoryItem }) {
  const acceptCandidate = useStore((s) => s.acceptCandidate)
  const rejectCandidate = useStore((s) => s.rejectCandidate)
  return (
    <div className="rounded-lg border border-border bg-bg-elevated p-3">
      <div className="mb-2 flex items-center gap-1.5">
        <span className={`rounded px-1.5 py-0.5 text-[9px] font-medium ${MEMORY_TYPE_COLORS[item.type] || 'bg-bg-tertiary text-text-tertiary'}`}>{MEMORY_TYPE_LABELS[item.type] || item.type}</span>
        <span className="rounded bg-bg-tertiary px-1.5 py-0.5 text-[9px] font-medium text-text-tertiary">{MEMORY_SCOPE_LABELS[item.scope] || item.scope}</span>
      </div>
      <p className="mb-1 text-[12px] text-text-primary">{item.content}</p>
      <p className="mb-2 text-[10px] text-text-tertiary">{item.reason}</p>
      {item.sourceContent && (
        <div className="mb-2 rounded-md border border-border-subtle bg-bg-primary p-2">
          <p className="mb-0.5 text-[9px] uppercase text-text-tertiary">来源</p>
          <p className="line-clamp-2 text-[10px] text-text-tertiary">{item.sourceContent}</p>
        </div>
      )}
      <div className="flex gap-2">
        <button onClick={() => acceptCandidate(item.id)}
          className="no-drag flex items-center gap-1 rounded-md bg-success px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:opacity-90">
          <Check size={12} />确认
        </button>
        <button onClick={() => rejectCandidate(item.id)}
          className="no-drag flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-[11px] font-medium text-text-tertiary transition-colors hover:border-danger/30 hover:bg-danger/10 hover:text-danger">
          <X size={12} />拒绝
        </button>
      </div>
    </div>
  )
}

function ActiveMemoryCard({ item }: { item: MemoryItem }) {
  const archiveActiveMemory = useStore((s) => s.archiveActiveMemory)
  const updateActiveMemory = useStore((s) => s.updateActiveMemory)
  const [editing, setEditing] = useState(false)
  const [editContent, setEditContent] = useState(item.content)
  const handleSave = () => {
    if (editContent.trim() !== item.content) updateActiveMemory(item.id, { content: editContent.trim() })
    setEditing(false)
  }
  return (
    <div className="rounded-lg border border-border bg-bg-elevated p-3">
      <div className="mb-2 flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <span className={`rounded px-1.5 py-0.5 text-[9px] font-medium ${MEMORY_TYPE_COLORS[item.type] || 'bg-bg-tertiary text-text-tertiary'}`}>{MEMORY_TYPE_LABELS[item.type] || item.type}</span>
          <span className="rounded bg-bg-tertiary px-1.5 py-0.5 text-[9px] font-medium text-text-tertiary">{MEMORY_SCOPE_LABELS[item.scope] || item.scope}</span>
        </div>
        {item.recallCount > 0 && <span className="text-[9px] text-text-tertiary">召回 {item.recallCount} 次</span>}
      </div>
      {editing ? (
        <div className="flex flex-col gap-1.5">
          <textarea value={editContent} onChange={(e) => setEditContent(e.target.value)}
            className="w-full rounded-md border border-border bg-bg-primary p-2 text-[12px] text-text-primary outline-none focus:border-accent" rows={2} />
          <div className="flex gap-2">
            <button onClick={handleSave} className="no-drag rounded-md bg-accent px-2.5 py-1 text-[11px] font-medium text-white hover:bg-accent-hover">保存</button>
            <button onClick={() => { setEditing(false); setEditContent(item.content) }} className="no-drag rounded-md border border-border px-2.5 py-1 text-[11px] font-medium text-text-tertiary hover:text-text-secondary">取消</button>
          </div>
        </div>
      ) : (
        <>
          <p className="mb-1 text-[12px] text-text-primary">{item.content}</p>
          {item.lastRecalledAt && <p className="mb-2 text-[10px] text-text-tertiary">上次召回: {new Date(item.lastRecalledAt).toLocaleString('zh-CN')}</p>}
          <div className="flex gap-2">
            <button onClick={() => setEditing(true)} className="no-drag flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[10px] text-text-tertiary transition-colors hover:text-text-secondary">
              <Edit3 size={11} />编辑
            </button>
            <button onClick={() => archiveActiveMemory(item.id)} className="no-drag flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[10px] text-text-tertiary transition-colors hover:border-warning/30 hover:bg-warning/10 hover:text-warning">
              <Archive size={11} />归档
            </button>
          </div>
        </>
      )}
    </div>
  )
}

// ---------- Compression Tab ----------

function CompressionView() {
  const compressionRecords = useStore((s) => s.compressionRecords)
  if (compressionRecords.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 px-6 text-center">
        <Zap size={28} className="mb-3 text-border" />
        <p className="text-[12px] text-text-tertiary">暂无压缩记录</p>
        <p className="mt-1 text-[11px] text-border">上下文达到 75% 阈值时自动触发压缩</p>
      </div>
    )
  }
  const totalSaved = compressionRecords.reduce((sum, r) => sum + (r.originalTokens - r.summaryTokens), 0)
  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="rounded-lg border border-border bg-bg-elevated p-3">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-text-tertiary">压缩统计</div>
        <div className="mt-2 flex items-center justify-between">
          <span className="text-[12px] text-text-primary">{compressionRecords.length} 次压缩</span>
          <span className="text-[12px] font-medium text-success">节省 {formatTokens(totalSaved)} tokens</span>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-text-tertiary">压缩记录</div>
        {compressionRecords.map((record) => <CompressionRecordCard key={record.id} record={record} />)}
      </div>
    </div>
  )
}

function CompressionRecordCard({ record }: { record: CompressionRecord }) {
  const [expanded, setExpanded] = useState(false)
  const tokenReduction = record.originalTokens - record.summaryTokens
  const reductionPercent = record.originalTokens > 0 ? Math.round((tokenReduction / record.originalTokens) * 100) : 0
  return (
    <div className="rounded-lg border border-border bg-bg-elevated p-3">
      <button onClick={() => setExpanded(!expanded)} className="no-drag flex w-full items-center justify-between text-left">
        <div className="flex items-center gap-2">
          {expanded ? <ChevronDown size={12} className="text-text-tertiary" /> : <ChevronRight size={12} className="text-text-tertiary" />}
          <span className="text-[12px] font-medium text-text-primary">压缩 {record.messageCount} 条消息</span>
        </div>
        <span className="text-[10px] text-success">-{reductionPercent}%</span>
      </button>
      <div className="mt-2 flex items-center gap-3 text-[10px] text-text-tertiary">
        <span>原始: {formatTokens(record.originalTokens)}</span>
        <span>→</span>
        <span>摘要: {formatTokens(record.summaryTokens)}</span>
        <span className="text-border">{new Date(record.createdAt).toLocaleString('zh-CN')}</span>
      </div>
      {expanded && (
        <div className="mt-2 rounded-md border border-border-subtle bg-bg-primary p-2">
          <p className="mb-1 text-[9px] uppercase text-text-tertiary">恢复摘要</p>
          <p className="text-[11px] leading-relaxed text-text-secondary">{record.summary}</p>
        </div>
      )}
    </div>
  )
}

function formatTokens(n: number): string {
  if (n >= 1000) return (n / 1000).toFixed(1) + 'K'
  return String(n)
}
