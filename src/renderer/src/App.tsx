import { useEffect } from 'react'
import { useStore } from './store'
import Sidebar from './components/Sidebar'
import ChatView from './components/ChatView'
import SettingsModal from './components/SettingsModal'
import Inspector from './components/Inspector'
import TerminalPanel from './components/TerminalPanel'
import { useResizable } from './hooks/useResizable'

export default function App() {
  const init = useStore((s) => s.init)
  const inspectorOpen = useStore((s) => s.inspectorOpen)

  const {
    sidebarWidth,
    inspectorWidth,
    onSidebarDragStart,
    onInspectorDragStart,
  } = useResizable({ inspectorOpen })

  useEffect(() => {
    init()
  }, [init])

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-bg-primary text-text-primary">
      {/* Sidebar */}
      <div style={{ width: sidebarWidth, flexShrink: 0 }}>
        <Sidebar />
      </div>

      {/* Drag handle: Sidebar ↔ Chat */}
      <div
        className="group relative w-[3px] shrink-0 cursor-col-resize bg-border-subtle transition-colors hover:bg-accent"
        onMouseDown={onSidebarDragStart}
      >
        <div className="absolute inset-y-0 -left-1 -right-1" />
      </div>

      {/* Chat + Terminal (vertical stack) */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1">
          <ChatView />
        </div>
        <TerminalPanel />
      </div>

      {/* Drag handle: Chat ↔ Inspector */}
      {inspectorOpen && (
        <div
          className="group relative w-[3px] shrink-0 cursor-col-resize bg-border-subtle transition-colors hover:bg-accent"
          onMouseDown={onInspectorDragStart}
        >
          <div className="absolute inset-y-0 -left-1 -right-1" />
        </div>
      )}

      {/* Inspector */}
      {inspectorOpen && (
        <div style={{ width: inspectorWidth, flexShrink: 0 }}>
          <Inspector />
        </div>
      )}

      <SettingsModal />
    </div>
  )
}
