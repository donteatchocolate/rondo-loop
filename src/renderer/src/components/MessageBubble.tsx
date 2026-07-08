import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { MessageInfo, Plan } from '../types'
import { useStore } from '../store'
import { FileText, ListChecks } from 'lucide-react'

interface Props {
  message: MessageInfo
  isStreaming?: boolean
}

// Matches the main-process marker used to persist an approved plan as a message.
const PLAN_MESSAGE_PREFIX = '\u0000RONDO_PLAN\u0000'

export default function MessageBubble({ message, isStreaming }: Props) {
  const receiptSummaries = useStore((s) => s.receiptSummaries)
  const loadReceipt = useStore((s) => s.loadReceipt)
  const selectedReceipt = useStore((s) => s.selectedReceipt)

  // Persisted plan message → render as a compact read-only plan summary
  if (message.content.startsWith(PLAN_MESSAGE_PREFIX)) {
    let plan: Plan | null = null
    try {
      plan = JSON.parse(message.content.slice(PLAN_MESSAGE_PREFIX.length)) as Plan
    } catch {
      plan = null
    }
    if (plan) return <PersistedPlan plan={plan} />
  }

  const isUser = message.role === 'user'
  const summary = !isUser && !isStreaming ? receiptSummaries[message.id] : undefined

  return (
    <div className={`group flex gap-3 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}>
      {/* Avatar */}
      <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold ${
        isUser ? 'bg-accent text-white' : 'bg-bg-tertiary text-text-secondary border border-border'
      }`}>
        {isUser ? '你' : 'RL'}
      </div>

      {/* Content */}
      <div className={`flex min-w-0 flex-1 flex-col ${isUser ? 'items-end' : 'items-start'}`}>
        <div className={`mb-1 text-[11px] font-medium ${isUser ? 'text-accent' : 'text-text-tertiary'}`}>
          {isUser ? 'You' : 'Rondo Loop'}
        </div>

        {/* Message body — full width, no bubble */}
        <div className={`w-full rounded-lg px-4 py-3 text-[14px] leading-relaxed markdown-body ${
          isUser
            ? 'bg-bg-tertiary text-text-primary'
            : 'bg-transparent text-text-primary'
        }`}>
          {isStreaming && !message.content ? (
            <div className="flex items-center gap-1 py-1">
              <span className="dot-1 h-1.5 w-1.5 rounded-full bg-text-tertiary" />
              <span className="dot-2 h-1.5 w-1.5 rounded-full bg-text-tertiary" />
              <span className="dot-3 h-1.5 w-1.5 rounded-full bg-text-tertiary" />
            </div>
          ) : (
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
          )}
          {isStreaming && message.content && (
            <span className="ml-0.5 inline-block h-4 w-[3px] animate-pulse bg-accent align-middle" />
          )}
        </div>

        {/* Context receipt entry */}
        {summary && (
          <button
            onClick={() => loadReceipt(message.id)}
            className={`mt-2 inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] transition-all ${
              selectedReceipt?.messageId === message.id
                ? 'border-accent bg-accent/10 text-accent'
                : 'border-border bg-transparent text-text-tertiary hover:border-text-tertiary hover:text-text-secondary'
            }`}
          >
            <FileText size={11} />
            <span>Context · {summary.itemCount} items · {formatTokens(summary.totalTokens)} tokens</span>
          </button>
        )}
      </div>
    </div>
  )
}

function formatTokens(n: number): string {
  if (n >= 1000) return (n / 1000).toFixed(1) + 'K'
  return String(n)
}

function PersistedPlan({ plan }: { plan: Plan }) {
  return (
    <div className="flex gap-3">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border bg-bg-tertiary text-[11px] font-bold text-text-secondary">
        RL
      </div>
      <div className="min-w-0 flex-1 rounded-lg border border-border bg-bg-secondary/50 px-4 py-3">
        <div className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-text-secondary">
          <ListChecks size={13} /> 计划
        </div>
        <p className="mb-2 text-[13px] leading-relaxed text-text-secondary">{plan.summary}</p>
        <ol className="space-y-1 text-[12px] text-text-tertiary">
          {plan.steps.map((s, i) => (
            <li key={i}>
              {i + 1}. {s.title}
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}
