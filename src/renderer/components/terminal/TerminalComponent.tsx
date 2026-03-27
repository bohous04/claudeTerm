import { useEffect, useRef, useCallback } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import '@xterm/xterm/css/xterm.css'
import './TerminalComponent.css'

interface TerminalComponentProps {
  id: string
  isVisible: boolean
  cwd?: string
}

export function TerminalComponent({ id, isVisible, cwd }: TerminalComponentProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const initializedRef = useRef(false)

  const handleData = useCallback(
    (termId: string, data: string) => {
      if (termId === id && terminalRef.current) {
        terminalRef.current.write(data)
      }
    },
    [id]
  )

  useEffect(() => {
    if (!containerRef.current || initializedRef.current) return
    initializedRef.current = true

    const terminal = new Terminal({
      theme: {
        background: '#0d0d1a',
        foreground: '#e0e0e0',
        cursor: '#7c8aff',
        cursorAccent: '#0d0d1a',
        selectionBackground: 'rgba(124, 138, 255, 0.3)',
        black: '#1a1a2e',
        red: '#ff6b9d',
        green: '#50c878',
        yellow: '#f0a050',
        blue: '#7c8aff',
        magenta: '#c084fc',
        cyan: '#4ecdc4',
        white: '#e0e0e0',
        brightBlack: '#606070',
        brightRed: '#ff8fab',
        brightGreen: '#6ee7a0',
        brightYellow: '#f5c06e',
        brightBlue: '#99a5ff',
        brightMagenta: '#d4a5ff',
        brightCyan: '#7eddd6',
        brightWhite: '#ffffff'
      },
      fontFamily: "'Menlo', 'Monaco', 'Courier New', monospace",
      fontSize: 13,
      lineHeight: 1.2,
      cursorBlink: true,
      cursorStyle: 'block',
      scrollback: 10000,
      allowProposedApi: true
    })

    const fitAddon = new FitAddon()
    terminal.loadAddon(fitAddon)
    terminal.open(containerRef.current)

    try {
      const webglAddon = new WebglAddon()
      webglAddon.onContextLoss(() => {
        webglAddon.dispose()
      })
      terminal.loadAddon(webglAddon)
    } catch {
      // WebGL not available, fall back to canvas renderer
    }

    try {
      fitAddon.fit()
    } catch {
      // Container may not have dimensions yet
    }

    const { cols, rows } = terminal
    window.api.terminal.create(id, cols, rows, cwd)

    terminal.onData((data) => {
      window.api.terminal.write(id, data)
    })

    terminal.onResize(({ cols, rows }) => {
      window.api.terminal.resize(id, cols, rows)
    })

    window.api.terminal.onData(handleData)

    // Windows clipboard fix — intercept Ctrl+V
    if (window.api.window.platform === 'win32') {
      terminal.attachCustomKeyEventHandler((event) => {
        if (event.type === 'keydown' && event.ctrlKey && event.key === 'v') {
          event.preventDefault()
          window.api.clipboard.readText().then((text) => {
            if (text) {
              window.api.terminal.write(id, text)
            }
          })
          return false
        }
        return true
      })
    }

    const resizeObserver = new ResizeObserver(() => {
      requestAnimationFrame(() => {
        try { fitAddon.fit() } catch { /* ignore */ }
      })
    })
    resizeObserver.observe(containerRef.current)

    terminalRef.current = terminal
    fitAddonRef.current = fitAddon

    return () => {
      resizeObserver.disconnect()
      window.api.terminal.destroy(id)
      terminal.dispose()
    }
  }, [id, handleData])

  useEffect(() => {
    if (isVisible && terminalRef.current) {
      requestAnimationFrame(() => {
        fitAddonRef.current?.fit()
        terminalRef.current?.focus()
      })
    }
  }, [isVisible])

  return <div ref={containerRef} className="terminal-container" />
}
