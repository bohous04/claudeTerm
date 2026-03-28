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

interface HunkInfo {
  startRow: number   // row index in the side-by-side view where this hunk starts
  lineCount: number  // number of rows this hunk spans
  patch: string      // the raw unified diff text for this hunk (including header)
}

function parseDiff(diff: string): { left: SideLine[]; right: SideLine[]; hunks: HunkInfo[]; fileHeader: string } {
  const left: SideLine[] = []
  const right: SideLine[] = []
  const hunks: HunkInfo[] = []
  const rawLines = diff.split('\n')

  let oldNum = 0
  let newNum = 0
  let inHunk = false
  let fileHeader = ''

  // Extract file header (diff --git, index, ---, +++)
  let headerEnd = 0
  for (let i = 0; i < rawLines.length; i++) {
    if (rawLines[i].startsWith('@@')) { headerEnd = i; break }
    fileHeader += rawLines[i] + '\n'
  }

  let currentHunkStart = -1
  let currentHunkRawLines: string[] = []
  let currentHunkHeader = ''

  function flushHunk() {
    if (currentHunkStart >= 0 && currentHunkRawLines.length > 0) {
      const patch = fileHeader + currentHunkHeader + '\n' + currentHunkRawLines.join('\n') + '\n'
      hunks.push({ startRow: currentHunkStart, lineCount: left.length - currentHunkStart, patch })
    }
  }

  for (let i = headerEnd; i < rawLines.length; i++) {
    const line = rawLines[i]
    const hunkMatch = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
    if (hunkMatch) {
      flushHunk()
      oldNum = parseInt(hunkMatch[1], 10) - 1
      newNum = parseInt(hunkMatch[2], 10) - 1
      inHunk = true
      currentHunkStart = left.length
      currentHunkHeader = line
      currentHunkRawLines = []
      left.push({ num: null, text: line, type: 'context' })
      right.push({ num: null, text: line, type: 'context' })
      continue
    }

    if (!inHunk) continue
    currentHunkRawLines.push(line)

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
  flushHunk()

  return { left, right, hunks, fileHeader }
}

const LINE_HEIGHT = 18

export function DiffViewer({ id, filePath, projectPath, staged, isVisible }: Props) {
  const [diff, setDiff] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const leftRef = useRef<HTMLDivElement>(null)
  const rightRef = useRef<HTMLDivElement>(null)
  const gutterRef = useRef<HTMLDivElement>(null)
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
    // Sync gutter vertical scroll
    if (from && gutterRef.current) {
      gutterRef.current.scrollTop = from.scrollTop
    }
    requestAnimationFrame(() => { syncing.current = false })
  }, [])

  const reload = useCallback(() => {
    setLoading(true)
    window.api.git.diff(projectPath, filePath, staged).then((d) => {
      setDiff(d)
      setLoading(false)
    }).catch(() => {
      setDiff(null)
      setLoading(false)
    })
  }, [filePath, projectPath, staged])

  useEffect(() => { reload() }, [reload])

  useEffect(() => {
    if (!dragging) return
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    const onMove = (e: MouseEvent) => {
      if (!containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      setSplitRatio(Math.max(0.2, Math.min(0.8, (e.clientX - rect.left) / rect.width)))
    }
    const onUp = () => { setDragging(false); document.body.style.cursor = ''; document.body.style.userSelect = '' }
    window.addEventListener('mousemove', onMove, { capture: true })
    window.addEventListener('mouseup', onUp, { capture: true })
    return () => {
      document.body.style.cursor = ''; document.body.style.userSelect = ''
      window.removeEventListener('mousemove', onMove, { capture: true })
      window.removeEventListener('mouseup', onUp, { capture: true })
    }
  }, [dragging])

  const handleStageHunk = useCallback(async (patch: string) => {
    try {
      await window.api.git.stageHunk(projectPath, patch)
      reload()
    } catch (err) {
      console.error('Stage hunk failed:', err)
    }
  }, [projectPath, reload])

  const handleDiscardHunk = useCallback(async (patch: string) => {
    try {
      await window.api.git.discardHunk(projectPath, patch)
      reload()
    } catch (err) {
      console.error('Discard hunk failed:', err)
    }
  }, [projectPath, reload])

  if (loading) {
    return <div className="diff-viewer"><div className="diff-viewer-loading">Loading diff...</div></div>
  }
  if (!diff) {
    return <div className="diff-viewer"><div className="diff-viewer-empty">No changes to display</div></div>
  }

  const { left, right, hunks } = parseDiff(diff)

  return (
    <div className="diff-viewer">
      <div className="diff-viewer-header">
        <span className="diff-viewer-filename">{filePath}</span>
        <span className="diff-viewer-badge">{staged ? 'Staged' : 'Working Tree'}</span>
      </div>
      <div className="diff-sbs" ref={containerRef}>
        {dragging && <div className="diff-drag-overlay" />}

        {/* Left pane */}
        <div className="diff-sbs-pane" style={{ width: `calc(${splitRatio * 100}% - 16px)` }}>
          <div className="diff-sbs-label">Old</div>
          <div className="diff-sbs-content" ref={leftRef} onScroll={() => handleScroll('left')}>
            <div className="diff-sbs-lines">
              {left.map((line, i) => (
                <div key={i} className={`diff-sbs-line diff-sbs-${line.type}`} style={{ height: LINE_HEIGHT }}>
                  <span className="diff-sbs-num">{line.num ?? ''}</span>
                  <span className="diff-sbs-text">{line.text}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Gutter with actions */}
        <div className="diff-gutter">
          <div className="diff-gutter-label" />
          <div className="diff-gutter-content" ref={gutterRef}>
            <div style={{ height: left.length * LINE_HEIGHT, position: 'relative' }}>
              {hunks.map((hunk, hi) => (
                <div
                  key={hi}
                  className="diff-gutter-actions"
                  style={{ top: (hunk.startRow + 1) * LINE_HEIGHT }}
                >
                  {!staged && (
                    <button
                      className="diff-gutter-btn diff-gutter-btn-stage"
                      title="Stage this change"
                      onClick={() => handleStageHunk(hunk.patch)}
                    >
                      +
                    </button>
                  )}
                  <button
                    className="diff-gutter-btn diff-gutter-btn-discard"
                    title={staged ? 'Unstage this change' : 'Discard this change'}
                    onClick={() => handleDiscardHunk(hunk.patch)}
                  >
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Divider handle */}
        <div
          className={`diff-sbs-divider ${dragging ? 'active' : ''}`}
          onMouseDown={(e) => { e.preventDefault(); setDragging(true) }}
        />

        {/* Right pane */}
        <div className="diff-sbs-pane" style={{ width: `calc(${(1 - splitRatio) * 100}% - 16px)` }}>
          <div className="diff-sbs-label">New</div>
          <div className="diff-sbs-content" ref={rightRef} onScroll={() => handleScroll('right')}>
            <div className="diff-sbs-lines">
              {right.map((line, i) => (
                <div key={i} className={`diff-sbs-line diff-sbs-${line.type}`} style={{ height: LINE_HEIGHT }}>
                  <span className="diff-sbs-num">{line.num ?? ''}</span>
                  <span className="diff-sbs-text">{line.text}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
