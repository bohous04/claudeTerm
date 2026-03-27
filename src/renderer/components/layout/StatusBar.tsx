import { useGitStore } from '../../stores/git-store'
import { useProjectStore } from '../../stores/project-store'
import { ContainerStatusBar } from '../container/ContainerStatusBar'
import './StatusBar.css'

export function StatusBar() {
  const { isRepo, branch, changes } = useGitStore()
  const currentProjectPath = useProjectStore((s) => s.currentProjectPath)

  const projectName = currentProjectPath
    ? currentProjectPath.split('/').pop() || currentProjectPath
    : null

  const added = changes.filter((c) => c.status === 'added' || c.status === 'untracked').length
  const modified = changes.filter((c) => c.status === 'modified' || c.status === 'renamed').length
  const deleted = changes.filter((c) => c.status === 'deleted').length

  return (
    <div className="statusbar">
      <div className="statusbar-left">
        {projectName ? (
          <span className="statusbar-item statusbar-project" title={currentProjectPath ?? ''}>
            {projectName}
          </span>
        ) : (
          <span className="statusbar-item">ClaudeTerm v0.1.0</span>
        )}
        {isRepo && branch && (
          <span className="statusbar-item statusbar-git">
            <span className="statusbar-branch-icon">{'\u2195'}</span>
            {branch}
          </span>
        )}
        {isRepo && changes.length > 0 && (
          <span className="statusbar-item statusbar-changes">
            {added > 0 && <span className="statusbar-added">+{added}</span>}
            {modified > 0 && <span className="statusbar-modified">~{modified}</span>}
            {deleted > 0 && <span className="statusbar-deleted">-{deleted}</span>}
          </span>
        )}
      </div>
      <div className="statusbar-right">
        <ContainerStatusBar projectPath={currentProjectPath} />
        {!currentProjectPath && (
          <span className="statusbar-item">No project open</span>
        )}
        {currentProjectPath && (
          <span className="statusbar-item">ClaudeTerm v0.1.0</span>
        )}
      </div>
    </div>
  )
}
