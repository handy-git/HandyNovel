"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { GroupImperativeHandle } from "react-resizable-panels"

import type { SettingsTab } from "@/components/novel-workbench/settings-panel"
import type { MainTab } from "@/components/novel-workbench/novel-workbench-view"
import {
  areAllPanelsVisible,
  defaultPanelLayout,
  defaultPanelVisibility,
  normalizePanelLayout,
  readSavedPanelLayout,
  savePanelLayout,
  type PanelLayout,
  type PanelVisibility,
} from "@/components/novel-workbench/workbench-layout"
import type { WorkspaceUiSettings } from "@/lib/app-settings"
import type { NovelProject } from "@/lib/novel"

export function useWorkbenchUiState(project: NovelProject | null) {
  const [mainTab, setMainTab] = useState<MainTab>("ai")
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("models")
  const [isMainNavExpanded, setIsMainNavExpanded] = useState(true)
  const [selectedCharacterId, setSelectedCharacterId] = useState("")
  const [selectedChapterIds, setSelectedChapterIds] = useState<string[]>([])
  const [panelVisibility, setPanelVisibility] = useState<PanelVisibility>(
    defaultPanelVisibility
  )
  const [panelLayout, setPanelLayout] = useState<PanelLayout>(
    () => readSavedPanelLayout() ?? defaultPanelLayout
  )
  const panelGroupRef = useRef<GroupImperativeHandle | null>(null)

  const applyPanelLayout = useCallback((layout: PanelLayout) => {
    window.requestAnimationFrame(() => {
      panelGroupRef.current?.setLayout(layout)
    })
  }, [])
  const applyWorkspaceUi = useCallback(
    (ui: WorkspaceUiSettings) => {
      setPanelVisibility(ui.panelVisibility)
      setIsMainNavExpanded(ui.mainNavExpanded)
      applyPanelLayout(normalizePanelLayout(panelLayout, ui.panelVisibility))
    },
    [applyPanelLayout, panelLayout]
  )
  const rememberPanelLayout = useCallback(
    (layout: Record<string, number>) => {
      if (!areAllPanelsVisible(panelVisibility)) {
        return
      }
      const nextLayout = {
        chapters: Math.round(layout.chapters ?? defaultPanelLayout.chapters),
        editor: Math.round(layout.editor ?? defaultPanelLayout.editor),
        memory: Math.round(layout.memory ?? defaultPanelLayout.memory),
      }
      setPanelLayout(nextLayout)
      savePanelLayout(nextLayout)
    },
    [panelVisibility]
  )
  const visibleSelectedChapterIds = useMemo(() => {
    if (!project) {
      return []
    }
    const chapterIds = new Set(project.chapters.map((chapter) => chapter.id))
    return selectedChapterIds.filter((chapterId) => chapterIds.has(chapterId))
  }, [project, selectedChapterIds])

  useEffect(() => {
    applyPanelLayout(normalizePanelLayout(panelLayout, defaultPanelVisibility))
  }, [applyPanelLayout, panelLayout])

  return {
    mainTab,
    setMainTab,
    settingsTab,
    setSettingsTab,
    isMainNavExpanded,
    setIsMainNavExpanded,
    selectedCharacterId,
    setSelectedCharacterId,
    selectedChapterIds,
    setSelectedChapterIds,
    visibleSelectedChapterIds,
    panelVisibility,
    setPanelVisibility,
    panelLayout,
    panelGroupRef,
    applyPanelLayout,
    applyWorkspaceUi,
    rememberPanelLayout,
  }
}
