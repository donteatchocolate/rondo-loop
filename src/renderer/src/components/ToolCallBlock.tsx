import { useState } from 'react'
import type { ToolCallState } from '../store'
import { FileText, FilePlus, FileEdit, FolderOpen, Terminal, Loader2, Check, X } from 'lucide-react'

const TOOL_ICONS: Record<string, typeof FileText> = {
  write_file: FilePlus,
  read_file: FileText,
  str_replace: FileEdit,
  delete_file: FileText,
  list_directory: FolderOpen,
  bash: Terminal,
}

const TOOL_LABELS: Record<string, string> = {
  write_file: '创建文件',
  read_file: '读取文件',
  str_replace: '修改文件',
  delete_file: '删除文件',
  list_directory: '列出目录',
  bash: '执行命令',
}

export default function ToolCallBlock({ toolCall }: { toolCall: ToolCallState }) {
  const [expanded, setExpanded] = useState(toolCall.toolName === 'bash')
  const Icon = TOOL_ICONS[toolCall.toolName] || FileText
  const label = TOOL_LABELS[toolCall.toolName] || toolCall.toolName

  const hasOutput = toolCall.output && toolCall.output.length > 0
  const hasResult = toolCall.result && toolCall.result.length > 0
  const showExpand = (hasOutput || hasResult) && toolCall.status !== 'running'

  return (
    <div className="rounded-lg border border-border bg-bg-elevated px-3 py-2.5">
      <div className="flex items-center gap-3">
        {/* Status icon */}
        <div className="flex h-5 w-5 shrink-0 items-center justify-center">
          {toolCall.status === 'running' && <Loader2 size={13} className="animate-spin text-accent" />}
          {toolCall.status === 'done' && <Check size={13} className="text-success" />}
          {toolCall.status === 'error' && <X size={13} className="text-danger" />}
        </div>

        {/* Tool icon + label */}
        <Icon size={13} className="shrink-0 text-text-tertiary" />

        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="shrink-0 text-[12px] font-medium text-text-secondary">{label}</span>
          <code className="truncate font-mono text-[11px] text-text-tertiary">{toolCall.argsSummary}</code>
        </div>

        {/* Expand toggle */}
        {showExpand && (
          <button
            onClick={() => setExpanded(!expanded)}
            className="no-drag shrink-0 text-[11px] text-text-tertiary hover:text-text-secondary"
          >
            {expanded ? '−' : '+'}
          </button>
        )}
      </div>

      {/* Live output (bash) */}
      {hasOutput && expanded && (
        <pre className="mt-2 max-h-[200px] overflow-y-auto whitespace-pre-wrap rounded-md bg-bg-primary p-2 font-mono text-[11px] leading-relaxed text-text-secondary">
          {toolCall.output}
        </pre>
      )}

      {/* Final result */}
      {hasResult && expanded && !hasOutput && (
        <pre className="mt-2 max-h-[200px] overflow-y-auto whitespace-pre-wrap rounded-md bg-bg-primary p-2 font-mono text-[11px] leading-relaxed text-text-secondary">
          {toolCall.result}
        </pre>
      )}
    </div>
  )
}
