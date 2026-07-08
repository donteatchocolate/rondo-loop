import { useState } from 'react'
import { useStore } from '../store'
import type { FileTreeNode } from '../types'
import { ChevronRight, ChevronDown, File, Folder, FolderOpen, RefreshCw, FolderOpenDot, HardDrive } from 'lucide-react'

export default function FileTree() {
  const fileTree = useStore((s) => s.fileTree)
  const selectedFilePath = useStore((s) => s.selectedFilePath)
  const selectFile = useStore((s) => s.selectFile)
  const loadFileTree = useStore((s) => s.loadFileTree)
  const currentSessionId = useStore((s) => s.currentSessionId)
  const workspaceInfo = useStore((s) => s.workspaceInfo)
  const openFolder = useStore((s) => s.openFolder)
  const useManagedWorkspace = useStore((s) => s.useManagedWorkspace)

  if (!currentSessionId) return null

  const isExternal = workspaceInfo?.isExternal
  const displayPath = isExternal ? workspaceInfo?.path : '托管工作区（Session 私有）'

  return (
    <div className="flex h-full flex-col">
      {/* Workspace bar */}
      <div className="flex items-center gap-1.5 border-b border-border-subtle px-3 py-2">
        <HardDrive size={12} className="shrink-0 text-text-tertiary" />
        <span className="flex-1 truncate text-[11px] text-text-secondary" title={displayPath || ''}>
          {displayPath}
        </span>
        <button
          onClick={() => openFolder()}
          className="no-drag shrink-0 rounded p-1 text-text-tertiary hover:bg-bg-tertiary hover:text-text-secondary"
          title="打开文件夹"
        >
          <FolderOpenDot size={12} />
        </button>
        {isExternal && (
          <button
            onClick={() => useManagedWorkspace()}
            className="no-drag shrink-0 rounded px-1.5 py-0.5 text-[10px] text-text-tertiary hover:bg-bg-tertiary hover:text-text-secondary"
            title="切回托管工作区"
          >
            托管
          </button>
        )}
      </div>

      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border-subtle">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-text-tertiary">文件</span>
        <button
          onClick={() => loadFileTree()}
          className="no-drag rounded p-1 text-text-tertiary hover:bg-bg-tertiary hover:text-text-secondary"
          title="刷新"
        >
          <RefreshCw size={12} />
        </button>
      </div>

      {/* Tree */}
      <div className="flex-1 overflow-y-auto px-1 py-1">
        {fileTree && fileTree.children && fileTree.children.length > 0 ? (
          fileTree.children.map((node) => (
            <TreeNode
              key={node.path}
              node={node}
              depth={0}
              selectedPath={selectedFilePath}
              onSelect={selectFile}
            />
          ))
        ) : (
          <div className="px-3 py-4 text-center text-[11px] text-text-tertiary">
            工作区为空
          </div>
        )}
      </div>
    </div>
  )
}

function TreeNode({
  node,
  depth,
  selectedPath,
  onSelect,
}: {
  node: FileTreeNode
  depth: number
  selectedPath: string | null
  onSelect: (path: string) => void
}) {
  const [expanded, setExpanded] = useState(depth < 1)
  const [loadedChildren, setLoadedChildren] = useState<FileTreeNode[] | null>(node.children ?? null)
  const [loading, setLoading] = useState(false)
  const currentSessionId = useStore((s) => s.currentSessionId)
  const isDir = node.type === 'directory'
  const isSelected = selectedPath === node.path

  const handleClick = async () => {
    if (!isDir) {
      onSelect(node.path)
      return
    }
    const next = !expanded
    setExpanded(next)
    // Lazy-load children on first expand.
    if (next && loadedChildren === null && node.hasChildren && currentSessionId) {
      setLoading(true)
      try {
        const children = await window.api.workspace.listDir(currentSessionId, node.path)
        setLoadedChildren(children)
      } catch {
        setLoadedChildren([])
      } finally {
        setLoading(false)
      }
    }
  }

  return (
    <div>
      <button
        onClick={handleClick}
        className={`no-drag flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[12px] transition-colors ${
          isSelected
            ? 'bg-accent/10 text-accent'
            : 'text-text-secondary hover:bg-bg-tertiary'
        }`}
        style={{ paddingLeft: `${depth * 12 + 6}px` }}
      >
        {isDir ? (
          <>
            {expanded ? (
              <ChevronDown size={12} className="shrink-0 opacity-50" />
            ) : (
              <ChevronRight size={12} className="shrink-0 opacity-50" />
            )}
            {expanded ? (
              <FolderOpen size={13} className="shrink-0 text-text-tertiary" />
            ) : (
              <Folder size={13} className="shrink-0 text-text-tertiary" />
            )}
          </>
        ) : (
          <>
            <span className="w-3 shrink-0" />
            <File size={13} className="shrink-0 text-text-tertiary" />
          </>
        )}
        <span className="truncate">{node.name}</span>
      </button>

      {isDir && expanded && loadedChildren && (
        <div>
          {loadedChildren.map((child) => (
            <TreeNode
              key={child.path}
              node={child}
              depth={depth + 1}
              selectedPath={selectedPath}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
      {isDir && expanded && loading && (
        <div className="px-1.5 py-1 text-[11px] text-text-tertiary" style={{ paddingLeft: `${(depth + 1) * 12 + 6}px` }}>
          加载中…
        </div>
      )}
    </div>
  )
}
