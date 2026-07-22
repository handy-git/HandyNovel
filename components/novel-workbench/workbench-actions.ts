import { saveAs } from "file-saver"
import type { Dispatch, SetStateAction } from "react"
import { toast } from "sonner"

import type { MainTab } from "@/components/novel-workbench/novel-workbench-view"
import {
  normalizePanelLayout,
  type PanelKey,
  type PanelLayout,
  type PanelVisibility,
} from "@/components/novel-workbench/workbench-layout"
import type {
  AppSettings,
  WebDAVSyncState,
  WorkspaceSettings,
  WorkspaceUiSettings,
} from "@/lib/app-settings"
import { buildExportText, type NovelProject } from "@/lib/novel"
import { useNovelStore } from "@/lib/novel-store"
import type { ProjectSummary } from "@/lib/workspace"

type WorkbenchActionOptions = {
  project: NovelProject | null
  desktopApi: Window["novelDesktop"]
  mainTab: MainTab
  isMainNavExpanded: boolean
  isWriting: boolean
  activeChapterId: string
  panelVisibility: PanelVisibility
  panelLayout: PanelLayout
  workspaceSettings: WorkspaceSettings
  setMainTab: (tab: MainTab) => void
  setIsMainNavExpanded: (expanded: boolean) => void
  setPanelVisibility: (visibility: PanelVisibility) => void
  setSettings: Dispatch<SetStateAction<AppSettings>>
  setWorkspaceSettings: (settings: WorkspaceSettings) => void
  updateProject: (patch: Partial<NovelProject>) => void
  resetStoredProject: () => void
  leaveWorkspace: () => void
  setProjectSummaries: (projects: ProjectSummary[]) => void
  saveWorkspaceSettings: (
    settings?: WorkspaceSettings,
    showToast?: boolean
  ) => Promise<void>
  saveSettingsLater: (settings: AppSettings) => void
  saveDraftLater: (project: NovelProject) => void
  saveChapterDraft: (chapterId: string) => Promise<boolean>
  saveAllDrafts: () => Promise<boolean>
  applyPanelLayout: (layout: PanelLayout) => void
}

export function createWorkbenchActions(options: WorkbenchActionOptions) {
  return {
    exportTxt: () => exportTxt(options.project),
    openProjectWorkspace: () => openProjectWorkspace(options),
    handleBack: () => handleBack(options),
    toggleMainNav: () => toggleMainNav(options),
    showTab: (tab: MainTab) => showTab(options, tab),
    updateSettings: (settings: AppSettings) =>
      updateSettings(options, settings),
    updateWebDAVSyncState: (syncState: WebDAVSyncState) =>
      updateWebDAVSyncState(options, syncState),
    updateWorkspaceSettings: (settings: WorkspaceSettings) =>
      updateWorkspaceSettings(options, settings),
    selectChapter: (chapterId: string) => selectChapter(options, chapterId),
    togglePanel: (panel: PanelKey) => togglePanel(options, panel),
  }
}

function exportTxt(project: NovelProject | null) {
  if (!project) {
    return
  }
  const text = buildExportText(project)
  if (!text.trim()) {
    toast("还没有续写内容")
    return
  }
  saveAs(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
    `${project.name}-续写.txt`
  )
  toast.success("TXT 已导出")
}

async function openProjectWorkspace(options: WorkbenchActionOptions) {
  if (!options.desktopApi || !options.project?.workspacePath) {
    toast.error("只能在桌面 App 中打开目录")
    return
  }
  if (!(await options.desktopApi.openPath(options.project.workspacePath))) {
    toast.error("目录打开失败")
  }
}

async function handleBack(options: WorkbenchActionOptions) {
  if (options.mainTab === "settings" || options.mainTab === "analysis") {
    options.setMainTab("ai")
    return
  }
  if (options.isWriting) {
    toast("续写任务尚未完成，请先保存或放弃候选稿")
    return
  }
  if (!(await options.saveAllDrafts())) {
    return
  }
  options.resetStoredProject()
  options.leaveWorkspace()
  options.setProjectSummaries([])
  toast("已返回项目列表")
}

function toggleMainNav(options: WorkbenchActionOptions) {
  const expanded = !options.isMainNavExpanded
  options.setIsMainNavExpanded(expanded)
  updateWorkspaceUi(options, {
    ...options.workspaceSettings.ui,
    mainNavExpanded: expanded,
  })
  if (!expanded && !["ai", "characters"].includes(options.mainTab)) {
    options.setMainTab("ai")
  }
}

function showTab(options: WorkbenchActionOptions, tab: MainTab) {
  options.setMainTab(tab)
  const visibility: PanelVisibility = {
    chapters: false,
    editor: false,
    memory: true,
  }
  options.setPanelVisibility(visibility)
  updateWorkspaceUi(options, {
    ...options.workspaceSettings.ui,
    panelVisibility: visibility,
  })
  options.applyPanelLayout(
    normalizePanelLayout(options.panelLayout, visibility)
  )
}

function updateSettings(
  options: WorkbenchActionOptions,
  settings: AppSettings
) {
  options.setSettings(settings)
  options.saveSettingsLater(settings)
}

function updateWebDAVSyncState(
  options: WorkbenchActionOptions,
  syncState: WebDAVSyncState
) {
  options.setSettings((current) => {
    const next = { ...current, webdavSync: syncState }
    options.saveSettingsLater(next)
    return next
  })
}

function updateWorkspaceSettings(
  options: WorkbenchActionOptions,
  settings: WorkspaceSettings
) {
  options.setWorkspaceSettings(settings)
  void options.saveWorkspaceSettings(settings, false)
}

function updateWorkspaceUi(
  options: WorkbenchActionOptions,
  ui: WorkspaceUiSettings
) {
  updateWorkspaceSettings(options, { ...options.workspaceSettings, ui })
}

async function selectChapter(
  options: WorkbenchActionOptions,
  chapterId: string
) {
  if (options.isWriting) {
    toast("续写任务尚未完成，暂时不能切换章节")
    return
  }
  if (
    options.activeChapterId &&
    !(await options.saveChapterDraft(options.activeChapterId))
  ) {
    return
  }
  const activeChapterId = options.activeChapterId === chapterId ? "" : chapterId
  options.setMainTab("ai")
  options.updateProject({ activeChapterId })
  void options.saveWorkspaceSettings(
    {
      ...options.workspaceSettings,
      ui: { ...options.workspaceSettings.ui, activeChapterId },
    },
    false
  )
  const project = useNovelStore.getState().project
  if (project) {
    options.saveDraftLater({
      ...project,
      activeChapterId,
      updatedAt: new Date().toISOString(),
    })
  }
}

function togglePanel(options: WorkbenchActionOptions, panel: PanelKey) {
  const visibility = {
    ...options.panelVisibility,
    [panel]: !options.panelVisibility[panel],
  }
  if (!Object.values(visibility).some(Boolean)) {
    toast("至少保留一个栏目")
    return
  }
  options.setPanelVisibility(visibility)
  updateWorkspaceUi(options, {
    ...options.workspaceSettings.ui,
    panelVisibility: visibility,
  })
  options.applyPanelLayout(
    normalizePanelLayout(options.panelLayout, visibility)
  )
}
