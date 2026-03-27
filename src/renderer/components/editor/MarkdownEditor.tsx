import { useState, useEffect, useRef, useCallback } from 'react'
import Editor from '@monaco-editor/react'
import { marked } from 'marked'
import './MarkdownEditor.css'

interface MarkdownEditorProps {
  id: string
  filePath: string
  isVisible: boolean
}

export function MarkdownEditor({ id, filePath, isVisible }: MarkdownEditorProps) {
  const [content, setContent] = useState('')
  const [savedContent, setSavedContent] = useState('')
  const [mode, setMode] = useState<'edit' | 'preview'>('edit')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const editorRef = useRef<unknown>(null)

  const isDirty = content !== savedContent
  const fileName = filePath.split('/').pop() || filePath

  // Load file content on mount
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)

    window.api.file
      .readFile(filePath)
      .then((text) => {
        if (cancelled) return
        setContent(text)
        setSavedContent(text)
        setLoading(false)
      })
      .catch((err) => {
        if (cancelled) return
        setError(`Failed to load file: ${err.message || err}`)
        setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [filePath])

  // Save handler
  const handleSave = useCallback(async () => {
    try {
      await window.api.file.writeFile(filePath, content)
      setSavedContent(content)
    } catch (err) {
      console.error('Failed to save file:', err)
    }
  }, [filePath, content])

  // Keyboard shortcut for save
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault()
        handleSave()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleSave])

  // Focus editor when becoming visible
  useEffect(() => {
    if (isVisible && mode === 'edit' && editorRef.current) {
      requestAnimationFrame(() => {
        (editorRef.current as { focus?: () => void })?.focus?.()
      })
    }
  }, [isVisible, mode])

  const handleEditorDidMount = useCallback((editor: unknown) => {
    editorRef.current = editor
  }, [])

  const handleEditorChange = useCallback((value: string | undefined) => {
    setContent(value ?? '')
  }, [])

  const toggleMode = useCallback(() => {
    setMode((prev) => (prev === 'edit' ? 'preview' : 'edit'))
  }, [])

  // Render markdown preview HTML
  const renderPreview = useCallback(() => {
    try {
      const html = marked(content, { async: false }) as string
      return html
    } catch {
      return '<p>Error rendering markdown</p>'
    }
  }, [content])

  if (loading) {
    return (
      <div className="markdown-editor" data-editor-id={id}>
        <div className="markdown-editor-loading">Loading...</div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="markdown-editor" data-editor-id={id}>
        <div className="markdown-editor-error">{error}</div>
      </div>
    )
  }

  return (
    <div className="markdown-editor" data-editor-id={id}>
      <div className="markdown-toolbar">
        <div className="markdown-toolbar-left">
          <span className="markdown-toolbar-filename" title={filePath}>
            {fileName}
          </span>
          {isDirty && <span className="markdown-toolbar-dirty" title="Unsaved changes" />}
        </div>
        <div className="markdown-toolbar-right">
          <button
            className={`markdown-toolbar-btn${mode === 'edit' ? ' markdown-toolbar-btn--active' : ''}`}
            onClick={() => setMode('edit')}
            title="Edit"
          >
            Edit
          </button>
          <button
            className={`markdown-toolbar-btn${mode === 'preview' ? ' markdown-toolbar-btn--active' : ''}`}
            onClick={() => setMode('preview')}
            title="Preview"
          >
            Preview
          </button>
          <button
            className="markdown-toolbar-save"
            onClick={handleSave}
            disabled={!isDirty}
            title="Save (Cmd/Ctrl+S)"
          >
            Save
          </button>
        </div>
      </div>

      <div className="markdown-content">
        {mode === 'edit' ? (
          <Editor
            height="100%"
            defaultLanguage="markdown"
            value={content}
            onChange={handleEditorChange}
            onMount={handleEditorDidMount}
            theme="markdown-dark"
            beforeMount={(monaco) => {
              monaco.editor.defineTheme('markdown-dark', {
                base: 'vs-dark',
                inherit: true,
                rules: [
                  { token: 'keyword', foreground: '7c8aff' },
                  { token: 'comment', foreground: '606070' },
                  { token: 'string', foreground: '50c878' },
                  { token: 'emphasis', foreground: 'c084fc', fontStyle: 'italic' },
                  { token: 'strong', foreground: 'e0e0e0', fontStyle: 'bold' },
                ],
                colors: {
                  'editor.background': '#0d0d1a',
                  'editor.foreground': '#e0e0e0',
                  'editor.lineHighlightBackground': '#16162a',
                  'editor.selectionBackground': '#7c8aff33',
                  'editorCursor.foreground': '#7c8aff',
                  'editorLineNumber.foreground': '#606070',
                  'editorLineNumber.activeForeground': '#a0a0b0',
                  'editor.inactiveSelectionBackground': '#7c8aff1a',
                  'editorWidget.background': '#16162a',
                  'editorWidget.border': '#ffffff14',
                  'input.background': '#1a1a2e',
                  'input.border': '#ffffff14',
                }
              })
            }}
            options={{
              minimap: { enabled: false },
              wordWrap: 'on',
              lineNumbers: 'on',
              renderWhitespace: 'none',
              scrollBeyondLastLine: false,
              fontSize: 13,
              fontFamily: "'Menlo', 'Monaco', 'Courier New', monospace",
              padding: { top: 8, bottom: 8 },
              overviewRulerBorder: false,
              hideCursorInOverviewRuler: true,
              scrollbar: {
                verticalScrollbarSize: 8,
                horizontalScrollbarSize: 8
              }
            }}
          />
        ) : (
          <div
            className="markdown-preview"
            dangerouslySetInnerHTML={{ __html: renderPreview() }}
          />
        )}
      </div>
    </div>
  )
}
