import { useEffect, useState, useRef, useCallback } from 'react'
import './DiffViewer.css'

interface Props {
  id: string
  filePath: string
  projectPath: string
  staged: boolean
  isVisible: boolean
}

interface SideLine {
  num: number | null
  text: string
  type: 'context' | 'add' | 'del' | 'empty'
}

function parseSideBySide(diff: string): { left: SideLine[]; right: SideLine[] } {
  const left: SideLine[] = []
  const right: SideLine[] = []
  const lines = diff.split('\n')

  let oldNum = 0
  let newNum = 0
  let inHunk = false

  for (const line of lines) {
    const hunkMatch = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
    if (hunkMatch) {
      oldNum = parseInt(hunkMatch[1], 10) - 1
      newNum = parseInt(hunkMatch[2], 10) - 1
      inHunk = true
      left.push({ num: null, text: line, type: 'context' })
      right.push({ num: null, text: line, type: 'context' })
      continue
    }

    if (!inHunk) continue

    if (line.startsWith('+') && !line.startsWith('+++')) {
      newNum++
      left.push({ num: null, text: '', type: 'empty' })
      right.push({ num: newNum, text: line.slice(1), type: 'add' })
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      oldNum++
      left.push({ num: oldNum, text: line.slice(1), type: 'del' })
      right.push({ num: null, text: '', type: 'empty' })
    } else {
      oldNum++
      newNum++
      const text = line.startsWith(' ') ? line.slice(1) : line
      left.push({ num: oldNum, text, type: 'context' })
      right.push({ num: newNum, text, type: 'context' })
    }
  }

  return { left, right }
}

export function DiffViewer({ id, filePath, projectPath, staged, isVisible }: Props) {
  const [diff, setDiff] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const leftRef = useRef<HTMLDivElement>(null)
  const rightRef = useRef<HTMLDivElement>(null)
  const syncing = useRef(false)
  const [splitRatio, setSplitRatio] = useState(0.5)
  const containerRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)

  const handleScroll = useCallback((source: 'left' | 'right') => {
    if (syncing.current) return
    syncing.current = true
    const from = source === 'left' ? leftRef.current : rightRef.current
    const to = source === 'left' ? rightRef.current : leftRef.current
    if (from && to) {
      to.scrollTop = from.scrollTop
      to.scrollLeft = from.scrollLeft
    }
    requestAnimationFrame(() => { syncing.current = false })
  }, [])

  useEffect(() => {
    setLoading(true)
    window.api.git.diff(projectPath, filePath, staged).then((d) => {
      setDiff(d)
      setLoading(false)
    }).catch(() => {
      setDiff(null)
      setLoading(false)
    })
  }, [filePath, projectPath, staged])

  // Draggable divider
  useEffect(() => {
    if (!dragging) return
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'

    const onMove = (e: MouseEvent) => {
      if (!containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const ratio = (e.clientX - rect.left) / rect.width
      setSplitRatio(Math.max(0.2, Math.min(0.8, ratio)))
    }
    const onUp = () => {
      setDragging(false)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }

    window.addEventListener('mousemove', onMove, { capture: true })
    window.addEventListener('mouseup', onUp, { capture: true })
    return () => {
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      window.removeEventListener('mousemove', onMove, { capture: true })
      window.removeEventListener('mouseup', onUp, { capture: true })
    }
  }, [dragging])

  if (loading) {
    return <div className="diff-viewer"><div className="diff-viewer-loading">Loading diff...</div></div>
  }

  if (!diff) {
    return <div className="diff-viewer"><div className="diff-viewer-empty">No changes to display</div></div>
  }

  const { left, right } = parseSideBySide(diff)

  return (
    <div className="diff-viewer">
      <div className="diff-viewer-header">
        <span className="diff-viewer-filename">{filePath}</span>
        <span className="diff-viewer-badge">{staged ? 'Staged' : 'Working Tree'}</span>
      </div>
      <div className="diff-sbs" ref={containerRef}>
        {dragging && <div className="diff-drag-overlay" />}
        <div className="diff-sbs-pane" style={{ width: `calc(${splitRatio * 100}% - 2px)` }}>
          <div className="diff-sbs-label">Old</div>
          <div className="diff-sbs-content" ref={leftRef} onScroll={() => handleScroll('left')}>
            {left.map((line, i) => (
              <div key={i} className={`diff-sbs-line diff-sbs-${line.type}`}>
                <span className="diff-sbs-num">{line.num ?? ''}</span>
                <span className="diff-sbs-text">{line.text}</span>
              </div>
            ))}
          </div>
        </div>
        <div
          className={`diff-sbs-divider ${dragging ? 'active' : ''}`}
          onMouseDown={(e) => { e.preventDefault(); setDragging(true) }}
        />
        <div className="diff-sbs-pane" style={{ width: `calc(${(1 - splitRatio) * 100}% - 2px)` }}>
          <div className="diff-sbs-label">New</div>
          <div className="diff-sbs-content" ref={rightRef} onScroll={() => handleScroll('right')}>
            {right.map((line, i) => (
              <div key={i} className={`diff-sbs-line diff-sbs-${line.type}`}>
                <span className="diff-sbs-num">{line.num ?? ''}</span>
                <span className="diff-sbs-text">{line.text}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
