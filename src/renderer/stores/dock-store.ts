import { create } from 'zustand'
import { Model, Actions } from 'flexlayout-react'

let editorCounter = 0

function generateEditorId(): string {
  editorCounter += 1
  return `editor-${editorCounter}`
}

interface DockState {
  model: Model | null
  setModel: (model: Model) => void
  openMarkdownFile: (filePath: string) => void
}

export const useDockStore = create<DockState>((set, get) => ({
  model: null,

  setModel: (model) => set({ model }),

  openMarkdownFile: (filePath) => {
    const { model } = get()
    if (!model) return

    const fileName = filePath.split('/').pop() || filePath
    const editorId = generateEditorId()

    // Find the first tabset to add the tab to
    const rootChildren = model.getRoot().getChildren()
    if (rootChildren.length === 0) return

    model.doAction(
      Actions.addNode(
        {
          type: 'tab',
          name: fileName,
          component: 'markdown',
          config: { filePath, editorId }
        },
        rootChildren[0].getId(),
        0,
        -1
      )
    )
  }
}))
