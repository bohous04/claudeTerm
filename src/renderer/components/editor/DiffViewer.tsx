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
    // Parse hunk header: @@ -oldStart,oldCount +newStart,newCount @@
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
      // Context line (starts with space or is empty)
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
      <div className="diff-sbs">
        <div className="diff-sbs-pane">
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
        <div className="diff-sbs-divider" />
        <div className="diff-sbs-pane">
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
