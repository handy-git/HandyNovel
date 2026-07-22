import type { createWorkbenchActions } from "@/components/novel-workbench/workbench-actions"
import type { NovelWorkbenchViewProps } from "@/components/novel-workbench/novel-workbench-view"
import type { useChapterMutations } from "@/components/novel-workbench/use-chapter-mutations"
import type { useProjectEditor } from "@/components/novel-workbench/use-project-editor"
import type { useProjectStorage } from "@/components/novel-workbench/use-project-storage"
import type { useWorkbenchAiRuntime } from "@/components/novel-workbench/use-workbench-ai-runtime"
import type { useWorkbenchSettings } from "@/components/novel-workbench/use-workbench-settings"
import type { useWorkbenchUiState } from "@/components/novel-workbench/use-workbench-ui-state"
import type { useWorkspaceSession } from "@/components/novel-workbench/use-workspace-session"
import { normalizePanelLayout } from "@/components/novel-workbench/workbench-layout"
import type { ModelAnalysisStat } from "@/lib/model-stats"
import type { CharacterProfile, NovelProject } from "@/lib/novel"

type ViewContext = {
  project: NovelProject | null
  activeChapterId: string
  activeChapter: NovelProject["chapters"][number] | undefined
  selectedCharacter: CharacterProfile | undefined
  ui: ReturnType<typeof useWorkbenchUiState>
  ai: ReturnType<typeof useWorkbenchAiRuntime>
  workspace: ReturnType<typeof useWorkspaceSession>
  storage: ReturnType<typeof useProjectStorage>
  configuration: ReturnType<typeof useWorkbenchSettings>
  mutations: ReturnType<typeof useChapterMutations>
  editor: ReturnType<typeof useProjectEditor>
  actions: ReturnType<typeof createWorkbenchActions>
  importTxtFromWorkspace: () => Promise<void>
  pruneModelStats: (providerIds: string[]) => void
  modelStats: Record<string, ModelAnalysisStat>
}

export function buildWorkbenchViewProps({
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
  pruneModelStats,
  modelStats,
}: ViewContext): NovelWorkbenchViewProps {
  const { settings, workspaceSettings, saveWorkspaceSettings } = configuration
  const revisionDiff = ai.revisionDiff
  return {
    header: {
      project,
      subtitle: project
        ? project.sourceName
        : workspace.workspaceReady
          ? (workspace.workspaceState?.workspacePath ?? "")
          : "本地小说续写工作台",
      mainTab: ui.mainTab,
      isMainNavExpanded: ui.isMainNavExpanded,
      panelVisibility: ui.panelVisibility,
      onTogglePanel: actions.togglePanel,
      onTabChange: actions.showTab,
      onToggleMainNav: actions.toggleMainNav,
      onExport: actions.exportTxt,
      onBack: actions.handleBack,
    },
    workspaceReady: workspace.workspaceReady,
    workspaceLibraryProps: {
      workspaces: workspace.knownWorkspaces,
      isChoosing: workspace.isChoosingWorkspace,
      onOpen: (workspacePath) => void workspace.enterWorkspace(workspacePath),
      onAdd: () => void workspace.chooseWorkspace(),
      onRemove: (workspacePath) =>
        void workspace.removeWorkspaceCard(workspacePath),
    },
    workspaceDetailProps: {
      workspacePath: workspace.workspaceState?.workspacePath ?? "",
      projects: storage.projectSummaries,
      onChooseTxt: () => void importTxtFromWorkspace(),
    },
    settingsPanelProps: {
      settings,
      workspaceSettings,
      settingsTab: ui.settingsTab,
      onTabChange: ui.setSettingsTab,
      onChange: actions.updateSettings,
      onWorkspaceSettingsChange: saveWorkspaceSettings,
      onPruneModelStats: pruneModelStats,
      onWebDAVSyncChange: actions.updateWebDAVSyncState,
    },
    analysisPanelProps: {
      activity: ai.analysisActivity,
      modelStats,
      providers: settings.providers,
    },
    panels: project
      ? {
          project,
          mainTab: ui.mainTab,
          panelLayout: normalizePanelLayout(ui.panelLayout, ui.panelVisibility),
          panelVisibility: ui.panelVisibility,
          panelGroupRef: ui.panelGroupRef,
          onLayoutChanged: ui.rememberPanelLayout,
          projectPanelProps: {
            project,
            activeChapterId,
            selectedChapterIds: ui.visibleSelectedChapterIds,
            order: workspaceSettings.ui.chapterOrder,
            showChapterTitle: workspaceSettings.ui.showChapterTitle,
            isChapterSelectDisabled:
              ai.isWriting ||
              mutations.isUploading ||
              mutations.isDeletingChapters,
            isUploading: mutations.isUploading,
            isDeletingChapters: mutations.isDeletingChapters,
            onSelect: actions.selectChapter,
            onSelectionChange: ui.setSelectedChapterIds,
            onUploadChapters: (chapterIds) =>
              void mutations.uploadChapters(chapterIds),
            onDeleteChapters: (chapterIds) =>
              void mutations.deleteChapters(chapterIds),
            onOrderChange: (order) =>
              void saveWorkspaceSettings(
                {
                  ...workspaceSettings,
                  ui: { ...workspaceSettings.ui, chapterOrder: order },
                },
                false
              ),
            onShowChapterTitleChange: (show) =>
              void saveWorkspaceSettings(
                {
                  ...workspaceSettings,
                  ui: { ...workspaceSettings.ui, showChapterTitle: show },
                },
                false
              ),
            onOpenWorkspace: () => void actions.openProjectWorkspace(),
            onOpenSettings: () => ui.setMainTab("settings"),
          },
          editorPanelProps: {
            activeChapter,
            isFormatting: ai.isFormatting,
            isSaving: editor.isSavingDrafts,
            onFormat: (chapterId) => void ai.formatSingleChapterById(chapterId),
            draftContent: activeChapter
              ? editor.chapterDrafts[activeChapter.id]
              : undefined,
            onDraftChange: editor.setChapterDraft,
            onSave: editor.saveChapterDraft,
          },
          aiPanelProps: {
            project,
            settings: workspaceSettings,
            isAnalyzing: ai.isAnalyzing,
            isExtractingFacts: ai.isExtractingFacts,
            isFactExtractionPauseRequested: ai.isFactExtractionPauseRequested,
            isFactExtractionPaused: ai.isFactExtractionPaused,
            isWriting: ai.isWriting,
            isGeneratingContinuation: ai.isGeneratingContinuation,
            isFormatting: ai.isFormatting,
            analysisProgress: ai.analysisProgress,
            analysisActivity: ai.analysisActivity,
            analysisError: ai.analysisError,
            modelStats,
            canContinue: ai.hasAnalyzedChapters,
            isLoadingFactsAnalysis: ai.isLoadingFactsAnalysis,
            validFactCount: ai.validFactCount,
            pendingFactCount: ai.pendingFactCount,
            onExtractFacts: () => void ai.extractFacts(),
            onPauseFactExtraction: ai.pauseFactExtraction,
            onContinueFactExtraction: () => void ai.continueFactExtraction(),
            onAnalyzeFacts: () => void ai.analyzeAllFacts(),
            onContinue: () => void ai.continueDraft(),
            revisionSession: ai.revisionSession,
            onSubmitRevision: ai.submitRevision,
            onStopRevision: ai.stopRevision,
            onPreviousRevision: ai.restorePreviousRevision,
            onNextRevision: ai.restoreNextRevision,
            onShowRevisionDiff: ai.openRevisionDiff,
            onSaveRevision: () => void ai.saveRevision(),
            onDiscardRevision: ai.discardRevision,
            providers: settings.providers,
            sceneProviderIds: settings.sceneProviderIds,
            onRetryAgent: (agentId, providerId) =>
              void ai.retryAgent(agentId, providerId),
            onSettingsChange: actions.updateWorkspaceSettings,
            webDAVEnabled: settings.webdav.enabled,
            syncState: settings.webdavSync,
            formatOriginalContents: ai.formatOriginalContents,
            onRestoreFormat: ai.restoreChapterFormat,
            onShowDiff: ai.setDiffViewChapterId,
          },
          characterPanelProps: {
            characters: project.memory.characters,
            selectedCharacter,
            onSelect: ui.setSelectedCharacterId,
            onChange: editor.updateCharacter,
          },
          memoryEditor: editor,
        }
      : null,
    diff: {
      open: Boolean(revisionDiff) || ai.diffViewChapterId !== null,
      onClose: revisionDiff
        ? ai.closeRevisionDiff
        : () => ai.setDiffViewChapterId(null),
      original:
        revisionDiff?.original ??
        (ai.diffViewChapterId
          ? ai.formatOriginalContents[ai.diffViewChapterId] || ""
          : ""),
      formatted:
        revisionDiff?.revised ??
        (ai.diffViewChapterId && project
          ? project.chapters.find(
              (chapter) => chapter.id === ai.diffViewChapterId
            )?.content || ""
          : ""),
      title: revisionDiff ? "人工修订对比" : "格式对比",
      originalLabel: revisionDiff ? "上一版" : "原文",
      formattedLabel: revisionDiff ? "当前版" : "整理后",
    },
  }
}
