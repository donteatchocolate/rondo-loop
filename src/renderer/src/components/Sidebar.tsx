import { useStore } from '../store'
import { Plus, MessageSquare, Trash2, Settings, Brain } from 'lucide-react'

export default function Sidebar() {
  const sessions = useStore((s) => s.sessions)
  const currentSessionId = useStore((s) => s.currentSessionId)
  const selectSession = useStore((s) => s.selectSession)
  const createSession = useStore((s) => s.createSession)
  const deleteSession = useStore((s) => s.deleteSession)
  const setShowSettings = useStore((s) => s.setShowSettings)
  const candidateBadge = useStore((s) => s.candidateBadge)
  const setInspectorOpen = useStore((s) => s.setInspectorOpen)
  const setInspectorTab = useStore((s) => s.setInspectorTab)

  const openMemoryInspector = () => {
    setInspectorTab('memory')
    setInspectorOpen(true)
  }

  return (
    <div className="flex h-full flex-col bg-bg-secondary border-r border-border-subtle">
      {/* Title bar spacer */}
      <div className="drag-region h-[38px] shrink-0" />

      {/* New session */}
      <div className="px-3 pb-3">
        <button
          onClick={() => createSession()}
          className="no-drag flex w-full items-center gap-2 rounded-lg border border-border bg-bg-tertiary px-3 py-2 text-[13px] font-medium text-text-primary transition-all hover:bg-bg-hover hover:border-accent-dim"
        >
          <Plus size={16} className="text-accent" />
          新建对话
        </button>
      </div>

      {/* Session list */}
      <div className="flex-1 overflow-y-auto px-2">
        {sessions.length === 0 ? (
          <div className="px-3 py-8 text-center text-[12px] text-text-tertiary">
            暂无对话
          </div>
        ) : (
          sessions.map((session) => (
            <div
              key={session.id}
              onClick={() => selectSession(session.id)}
              className={`group flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition-colors ${
                session.id === currentSessionId
                  ? 'bg-bg-tertiary text-text-primary'
                  : 'text-text-secondary hover:bg-bg-tertiary/50'
              }`}
            >
              <MessageSquare size={14} className="shrink-0 opacity-40" />
              <span className="flex-1 truncate">{session.title}</span>
              <button
                onClick={(e) => { e.stopPropagation(); deleteSession(session.id) }}
                className="no-drag opacity-0 transition-opacity group-hover:opacity-100"
              >
                <Trash2 size={13} className="text-text-tertiary hover:text-danger" />
              </button>
            </div>
          ))
        )}
      </div>

      {/* Bottom: Memory + Settings */}
      <div className="shrink-0 border-t border-border-subtle p-2">
        <button
          onClick={openMemoryInspector}
          className="relative flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] text-text-secondary transition-colors hover:bg-bg-tertiary hover:text-text-primary"
        >
          <Brain size={16} className="shrink-0" />
          记忆
          {candidateBadge > 0 && (
            <span className="ml-auto flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-white">
              {candidateBadge}
            </span>
          )}
        </button>
        <button
          onClick={() => setShowSettings(true)}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] text-text-secondary transition-colors hover:bg-bg-tertiary hover:text-text-primary"
        >
          <Settings size={16} className="shrink-0" />
          设置
        </button>
      </div>
    </div>
  )
}
