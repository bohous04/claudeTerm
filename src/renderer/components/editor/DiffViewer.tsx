import { useEffect, useState } from 'react'
import './DiffViewer.css'

interface Props {
  id: string
  filePath: string
  projectPath: string
  staged: boolean
  isVisible: boolean
}

export function DiffViewer({ id, filePath, projectPath, staged, isVisible }: Props) {
  const [diff, setDiff] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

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

  const lines = diff.split('\n')

  return (
    <div className="diff-viewer">
      <div className="diff-viewer-header">
        <span className="diff-viewer-filename">{filePath}</span>
        <span className="diff-viewer-badge">{staged ? 'Staged' : 'Working Tree'}</span>
      </div>
      <div className="diff-viewer-content">
        {lines.map((line, i) => {
          let cls = 'diff-line'
          if (line.startsWith('+') && !line.startsWith('+++')) cls += ' diff-line-add'
          else if (line.startsWith('-') && !line.startsWith('---')) cls += ' diff-line-del'
          else if (line.startsWith('@@')) cls += ' diff-line-hunk'
          else if (line.startsWith('diff') || line.startsWith('index') || line.startsWith('---') || line.startsWith('+++')) cls += ' diff-line-meta'

          return (
            <div key={i} className={cls}>
              <span className="diff-line-num">{i + 1}</span>
              <span className="diff-line-text">{line}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
