import { useEffect, useRef, useCallback } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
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
  const resizeObserverRef = useRef<ResizeObserver | null>(null)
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

    const container = containerRef.current

    // Wait for the container to have actual dimensions before initializing xterm
    const pollInterval = setInterval(() => {
      if (initializedRef.current) {
        clearInterval(pollInterval)
        return
      }
      const rect = container.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        clearInterval(pollInterval)
        initializedRef.current = true
        setup(container)
      }
    }, 50)

    function setup(el: HTMLDivElement) {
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
        scrollback: 10000
      })

      const fitAddon = new FitAddon()
      terminal.loadAddon(fitAddon)
      terminal.open(el)
      fitAddon.fit()

      const { cols, rows } = terminal
      window.api.terminal.create(id, cols, rows, cwd)

      terminal.onData((data) => {
        window.api.terminal.write(id, data)
      })

      terminal.onResize(({ cols, rows }) => {
        window.api.terminal.resize(id, cols, rows)
      })

      window.api.terminal.onData(handleData)

      // Windows clipboard fix
      if (window.api.window.platform === 'win32') {
        terminal.attachCustomKeyEventHandler((event) => {
          if (event.type === 'keydown' && event.ctrlKey && event.key === 'v') {
            event.preventDefault()
            window.api.clipboard.readText().then((text) => {
              if (text) window.api.terminal.write(id, text)
            })
            return false
          }
          return true
        })
      }

      const observer = new ResizeObserver(() => {
        requestAnimationFrame(() => {
          if (el.offsetWidth > 0 && el.offsetHeight > 0) {
            try { fitAddon.fit() } catch { /* ignore */ }
          }
        })
      })
      observer.observe(el)

      terminalRef.current = terminal
      fitAddonRef.current = fitAddon
      resizeObserverRef.current = observer
    }

    return () => {
      clearInterval(pollInterval)
      if (terminalRef.current) {
        resizeObserverRef.current?.disconnect()
        window.api.terminal.destroy(id)
        terminalRef.current.dispose()
        terminalRef.current = null
        fitAddonRef.current = null
      }
    }
  }, [id, handleData, cwd])

  useEffect(() => {
    if (isVisible && terminalRef.current && containerRef.current) {
      requestAnimationFrame(() => {
        if (containerRef.current && containerRef.current.offsetWidth > 0) {
          try { fitAddonRef.current?.fit() } catch { /* ignore */ }
        }
        terminalRef.current?.focus()
      })
    }
  }, [isVisible])

  return <div ref={containerRef} className="terminal-container" />
}
