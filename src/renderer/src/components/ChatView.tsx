import { useEffect, useRef } from 'react'
import { useStore } from '../store'
import MessageBubble from './MessageBubble'
import ChatInput from './ChatInput'
import ToolCallBlock from './ToolCallBlock'
import PlanCard from './PlanCard'
import { Settings, AlertCircle, X, RotateCw, PanelRight, Code, TerminalSquare } from 'lucide-react'

export default function ChatView() {
  const messages = useStore((s) => s.messages)
  const isStreaming = useStore((s) => s.isStreaming)
  const isPreparingContext = useStore((s) => s.isPreparingContext)
  const streamingContent = useStore((s) => s.streamingContent)
  const currentSessionId = useStore((s) => s.currentSessionId)
  const isConfigured = useStore((s) => s.isConfigured)
  const setShowSettings = useStore((s) => s.setShowSettings)
  const error = useStore((s) => s.error)
  const notice = useStore((s) => s.notice)
  const clearNotice = useStore((s) => s.clearNotice)
  const selectedFilePath = useStore((s) => s.selectedFilePath)
  const selectedFileContent = useStore((s) => s.selectedFileContent)
  const closeFile = useStore((s) => s.closeFile)
  const toggleTerminal = useStore((s) => s.toggleTerminal)
  const terminalOpen = useStore((s) => s.terminalOpen)
  const clearError = useStore((s) => s.clearError)
  const retry = useStore((s) => s.retry)
  const toggleInspector = useStore((s) => s.toggleInspector)
  const inspectorOpen = useStore((s) => s.inspectorOpen)
  const toolCalls = useStore((s) => s.toolCalls)

  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages, streamingContent, isPreparingContext])

  if (!currentSessionId) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center bg-bg-primary">
        <div className="mb-1 text-[32px] font-bold tracking-tight text-text-primary">Rondo Loop</div>
        <p className="mb-8 text-[14px] text-text-tertiary">可见上下文的桌面编程 Agent</p>
        <button
          onClick={() => useStore.getState().createSession()}
          className="rounded-lg bg-accent px-6 py-2.5 text-[13px] font-medium text-white transition-colors hover:bg-accent-hover"
        >
          开始新对话
        </button>
      </div>
    )
  }

  return (
    <div className="flex flex-1 flex-col bg-bg-primary">
      {/* Top bar */}
      <div className="drag-region flex h-[38px] shrink-0 items-center justify-between px-4">
        <div className="flex items-center gap-2">
          {!isConfigured && (
            <button
              onClick={() => setShowSettings(true)}
              className="no-drag flex items-center gap-1.5 rounded-md bg-warning/10 px-2.5 py-1 text-[12px] font-medium text-warning transition-colors hover:bg-warning/20"
            >
              <Settings size={12} />
              配置模型
            </button>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={toggleTerminal}
            className={`no-drag flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] transition-colors ${
              terminalOpen
                ? 'bg-bg-tertiary text-text-primary'
                : 'text-text-tertiary hover:bg-bg-tertiary hover:text-text-secondary'
            }`}
            title="终端"
          >
            <TerminalSquare size={14} />
          </button>
          <button
            onClick={toggleInspector}
            className={`no-drag flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] transition-colors ${
              inspectorOpen
                ? 'bg-bg-tertiary text-text-primary'
                : 'text-text-tertiary hover:bg-bg-tertiary hover:text-text-secondary'
            }`}
          >
            <PanelRight size={14} />
          </button>
        </div>
      </div>

      {/* Error banner */}
      {error && (
        <div className="flex animate-fade-in items-center gap-2 border-b border-danger/20 bg-danger/5 px-4 py-2.5">
          <AlertCircle size={14} className="shrink-0 text-danger" />
          <span className="flex-1 text-[13px] text-danger">{error}</span>
          <button
            onClick={() => retry()}
            disabled={isStreaming}
            className="no-drag flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium text-danger transition-colors hover:bg-danger/10 disabled:opacity-40"
          >
            <RotateCw size={12} />
            重试
          </button>
          <button onClick={clearError} className="no-drag text-danger/60 hover:text-danger">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Notice banner (informational, amber) */}
      {notice && (
        <div className="flex animate-fade-in items-center gap-2 border-b border-warning/20 bg-warning/5 px-4 py-2.5">
          <AlertCircle size={14} className="shrink-0 text-warning" />
          <span className="flex-1 text-[13px] text-warning">{notice}</span>
          <button onClick={clearNotice} className="no-drag text-warning/60 hover:text-warning">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[800px] flex-col gap-6 px-4 py-6">
          {messages.length === 0 && (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <p className="text-[14px] text-text-tertiary">输入你的编程需求，例如：</p>
              <p className="mt-2 text-[13px] text-text-secondary">"创建一个 React Todo 应用"</p>
            </div>
          )}
          {messages.map((msg) => (
            <MessageBubble key={msg.id} message={msg} />
          ))}

          {/* Preparing context */}
          {isPreparingContext && (
            <div className="flex animate-fade-in items-center gap-2 text-[12px] text-text-tertiary">
              <span className="dot-1 h-1.5 w-1.5 rounded-full bg-accent" />
              <span className="dot-2 h-1.5 w-1.5 rounded-full bg-accent" />
              <span className="dot-3 h-1.5 w-1.5 rounded-full bg-accent" />
              <span className="ml-1">Preparing Context...</span>
            </div>
          )}

          {/* Streaming message */}
          {isStreaming && streamingContent && (
            <MessageBubble
              message={{
                id: 'streaming',
                sessionId: currentSessionId,
                role: 'assistant',
                content: streamingContent,
                createdAt: Date.now(),
              }}
              isStreaming
            />
          )}

          {/* Tool calls (Agent mode) */}
          {toolCalls.length > 0 && (
            <div className="flex flex-col gap-2">
              {toolCalls.map((tc) => (
                <ToolCallBlock key={tc.id} toolCall={tc} />
              ))}
            </div>
          )}

          {/* Plan card (Plan mode) */}
          <PlanCard />

          {/* Generating indicator (only when no tool calls active) */}
          {isStreaming && !streamingContent && !isPreparingContext && toolCalls.length === 0 && (
            <div className="flex items-center gap-3 py-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border bg-bg-tertiary text-[11px] font-bold text-text-secondary">
                RL
              </div>
              <div className="flex items-center gap-1">
                <span className="dot-1 h-1.5 w-1.5 rounded-full bg-text-tertiary" />
                <span className="dot-2 h-1.5 w-1.5 rounded-full bg-text-tertiary" />
                <span className="dot-3 h-1.5 w-1.5 rounded-full bg-text-tertiary" />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* File preview panel */}
      {selectedFilePath && (
        <div className="flex max-h-[40%] shrink-0 flex-col border-t border-border bg-bg-elevated">
          <div className="flex items-center justify-between px-4 py-2 border-b border-border-subtle">
            <div className="flex items-center gap-2 min-w-0">
              <Code size={13} className="shrink-0 text-text-tertiary" />
              <code className="truncate font-mono text-[12px] text-text-secondary">{selectedFilePath}</code>
            </div>
            <button onClick={closeFile} className="no-drag rounded p-1 text-text-tertiary hover:bg-bg-tertiary hover:text-text-primary">
              <X size={14} />
            </button>
          </div>
          <pre className="flex-1 overflow-auto px-4 py-2 font-mono text-[12px] leading-relaxed text-text-secondary">
            {selectedFileContent || 'Loading...'}
          </pre>
        </div>
      )}

      {/* Input */}
      <ChatInput />
    </div>
  )
}
