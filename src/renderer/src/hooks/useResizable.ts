import { useState, useCallback, useEffect, useRef } from 'react'

const SIDEBAR_MIN = 200
const SIDEBAR_MAX = 400
const SIDEBAR_DEFAULT = 260

const INSPECTOR_MIN = 280
const INSPECTOR_MAX = 600
const INSPECTOR_DEFAULT = 340

interface Options {
  inspectorOpen: boolean
}

export function useResizable({ inspectorOpen }: Options) {
  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_DEFAULT)
  const [inspectorWidth, setInspectorWidth] = useState(INSPECTOR_DEFAULT)
  const dragRef = useRef<'sidebar' | 'inspector' | null>(null)

  const onSidebarDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    dragRef.current = 'sidebar'
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }, [])

  const onInspectorDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    dragRef.current = 'inspector'
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }, [])

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!dragRef.current) return

      if (dragRef.current === 'sidebar') {
        const newWidth = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, e.clientX))
        setSidebarWidth(newWidth)
      } else if (dragRef.current === 'inspector') {
        const newWidth = Math.max(
          INSPECTOR_MIN,
          Math.min(INSPECTOR_MAX, window.innerWidth - e.clientX)
        )
        setInspectorWidth(newWidth)
      }
    }

    const onMouseUp = () => {
      if (dragRef.current) {
        dragRef.current = null
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
      }
    }

    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)

    return () => {
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }
  }, [])

  // Reset inspector width when reopened if it was changed
  useEffect(() => {
    if (inspectorOpen && inspectorWidth < INSPECTOR_MIN) {
      setInspectorWidth(INSPECTOR_DEFAULT)
    }
  }, [inspectorOpen, inspectorWidth])

  return {
    sidebarWidth,
    inspectorWidth,
    onSidebarDragStart,
    onInspectorDragStart,
  }
}
