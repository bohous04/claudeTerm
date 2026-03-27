import { useCallback, useRef, useEffect } from 'react'
import {
  Layout,
  Model,
  TabNode,
  Action,
  Actions,
  IJsonModel,
  ITabSetRenderValues
} from 'flexlayout-react'
import 'flexlayout-react/style/dark.css'
import { TerminalComponent } from '../terminal/TerminalComponent'
import { MarkdownEditor } from '../editor/MarkdownEditor'
import { useTerminalStore } from '../../stores/terminal-store'
import { useProjectStore } from '../../stores/project-store'
import { useDockStore } from '../../stores/dock-store'
import './DockLayout.css'

let terminalCounter = 0

function generateTerminalId(): string {
  terminalCounter += 1
  return `term-${terminalCounter}`
}

function getShellName(): string {
  const platform = window.api.window.platform
  if (platform === 'win32') return 'PowerShell'
  if (platform === 'darwin') return 'zsh'
  return 'bash'
}

const defaultLayout: IJsonModel = {
  global: {
    tabEnableClose: true,
    tabSetEnableMaximize: true,
    tabSetMinWidth: 100,
    tabSetMinHeight: 100,
    splitterSize: 4,
    tabSetHeaderHeight: 0,
    tabSetTabStripHeight: 36
  },
  borders: [],
  layout: {
    type: 'row',
    weight: 100,
    children: [
      {
        type: 'tabset',
        weight: 100,
        children: [
          {
            type: 'tab',
            name: 'Terminal',
            component: 'terminal',
            config: { terminalId: 'term-1' }
          }
        ]
      }
    ]
  }
}

export function DockLayout() {
  const modelRef = useRef(Model.fromJson(defaultLayout))
  const addSession = useTerminalStore((s) => s.addSession)
  const removeSession = useTerminalStore((s) => s.removeSession)
  const setDockModel = useDockStore((s) => s.setModel)
  const currentProjectPath = useProjectStore((s) => s.currentProjectPath)

  const initializedRef = useRef(false)
  if (!initializedRef.current) {
    initializedRef.current = true
    terminalCounter = 1
    addSession('term-1', 'Terminal')
  }

  // Register the model with the dock store so other components can add tabs
  useEffect(() => {
    setDockModel(modelRef.current)
  }, [setDockModel])

  const factory = useCallback((node: TabNode) => {
    const component = node.getComponent()
    const config = node.getConfig()

    if (component === 'terminal') {
      return (
        <TerminalComponent
          id={config.terminalId}
          isVisible={node.isVisible()}
          cwd={config.cwd || currentProjectPath || undefined}
        />
      )
    }

    if (component === 'markdown') {
      return (
        <MarkdownEditor
          id={config.editorId}
          filePath={config.filePath}
          isVisible={node.isVisible()}
        />
      )
    }

    return <div>Unknown component: {component}</div>
  }, [currentProjectPath])

  const handleAction = useCallback(
    (action: Action) => {
      if (action.type === Actions.DELETE_TAB) {
        const node = modelRef.current.getNodeById(action.data.node)
        if (node instanceof TabNode) {
          const config = node.getConfig()
          if (config?.terminalId) {
            removeSession(config.terminalId)
          }
        }
      }
      return action
    },
    [removeSession]
  )

  const handleAddTerminal = useCallback(() => {
    const id = generateTerminalId()
    const shellName = getShellName()
    const name = terminalCounter === 1 ? shellName : `${shellName} ${terminalCounter}`
    addSession(id, name)

    modelRef.current.doAction(
      Actions.addNode(
        {
          type: 'tab',
          name,
          component: 'terminal',
          config: { terminalId: id, cwd: currentProjectPath || undefined }
        },
        modelRef.current.getRoot().getChildren()[0].getId(),
        0,
        -1
      )
    )
  }, [addSession, currentProjectPath])

  const onRenderTabSet = useCallback(
    (node: TabNode | { getId: () => string }, renderValues: ITabSetRenderValues) => {
      renderValues.stickyButtons.push(
        <button
          key="add"
          className="flexlayout__tab_toolbar_button"
          title="New terminal"
          onClick={handleAddTerminal}
        >
          +
        </button>
      )
    },
    [handleAddTerminal]
  )

  return (
    <div className="dock-layout">
      <Layout
        model={modelRef.current}
        factory={factory}
        onAction={handleAction}
        onRenderTabSet={onRenderTabSet}
        realtimeResize
      />
    </div>
  )
}
