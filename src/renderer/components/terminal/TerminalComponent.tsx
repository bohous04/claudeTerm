import { useEffect, useRef, useCallback } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { useTerminalStore } from '../../stores/terminal-store'
import { useWorktreeStore } from '../../stores/worktree-store'
import chimeUrl from '../../assets/chime.mp3'
import '@xterm/xterm/css/xterm.css'
import './TerminalComponent.css'

let chimeAudio: HTMLAudioElement | null = null
function playChime() {
  if (!chimeAudio) {
    chimeAudio = new Audio(chimeUrl)
    chimeAudio.volume = 0.5
  }
  chimeAudio.currentTime = 0
  chimeAudio.play().catch(() => {})
}

function tryPlayChime() {
  window.api.config.get('soundOnComplete').then((enabled) => {
    if (enabled) playChime()
  })
}

interface TerminalComponentProps {
  id: string
  isVisible: boolean
  cwd?: string
  containerId?: string
  containerCwd?: string
  containerMode?: boolean
}

export function TerminalComponent({ id, isVisible, cwd, containerId, containerCwd, containerMode }: TerminalComponentProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const resizeObserverRef = useRef<ResizeObserver | null>(null)
  const initializedRef = useRef(false)
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const unsubCCDoneRef = useRef<(() => void) | null>(null)
  const unsubDataRef = useRef<(() => void) | null>(null)
  const chimedRef = useRef(false)
  const setStatus = useTerminalStore((s) => s.setStatus)

  const handleData = useCallback(
    (termId: string, data: string) => {
      if (termId === id && terminalRef.current) {
        terminalRef.current.write(data)

        // Once done, stay done until the user explicitly starts something new
        // (Enter in the user-input handler below). Prevents stray output —
        // e.g. TUI redraws triggered by xterm focus-tracking on window blur —
        // from flipping the indicator back to 'working'.
        if (useTerminalStore.getState().statuses[id] === 'done') return

        setStatus(id, 'working')
        if (idleTimerRef.current) clearTimeout(idleTimerRef.current)
        idleTimerRef.current = setTimeout(() => {
          setStatus(id, 'done')
          // Chime once per user-input cycle when CC goes idle
          if (!chimedRef.current) {
            const hasCC = useWorktreeStore.getState().ccSessions.some(s => s.terminalId === id)
            if (hasCC) {
              chimedRef.current = true
              tryPlayChime()
            }
          }
        }, 2000)
      }
    },
    [id, setStatus]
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
          background: '#1a1a1a',
          foreground: '#d4d4d4',
          cursor: '#e8a048',
          cursorAccent: '#1a1a1a',
          selectionBackground: 'rgba(232, 160, 72, 0.25)',
          black: '#262626',
          red: '#d9534f',
          green: '#5cb85c',
          yellow: '#e8a048',
          blue: '#6b9fd4',
          magenta: '#b08cd8',
          cyan: '#5bc0be',
          white: '#d4d4d4',
          brightBlack: '#666666',
          brightRed: '#e87572',
          brightGreen: '#7cc87c',
          brightYellow: '#f0b868',
          brightBlue: '#8bb8e0',
          brightMagenta: '#c8a8e8',
          brightCyan: '#7ed4d2',
          brightWhite: '#f0f0f0'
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
      terminal.focus()

      // Show environment banner
      if (containerMode) {
        terminal.writeln('\x1b[42;30m  CONTAINER  \x1b[0m Running inside dev container \x1b[2m(isolated environment)\x1b[0m')
        terminal.writeln('')
      }

      const { cols, rows } = terminal
      window.api.terminal.create(id, cols, rows, cwd, containerId, containerCwd)

      terminal.onData((data) => {
        window.api.terminal.write(id, data)
        // Only act on a real Enter keypress — not mouse events, and not
        // xterm-generated escape sequences (e.g. focus-tracking \x1b[O on
        // window blur) which would otherwise knock us out of 'done'.
        if (data === '\r' || data === '\n') {
          chimedRef.current = false
          if (useTerminalStore.getState().statuses[id] === 'done') {
            setStatus(id, 'idle')
          }
        }
      })

      terminal.onResize(({ cols, rows }) => {
        window.api.terminal.resize(id, cols, rows)
      })

      unsubDataRef.current = window.api.terminal.onData(handleData)

      // Play chime instantly when Claude Code finishes a task (via Stop hook OSC)
      unsubCCDoneRef.current = window.api.terminal.onCCDone((termId) => {
        if (termId === id && !chimedRef.current) {
          chimedRef.current = true
          setStatus(id, 'done')
          tryPlayChime()
        }
      })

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
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current)
      unsubCCDoneRef.current?.()
      unsubDataRef.current?.()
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
