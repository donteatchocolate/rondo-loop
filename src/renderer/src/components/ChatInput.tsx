import { useState, useRef, useEffect } from 'react'
import { useStore } from '../store'
import { ArrowUp, Square, Code2, ListChecks } from 'lucide-react'

export default function ChatInput() {
  const [input, setInput] = useState('')
  const isStreaming = useStore((s) => s.isStreaming)
  const sendMessage = useStore((s) => s.sendMessageAgent)
  const stopGeneration = useStore((s) => s.stopGeneration)
  const currentSessionId = useStore((s) => s.currentSessionId)
  const agentMode = useStore((s) => s.agentMode)
  const setAgentMode = useStore((s) => s.setAgentMode)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const textarea = textareaRef.current
    if (textarea) {
      textarea.style.height = 'auto'
      textarea.style.height = Math.min(textarea.scrollHeight, 200) + 'px'
    }
  }, [input])

  const handleSend = () => {
    const trimmed = input.trim()
    if (!trimmed || isStreaming || !currentSessionId) return
    setInput('')
    sendMessage(trimmed)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  return (
    <div className="shrink-0 bg-bg-primary px-4 pb-4 pt-2">
      <div className="mx-auto max-w-[800px]">
        <div className="no-drag mb-2 flex items-center gap-1">
          <button
            onClick={() => setAgentMode('code')}
            disabled={isStreaming}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium transition-colors disabled:cursor-not-allowed ${
              agentMode === 'code'
                ? 'bg-accent text-white'
                : 'bg-bg-tertiary text-text-secondary hover:text-text-primary'
            }`}
            title="编码模式：边想边做，直接执行"
          >
            <Code2 size={13} /> 编码模式
          </button>
          <button
            onClick={() => setAgentMode('plan')}
            disabled={isStreaming}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium transition-colors disabled:cursor-not-allowed ${
              agentMode === 'plan'
                ? 'bg-accent text-white'
                : 'bg-bg-tertiary text-text-secondary hover:text-text-primary'
            }`}
            title="计划模式：先给出计划，你确认后再执行"
          >
            <ListChecks size={13} /> 计划模式
          </button>
        </div>
        <div className="no-drag flex items-end gap-2 rounded-xl border border-border bg-bg-secondary px-3 py-2 transition-colors focus-within:border-accent-dim">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={agentMode === 'plan' ? '描述你想完成的任务，我会先给出计划…' : '输入消息…'}
            rows={1}
            className="max-h-[200px] flex-1 resize-none bg-transparent px-1 py-1.5 text-[14px] leading-relaxed text-text-primary outline-none placeholder:text-text-tertiary"
            disabled={isStreaming}
          />
          {isStreaming ? (
            <button
              onClick={stopGeneration}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-bg-tertiary text-text-secondary transition-colors hover:bg-danger hover:text-white"
              title="停止生成"
            >
              <Square size={12} className="fill-current" />
            </button>
          ) : (
            <button
              onClick={handleSend}
              disabled={!input.trim() || !currentSessionId}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-bg-tertiary disabled:text-text-tertiary"
              title="发送"
            >
              <ArrowUp size={16} />
            </button>
          )}
        </div>
        <p className="mt-2 text-center text-[11px] text-text-tertiary">
          Enter 发送 · Shift+Enter 换行
        </p>
      </div>
    </div>
  )
}
