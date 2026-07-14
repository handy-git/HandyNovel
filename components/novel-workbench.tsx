"use client"

import { useMemo } from "react"
import { useDebouncedCallback } from "use-debounce"

import type { NovelProject } from "@/lib/novel"
import { useNovelStore } from "@/lib/novel-store"
import type { AppSettings, WorkspaceSettings } from "@/lib/app-settings"
import { defaultPrompts, defaultTemperatures } from "@/lib/constants/prompts"
import { useWorkbenchSettings } from "@/components/novel-workbench/use-workbench-settings"
import { useProjectStorage } from "@/components/novel-workbench/use-project-storage"
import { useChapterMutations } from "@/components/novel-workbench/use-chapter-mutations"
import { useModelStatsActions } from "@/components/novel-workbench/use-model-stats-actions"
import { useProjectEditor } from "@/components/novel-workbench/use-project-editor"
import {
  useTxtImport,
  useWorkspaceSession,
} from "@/components/novel-workbench/use-workspace-session"
import { useWorkbenchAiRuntime } from "@/components/novel-workbench/use-workbench-ai-runtime"
import { useWorkbenchUiState } from "@/components/novel-workbench/use-workbench-ui-state"
import { createWorkbenchActions } from "@/components/novel-workbench/workbench-actions"
import { NovelWorkbenchView } from "@/components/novel-workbench/novel-workbench-view"
import { defaultPanelVisibility } from "@/components/novel-workbench/workbench-layout"
import { buildWorkbenchViewProps } from "@/components/novel-workbench/build-workbench-view-props"

const defaultSettings: AppSettings = {
  providers: [
    {
      id: "默认模型",
      name: "默认 OpenAI",
      apiKey: "",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
      enabled: true,
    },
  ],
  sceneProviderIds: {
    factExtract: "默认模型",
    plotAnalyze: "默认模型",
    timelineAnalyze: "默认模型",
    characterAnalyze: "默认模型",
    settingAnalyze: "默认模型",
    styleAnalyze: "默认模型",
    continuePlan: "默认模型",
    continueDraft: "默认模型",
    continueReview: "默认模型",
    continueRevise: "默认模型",
    formatCleanup: "默认模型",
  },
  prompts: defaultPrompts,
  recentChapterCount: 3,
  targetWords: 3000,
  factExtractChapterCount: 50,
  factExtractConcurrency: 3,
  analyzeRetryDelaySeconds: 10,
  webdav: {
    enabled: true,
    url: "",
    username: "",
    password: "",
  },
  webdavSync: {
    lastSyncTime: 0,
    lastSyncStatus: "idle",
    lastSyncMessage: "",
  },
}

const defaultWorkspaceSettings: WorkspaceSettings = {
  prompts: defaultSettings.prompts,
  temperatures: defaultTemperatures,
  recentChapterCount: defaultSettings.recentChapterCount,
  targetWords: defaultSettings.targetWords,
  factExtractChapterCount: defaultSettings.factExtractChapterCount,
  factExtractConcurrency: defaultSettings.factExtractConcurrency,
  analyzeRetryDelaySeconds: defaultSettings.analyzeRetryDelaySeconds,
  focusCharacterIds: [],
  upload: {
    url: "",
    apiKey: "",
  },
  ui: {
    panelVisibility: defaultPanelVisibility,
    mainNavExpanded: false,
    chapterOrder: "asc",
    showChapterTitle: true,
    activeChapterId: "",
  },
}

export function NovelWorkbench() {
  const project = useNovelStore((state) => state.project)
  const setProject = useNovelStore((state) => state.setProject)
  const updateProject = useNovelStore((state) => state.updateProject)
  const resetStoredProject = useNovelStore((state) => state.resetProject)
  const ui = useWorkbenchUiState(project)
  const storage = useProjectStorage({
    setProject,
    onProjectOpened: () => ui.setMainTab("ai"),
  })
  const configuration = useWorkbenchSettings({
    defaultSettings,
    defaultWorkspaceSettings,
    onWorkspaceUi: ui.applyWorkspaceUi,
  })
  const modelActions = useModelStatsActions({
    settings: configuration.settings,
    setModelStats: configuration.setModelStats,
  })
  const ai = useWorkbenchAiRuntime({
    project,
    settings: configuration.settings,
    workspaceSettings: configuration.workspaceSettings,
    setProject,
    saveProject: storage.saveProject,
    saveWorkspaceSettings: configuration.saveWorkspaceSettings,
    recordModelStats: modelActions.recordModelStats,
  })
  const workspace = useWorkspaceSession({
    resetProject: resetStoredProject,
    setProjectSummaries: storage.setProjectSummaries,
    loadProjectSummaries: storage.loadProjectSummaries,
    loadProject: storage.loadProject,
    loadSettings: configuration.loadSettings,
    loadModelStats: configuration.loadModelStats,
    loadWorkspaceSettings: configuration.loadWorkspaceSettings,
  })
  const importTxtFromWorkspace = useTxtImport({
    projectSummaries: storage.projectSummaries,
    desktopApi: workspace.desktopApi,
    workspacePath: workspace.workspaceState?.workspacePath,
    workspaceReady: workspace.workspaceReady,
    setProject,
    loadProjectSummaries: storage.loadProjectSummaries,
    onImported: () => ui.setMainTab("ai"),
  })
  const mutations = useChapterMutations({
    project,
    workspaceSettings: configuration.workspaceSettings,
    isWriting: ai.isWriting,
    isAnalyzing: ai.isAnalyzing,
    updateProject,
    saveProject: storage.saveProject,
    onDeleted: (deletedIds) =>
      ui.setSelectedChapterIds((current) =>
        current.filter((chapterId) => !deletedIds.has(chapterId))
      ),
  })
  const activeChapterId = useMemo(
    () => getActiveChapterId(project, configuration.workspaceSettings),
    [project, configuration.workspaceSettings]
  )
  const activeChapter = useMemo(
    () => project?.chapters.find((chapter) => chapter.id === activeChapterId),
    [activeChapterId, project]
  )
  const selectedCharacter = useMemo(
    () =>
      project?.memory.characters.find(
        (character) => character.id === ui.selectedCharacterId
      ) ?? project?.memory.characters[0],
    [project, ui.selectedCharacterId]
  )
  const saveDraftLater = useDebouncedCallback((next: NovelProject) => {
    void storage.saveProject(next, false)
  }, 800)
  const saveSettingsLater = useDebouncedCallback((next: AppSettings) => {
    void configuration.saveSettings(next, false)
  }, 800)
  const editor = useProjectEditor({
    project,
    updateProject,
    queueSave: saveDraftLater,
    saveProject: (next) => storage.saveProject(next, false, true),
    cancelQueuedSave: saveDraftLater.cancel,
  })
  const actions = createWorkbenchActions({
    project,
    desktopApi: workspace.desktopApi,
    mainTab: ui.mainTab,
    isMainNavExpanded: ui.isMainNavExpanded,
    isWriting: ai.isWriting,
    activeChapterId,
    panelVisibility: ui.panelVisibility,
    panelLayout: ui.panelLayout,
    workspaceSettings: configuration.workspaceSettings,
    setMainTab: ui.setMainTab,
    setIsMainNavExpanded: ui.setIsMainNavExpanded,
    setPanelVisibility: ui.setPanelVisibility,
    setSettings: configuration.setSettings,
    setWorkspaceSettings: configuration.setWorkspaceSettings,
    updateProject,
    resetStoredProject,
    leaveWorkspace: workspace.leaveWorkspace,
    setProjectSummaries: storage.setProjectSummaries,
    saveWorkspaceSettings: configuration.saveWorkspaceSettings,
    saveSettingsLater,
    saveDraftLater,
    saveChapterDraft: editor.saveChapterDraft,
    saveAllDrafts: editor.saveAllDrafts,
    applyPanelLayout: ui.applyPanelLayout,
  })

  return (
    <NovelWorkbenchView
      {...buildWorkbenchViewProps({
        project,
        activeChapterId,
        activeChapter,
        selectedCharacter,
        ui,
        ai,
        workspace,
        storage,
        configuration,
        mutations,
        editor,
        actions,
        importTxtFromWorkspace,
        pruneModelStats: modelActions.pruneModelStats,
        modelStats: configuration.modelStats,
      })}
    />
  )
}

function getActiveChapterId(
  project: NovelProject | null,
  settings: WorkspaceSettings
) {
  if (!project) {
    return ""
  }
  if (
    project.activeChapterId &&
    project.chapters.some((chapter) => chapter.id === project.activeChapterId)
  ) {
    return project.activeChapterId
  }
  const savedId = settings.ui.activeChapterId
  return savedId && project.chapters.some((chapter) => chapter.id === savedId)
    ? savedId
    : project.activeChapterId
}
