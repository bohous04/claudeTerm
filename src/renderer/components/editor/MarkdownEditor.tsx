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
                  { token: 'keyword', foreground: 'e8a048' },
                  { token: 'comment', foreground: '666666' },
                  { token: 'string', foreground: '5cb85c' },
                  { token: 'emphasis', foreground: 'b08cd8', fontStyle: 'italic' },
                  { token: 'strong', foreground: 'd4d4d4', fontStyle: 'bold' },
                ],
                colors: {
                  'editor.background': '#1a1a1a',
                  'editor.foreground': '#d4d4d4',
                  'editor.lineHighlightBackground': '#212121',
                  'editor.selectionBackground': '#e8a04833',
                  'editorCursor.foreground': '#e8a048',
                  'editorLineNumber.foreground': '#666666',
                  'editorLineNumber.activeForeground': '#999999',
                  'editor.inactiveSelectionBackground': '#e8a0481a',
                  'editorWidget.background': '#212121',
                  'editorWidget.border': '#ffffff14',
                  'input.background': '#262626',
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
