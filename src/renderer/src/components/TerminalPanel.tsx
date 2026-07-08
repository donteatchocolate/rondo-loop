import { useEffect, useRef } from 'react'
import { useStore } from '../store'
import { Terminal, X, Trash2, ChevronDown, ChevronUp, GripVertical } from 'lucide-react'

export default function TerminalPanel() {
  const terminalOpen = useStore((s) => s.terminalOpen)
  const terminalOutput = useStore((s) => s.terminalOutput)
  const terminalHeight = useStore((s) => s.terminalHeight)
  const toggleTerminal = useStore((s) => s.toggleTerminal)
  const setTerminalHeight = useStore((s) => s.setTerminalHeight)
  const clearTerminal = useStore((s) => s.clearTerminal)

  const scrollRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [terminalOutput])

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!draggingRef.current) return
      const newHeight = window.innerHeight - e.clientY
      setTerminalHeight(newHeight)
    }
    const onMouseUp = () => {
      draggingRef.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
    return () => {
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }
  }, [setTerminalHeight])

  const startDrag = (e: React.MouseEvent) => {
    e.preventDefault()
    draggingRef.current = true
    document.body.style.cursor = 'row-resize'
    document.body.style.userSelect = 'none'
  }

  if (!terminalOpen) return null

  return (
    <div
      className="flex shrink-0 flex-col border-t border-border bg-bg-elevated"
      style={{ height: terminalHeight }}
    >
      {/* Drag handle */}
      <div
        className="flex h-[3px] cursor-row-resize items-center justify-center bg-border-subtle hover:bg-accent"
        onMouseDown={startDrag}
      >
        <GripVertical size={10} className="text-text-tertiary opacity-50" />
      </div>

      {/* Header */}
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-border-subtle">
        <div className="flex items-center gap-2">
          <Terminal size={13} className="text-text-tertiary" />
          <span className="text-[11px] font-semibold uppercase tracking-wide text-text-tertiary">终端</span>
          {terminalOutput.length > 0 && (
            <span className="text-[10px] text-text-tertiary">({terminalOutput.length})</span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={clearTerminal}
            className="no-drag rounded p-1 text-text-tertiary hover:bg-bg-tertiary hover:text-text-secondary"
            title="清空"
          >
            <Trash2 size={12} />
          </button>
          <button
            onClick={toggleTerminal}
            className="no-drag rounded p-1 text-text-tertiary hover:bg-bg-tertiary hover:text-text-secondary"
            title="折叠"
          >
            <ChevronDown size={14} />
          </button>
        </div>
      </div>

      {/* Output */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 py-2">
        {terminalOutput.length === 0 ? (
          <div className="py-4 text-center text-[12px] text-text-tertiary">暂无输出</div>
        ) : (
          terminalOutput.map((entry) => (
            <div key={entry.id} className="mb-3">
              {/* Command line */}
              <div className="flex items-center gap-2">
                <span className={`h-1.5 w-1.5 rounded-full ${
                  entry.status === 'running' ? 'bg-accent animate-pulse' :
                  entry.status === 'done' ? 'bg-success' : 'bg-danger'
                }`} />
                <code className="font-mono text-[12px] text-accent">$ {entry.command}</code>
              </div>
              {/* Output */}
              {entry.output && (
                <pre className="mt-1 ml-3.5 whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-text-secondary">
                  {entry.output}
                </pre>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
