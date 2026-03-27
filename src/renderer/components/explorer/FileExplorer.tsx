import { useState, useCallback, useEffect, useRef } from 'react'
import { useProjectStore, FileEntry } from '../../stores/project-store'
import { useGitStore } from '../../stores/git-store'
import { useDockStore } from '../../stores/dock-store'
import { ContainerPanel } from '../container/ContainerPanel'
import { ContextMenu, ContextMenuAction } from './ContextMenu'
import './FileExplorer.css'

// Icon mapping for known file extensions
function getFileIcon(name: string, type: 'file' | 'directory', expanded?: boolean): string {
  if (type === 'directory') {
    return expanded ? '\u25BD' : '\u25B7'
  }

  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.')) : ''
  switch (ext) {
    case '.ts':
    case '.tsx':
      return 'TS'
    case '.js':
    case '.jsx':
      return 'JS'
    case '.css':
    case '.scss':
    case '.less':
      return '#'
    case '.json':
      return '{}'
    case '.md':
    case '.mdx':
      return 'M'
    case '.html':
      return '<>'
    case '.svg':
    case '.png':
    case '.jpg':
    case '.jpeg':
    case '.gif':
    case '.webp':
      return '\u25A3'
    case '.gitignore':
      return '\u00D8'
    default:
      return '\u2022'
  }
}

interface ContextMenuState {
  x: number
  y: number
  targetPath: string
  targetType: 'file' | 'directory'
}

export function FileExplorer() {
  const {
    currentProjectPath,
    files,
    expandedDirs,
    selectedFile,
    dirContents,
    setCurrentProject,
    setFiles,
    toggleDir,
    setSelectedFile,
    setDirContents
  } = useProjectStore()

  const gitRefresh = useGitStore((s) => s.refresh)

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [renamingPath, setRenamingPath] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const renameInputRef = useRef<HTMLInputElement>(null)

  // Load root directory contents when project changes, start file watching, refresh git
  useEffect(() => {
    if (!currentProjectPath) return
    loadDir(currentProjectPath).then((entries) => {
      if (entries) setFiles(entries)
    })

    // Start file watching for the project path
    window.api.file.watch(currentProjectPath)

    // Refresh git status for the project path
    gitRefresh(currentProjectPath)

    return () => {
      // Stop watching when project changes or unmounts
      window.api.file.unwatch(currentProjectPath)
    }
  }, [currentProjectPath])

  // Listen for file system changes to auto-refresh file list
  useEffect(() => {
    if (!currentProjectPath) return

    const handleFileChanged = (_event: string, _filePath: string) => {
      // Refresh the root directory listing
      loadDir(currentProjectPath).then((entries) => {
        if (entries) setFiles(entries)
      })
      // Also refresh git status since files changed
      gitRefresh(currentProjectPath)
    }

    window.api.file.onFileChanged(handleFileChanged)
  }, [currentProjectPath])

  // Focus rename input when it appears
  useEffect(() => {
    if (renamingPath && renameInputRef.current) {
      renameInputRef.current.focus()
      // Select the name without the extension for files
      const value = renameInputRef.current.value
      const dotIndex = value.lastIndexOf('.')
      if (dotIndex > 0) {
        renameInputRef.current.setSelectionRange(0, dotIndex)
      } else {
        renameInputRef.current.select()
      }
    }
  }, [renamingPath])

  const loadDir = useCallback(async (dirPath: string): Promise<FileEntry[] | null> => {
    try {
      const entries = await window.api.file.readDir(dirPath)
      return entries
    } catch (err) {
      console.error('Failed to read directory:', dirPath, err)
      return null
    }
  }, [])

  const handleToggleDir = useCallback(
    async (dirPath: string) => {
      toggleDir(dirPath)
      // Load contents if not already cached and we are expanding
      if (!expandedDirs.has(dirPath) && !dirContents[dirPath]) {
        const entries = await loadDir(dirPath)
        if (entries) {
          setDirContents(dirPath, entries)
        }
      }
    },
    [expandedDirs, dirContents, toggleDir, setDirContents, loadDir]
  )

  const openMarkdownFile = useDockStore((s) => s.openMarkdownFile)

  const handleSelect = useCallback(
    (entry: FileEntry) => {
      setSelectedFile(entry.path)
      if (entry.type === 'directory') {
        handleToggleDir(entry.path)
      } else if (entry.name.match(/\.mdx?$/i)) {
        openMarkdownFile(entry.path)
      }
    },
    [setSelectedFile, handleToggleDir, openMarkdownFile]
  )

  const handleDoubleClick = useCallback(
    (_entry: FileEntry) => {
      // .md files open on single click now, nothing needed here
    },
    []
  )

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, entry: FileEntry) => {
      e.preventDefault()
      e.stopPropagation()
      setSelectedFile(entry.path)
      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        targetPath: entry.path,
        targetType: entry.type
      })
    },
    [setSelectedFile]
  )

  const handleRootContextMenu = useCallback(
    (e: React.MouseEvent) => {
      if (!currentProjectPath) return
      e.preventDefault()
      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        targetPath: currentProjectPath,
        targetType: 'directory'
      })
    },
    [currentProjectPath]
  )

  const handleNewFile = useCallback(
    async (parentDir: string) => {
      const name = prompt('New file name:')
      if (!name) return
      try {
        const newPath = parentDir + '/' + name
        await window.api.file.createFile(newPath)
        // Reload the parent directory
        await refreshDir(parentDir)
      } catch (err) {
        console.error('Failed to create file:', err)
      }
    },
    [currentProjectPath]
  )

  const handleNewFolder = useCallback(
    async (parentDir: string) => {
      const name = prompt('New folder name:')
      if (!name) return
      try {
        const newPath = parentDir + '/' + name
        await window.api.file.createDir(newPath)
        await refreshDir(parentDir)
      } catch (err) {
        console.error('Failed to create folder:', err)
      }
    },
    [currentProjectPath]
  )

  const handleRename = useCallback(
    (entry: FileEntry) => {
      setRenamingPath(entry.path)
      setRenameValue(entry.name)
    },
    []
  )

  const commitRename = useCallback(
    async (oldPath: string) => {
      if (!renameValue.trim() || !currentProjectPath) {
        setRenamingPath(null)
        return
      }
      const parentDir = oldPath.substring(0, oldPath.lastIndexOf('/'))
      const newPath = parentDir + '/' + renameValue.trim()
      if (newPath === oldPath) {
        setRenamingPath(null)
        return
      }
      try {
        await window.api.file.rename(oldPath, newPath)
        setRenamingPath(null)
        await refreshDir(parentDir)
      } catch (err) {
        console.error('Failed to rename:', err)
        setRenamingPath(null)
      }
    },
    [renameValue, currentProjectPath]
  )

  const handleDelete = useCallback(
    async (entry: FileEntry) => {
      const confirmed = confirm(
        `Delete ${entry.type === 'directory' ? 'folder' : 'file'} "${entry.name}"?`
      )
      if (!confirmed) return
      try {
        await window.api.file.delete(entry.path)
        const parentDir = entry.path.substring(0, entry.path.lastIndexOf('/'))
        await refreshDir(parentDir)
      } catch (err) {
        console.error('Failed to delete:', err)
      }
    },
    [currentProjectPath]
  )

  const refreshDir = useCallback(
    async (dirPath: string) => {
      const entries = await loadDir(dirPath)
      if (!entries) return
      if (dirPath === currentProjectPath) {
        setFiles(entries)
      } else {
        setDirContents(dirPath, entries)
      }
    },
    [currentProjectPath, loadDir, setFiles, setDirContents]
  )

  const handleOpenFolder = useCallback(async () => {
    try {
      const folderPath = await window.api.file.openFolder()
      if (folderPath) {
        setCurrentProject(folderPath)
      }
    } catch (err) {
      console.error('Failed to open folder:', err)
    }
  }, [setCurrentProject])

  const getContextActions = useCallback((): ContextMenuAction[] => {
    if (!contextMenu) return []
    const parentDir =
      contextMenu.targetType === 'directory'
        ? contextMenu.targetPath
        : contextMenu.targetPath.substring(0, contextMenu.targetPath.lastIndexOf('/'))

    const actions: ContextMenuAction[] = [
      {
        label: 'New File',
        icon: '+',
        onClick: () => handleNewFile(parentDir)
      },
      {
        label: 'New Folder',
        icon: '+',
        onClick: () => handleNewFolder(parentDir)
      }
    ]

    // Only show rename and delete for non-root items
    if (contextMenu.targetPath !== currentProjectPath) {
      const entry = findEntry(contextMenu.targetPath)
      if (entry) {
        actions.push(
          { label: '', separator: true, onClick: () => {} },
          {
            label: 'Rename',
            icon: '\u270E',
            onClick: () => handleRename(entry)
          },
          {
            label: 'Delete',
            icon: '\u2212',
            danger: true,
            onClick: () => handleDelete(entry)
          }
        )
      }
    }

    return actions
  }, [contextMenu, currentProjectPath, handleNewFile, handleNewFolder, handleRename, handleDelete])

  const findEntry = useCallback(
    (path: string): FileEntry | null => {
      // Search in root files
      const rootEntry = files.find((f) => f.path === path)
      if (rootEntry) return rootEntry
      // Search in cached directory contents
      for (const entries of Object.values(dirContents)) {
        const found = entries.find((f) => f.path === path)
        if (found) return found
      }
      return null
    },
    [files, dirContents]
  )

  // Render when no project is open
  if (!currentProjectPath) {
    return (
      <div className="file-explorer">
        <div className="file-explorer-empty">
          <span className="file-explorer-empty-text">
            No folder open
          </span>
          <button className="file-explorer-open-btn" onClick={handleOpenFolder}>
            Open Folder
          </button>
        </div>
      </div>
    )
  }

  const projectName = currentProjectPath.split('/').pop() || currentProjectPath

  return (
    <div className="file-explorer">
      <div className="file-explorer-header">
        <span className="file-explorer-project-name" title={currentProjectPath}>
          {projectName}
        </span>
        <div className="file-explorer-actions">
          <button
            className="file-explorer-action-btn"
            title="New File"
            onClick={() => handleNewFile(currentProjectPath)}
          >
            +
          </button>
        </div>
      </div>
      <ContainerPanel projectPath={currentProjectPath} />
      <div
        className="file-explorer-tree"
        onContextMenu={handleRootContextMenu}
      >
        {files.map((entry) => (
          <FileTreeItem
            key={entry.path}
            entry={entry}
            depth={0}
            expandedDirs={expandedDirs}
            selectedFile={selectedFile}
            dirContents={dirContents}
            renamingPath={renamingPath}
            renameValue={renameValue}
            renameInputRef={renameInputRef}
            onSelect={handleSelect}
            onDoubleClick={handleDoubleClick}
            onContextMenu={handleContextMenu}
            onToggleDir={handleToggleDir}
            onRenameValueChange={setRenameValue}
            onCommitRename={commitRename}
            onCancelRename={() => setRenamingPath(null)}
          />
        ))}
      </div>

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          actions={getContextActions()}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  )
}

// --- FileTreeItem component ---

interface FileTreeItemProps {
  entry: FileEntry
  depth: number
  expandedDirs: Set<string>
  selectedFile: string | null
  dirContents: Record<string, FileEntry[]>
  renamingPath: string | null
  renameValue: string
  renameInputRef: React.RefObject<HTMLInputElement | null>
  onSelect: (entry: FileEntry) => void
  onDoubleClick: (entry: FileEntry) => void
  onContextMenu: (e: React.MouseEvent, entry: FileEntry) => void
  onToggleDir: (path: string) => void
  onRenameValueChange: (value: string) => void
  onCommitRename: (oldPath: string) => void
  onCancelRename: () => void
}

function FileTreeItem({
  entry,
  depth,
  expandedDirs,
  selectedFile,
  dirContents,
  renamingPath,
  renameValue,
  renameInputRef,
  onSelect,
  onDoubleClick,
  onContextMenu,
  onToggleDir,
  onRenameValueChange,
  onCommitRename,
  onCancelRename
}: FileTreeItemProps) {
  const isDir = entry.type === 'directory'
  const isExpanded = expandedDirs.has(entry.path)
  const isSelected = selectedFile === entry.path
  const isRenaming = renamingPath === entry.path
  const children = isDir && isExpanded ? dirContents[entry.path] || [] : []

  const indentPx = depth * 16

  return (
    <>
      <div
        className={`file-tree-item${isSelected ? ' file-tree-item--selected' : ''}`}
        onClick={() => onSelect(entry)}
        onDoubleClick={() => onDoubleClick(entry)}
        onContextMenu={(e) => onContextMenu(e, entry)}
      >
        {/* Indent guides */}
        {Array.from({ length: depth }, (_, i) => (
          <div
            key={i}
            className="file-tree-indent-guide"
            style={{ left: i * 16 + 14 }}
          />
        ))}

        <span className="file-tree-indent" style={{ width: indentPx }} />

        {/* Chevron for directories */}
        <span
          className={`file-tree-chevron${isDir ? (isExpanded ? ' file-tree-chevron--expanded' : '') : ' file-tree-chevron--hidden'}`}
          onClick={(e) => {
            if (isDir) {
              e.stopPropagation()
              onToggleDir(entry.path)
            }
          }}
        >
          {isDir ? '\u25B6' : ''}
        </span>

        {/* Icon */}
        <span className="file-tree-icon">
          {getFileIcon(entry.name, entry.type, isExpanded)}
        </span>

        {/* Name or rename input */}
        {isRenaming ? (
          <input
            ref={renameInputRef}
            className="file-tree-rename-input"
            value={renameValue}
            onChange={(e) => onRenameValueChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                onCommitRename(entry.path)
              } else if (e.key === 'Escape') {
                onCancelRename()
              }
            }}
            onBlur={() => onCommitRename(entry.path)}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <span className="file-tree-name">{entry.name}</span>
        )}
      </div>

      {/* Render children if expanded */}
      {isDir &&
        isExpanded &&
        children.map((child) => (
          <FileTreeItem
            key={child.path}
            entry={child}
            depth={depth + 1}
            expandedDirs={expandedDirs}
            selectedFile={selectedFile}
            dirContents={dirContents}
            renamingPath={renamingPath}
            renameValue={renameValue}
            renameInputRef={renameInputRef}
            onSelect={onSelect}
            onDoubleClick={onDoubleClick}
            onContextMenu={onContextMenu}
            onToggleDir={onToggleDir}
            onRenameValueChange={onRenameValueChange}
            onCommitRename={onCommitRename}
            onCancelRename={onCancelRename}
          />
        ))}
    </>
  )
}
