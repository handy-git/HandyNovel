export type PanelLayout = {
  chapters: number
  editor: number
  memory: number
}

export type PanelKey = keyof PanelLayout
export type PanelVisibility = Record<PanelKey, boolean>

export const defaultPanelLayout: PanelLayout = {
  chapters: 20,
  editor: 40,
  memory: 40,
}

export const defaultPanelVisibility: PanelVisibility = {
  chapters: true,
  editor: true,
  memory: true,
}

const panelLayoutStorageKey = "handy-novel-panel-layout"

export function readSavedPanelLayout(): PanelLayout | null {
  if (typeof window === "undefined") {
    return null
  }
  try {
    const raw = window.localStorage.getItem(panelLayoutStorageKey)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as Partial<PanelLayout>
    if (
      typeof parsed.chapters !== "number" ||
      typeof parsed.editor !== "number" ||
      typeof parsed.memory !== "number"
    ) {
      return null
    }
    return {
      chapters: parsed.chapters,
      editor: parsed.editor,
      memory: parsed.memory,
    }
  } catch {
    return null
  }
}

export function savePanelLayout(layout: PanelLayout) {
  try {
    window.localStorage.setItem(panelLayoutStorageKey, JSON.stringify(layout))
  } catch {
    // 本地布局记忆失败不影响核心写作流程。
  }
}

export function normalizePanelLayout(
  layout: PanelLayout,
  visibility: PanelVisibility
): PanelLayout {
  const { chapters, editor, memory } = visibility
  if (!chapters && editor && memory) {
    return { chapters: 0, editor: 50, memory: 50 }
  }
  if (chapters && !editor && memory) {
    return { chapters: 20, editor: 0, memory: 80 }
  }
  if (chapters && editor && !memory) {
    return { chapters: 20, editor: 80, memory: 0 }
  }
  if (chapters && editor && memory) {
    const remaining = 80
    const editorRatio = layout.editor / (layout.editor + layout.memory) || 0.5
    return {
      chapters: 20,
      editor: Math.round(remaining * editorRatio),
      memory: Math.round(remaining * (1 - editorRatio)),
    }
  }

  const visibleKeys = (Object.keys(visibility) as PanelKey[]).filter(
    (key) => visibility[key]
  )
  if (visibleKeys.length === 0) {
    return defaultPanelLayout
  }
  const each = Math.round(100 / visibleKeys.length)
  const nextLayout: PanelLayout = { chapters: 0, editor: 0, memory: 0 }
  visibleKeys.forEach((key, index) => {
    nextLayout[key] =
      index === visibleKeys.length - 1
        ? 100 - each * (visibleKeys.length - 1)
        : each
  })
  return nextLayout
}

export function areAllPanelsVisible(visibility: PanelVisibility) {
  return visibility.chapters && visibility.editor && visibility.memory
}
