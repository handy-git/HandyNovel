"use client"

import { useCallback } from "react"
import { toast } from "sonner"

import {
  isChapterAgentKey,
  isContinuationAgentKey,
  isRetryableAgentKey,
} from "@/components/novel-workbench/analysis-agent-utils"
import { useAnalysisState } from "@/components/novel-workbench/use-analysis-state"
import { useChapterAnalysisController } from "@/components/novel-workbench/use-chapter-analysis-controller"
import { useContinuationController } from "@/components/novel-workbench/use-continuation-controller"
import { useFormattingController } from "@/components/novel-workbench/use-formatting-controller"
import { useFactsAnalysis } from "@/components/novel-workbench/use-facts-analysis"
import { useMemoryCompactionController } from "@/components/novel-workbench/use-memory-compaction-controller"
import type { AppSettings, WorkspaceSettings } from "@/lib/app-settings"
import type { NovelProject } from "@/lib/novel"

type RecordModelStats = (
  providerIds: string[],
  status: "done" | "error",
  elapsedMs: number,
  message: string,
  tokens?: { inputTokens?: number; outputTokens?: number }
) => void

type WorkbenchAiRuntimeOptions = {
  project: NovelProject | null
  settings: AppSettings
  workspaceSettings: WorkspaceSettings
  setProject: (project: NovelProject | null) => void
  saveProject: (
    project: NovelProject,
    showToast?: boolean
  ) => Promise<NovelProject>
  saveWorkspaceSettings: (
    settings?: WorkspaceSettings,
    showToast?: boolean
  ) => Promise<void>
  recordModelStats: RecordModelStats
}

export function useWorkbenchAiRuntime(options: WorkbenchAiRuntimeOptions) {
  const analysis = useAnalysisState()
  const hasAnalyzedChapters = Boolean(
    options.project?.memory.analyzedChapterIds.length
  )
  const { isWriting, continueDraft } = useContinuationController({
    project: options.project,
    settings: options.settings,
    workspaceSettings: options.workspaceSettings,
    isAnalyzing: analysis.isAnalyzing,
    hasAnalyzedChapters,
    analysisAgentsRef: analysis.analysisAgentsRef,
    setProject: options.setProject,
    saveProject: options.saveProject,
    saveWorkspaceSettings: options.saveWorkspaceSettings,
    prepareProject: (project) => analyzeRecentChaptersBeforeContinue(project),
    waitAgentRetry: analysis.waitAgentRetry,
    setAnalysisProgress: analysis.setAnalysisProgress,
    setAnalysisActivity: analysis.setAnalysisActivity,
  })
  const compaction = useMemoryCompactionController({
    project: options.project,
    settings: options.settings,
    workspaceSettings: options.workspaceSettings,
    isAnalyzing: analysis.isAnalyzing,
    isWriting,
    agentRetryNowRef: analysis.agentRetryNowRef,
    setProject: options.setProject,
    saveProject: options.saveProject,
    recordModelStats: options.recordModelStats,
    waitAgentRetry: analysis.waitAgentRetry,
    setAnalysisActivity: analysis.setAnalysisActivity,
  })
  const formatting = useFormattingController({
    project: options.project,
    providerId: options.settings.sceneProviderIds.formatCleanup,
    isAnalyzing: analysis.isAnalyzing,
    isWriting,
    isCompacting: compaction.isCompacting,
    analysisAgentsRef: analysis.analysisAgentsRef,
    setProject: options.setProject,
    saveProject: options.saveProject,
    setAnalysisProgress: analysis.setAnalysisProgress,
    setAnalysisActivity: analysis.setAnalysisActivity,
  })
  const handleActiveAgentRetry = useCallback(
    (agentId: string) =>
      dispatchActiveRetry({
        agentId,
        isWriting,
        isCompacting: compaction.isCompacting,
        isAnalyzing: analysis.isAnalyzing,
        retryNow: isRetryableAgentKey(agentId)
          ? analysis.agentRetryNowRef.current[agentId]
          : undefined,
      }),
    [
      analysis.agentRetryNowRef,
      analysis.isAnalyzing,
      compaction.isCompacting,
      isWriting,
    ]
  )
  const chapterAnalysis = useChapterAnalysisController({
    project: options.project,
    settings: options.settings,
    workspaceSettings: options.workspaceSettings,
    isAnalyzing: analysis.isAnalyzing,
    analysisActivity: analysis.analysisActivity,
    shouldStopAnalyzeRef: analysis.shouldStopAnalyzeRef,
    agentRetryNowRef: analysis.agentRetryNowRef,
    chapterAgentResultsRef: analysis.chapterAgentResultsRef,
    chapterFactRef: analysis.chapterFactRef,
    countCharacterAppearancesRef: analysis.countCharacterAppearancesRef,
    analysisAgentsRef: analysis.analysisAgentsRef,
    agentProviderAttemptsRef: analysis.agentProviderAttemptsRef,
    setIsAnalyzing: analysis.setIsAnalyzing,
    setIsAnalyzeStopping: analysis.setIsAnalyzeStopping,
    setAnalysisProgress: analysis.setAnalysisProgress,
    setAnalysisActivity: analysis.setAnalysisActivity,
    setAnalysisError: analysis.setAnalysisError,
    saveProject: options.saveProject,
    compactMemoryAndSave: compaction.compactMemoryAndSave,
    recordModelStats: options.recordModelStats,
    waitAgentRetry: analysis.waitAgentRetry,
    handleActiveAgentRetry,
  })
  const facts = useFactsAnalysis({
    project: options.project,
    busy:
      analysis.isAnalyzing ||
      isWriting ||
      compaction.isCompacting ||
      formatting.isFormatting,
    analyzeChapters: chapterAnalysis.analyzeChapters,
  })

  const { analyzeRecentChaptersBeforeContinue } = chapterAnalysis
  return {
    ...analysis,
    ...chapterAnalysis,
    ...compaction,
    ...formatting,
    hasAnalyzedChapters,
    isWriting,
    continueDraft,
    ...facts,
  }
}

function dispatchActiveRetry({
  agentId,
  isWriting,
  isCompacting,
  isAnalyzing,
  retryNow,
}: {
  agentId: string
  isWriting: boolean
  isCompacting: boolean
  isAnalyzing: boolean
  retryNow?: () => void
}) {
  if (isWriting) {
    if (isContinuationAgentKey(agentId)) {
      retryNow?.()
      if (retryNow) toast("已开始重试当前续写 Agent")
    }
    return true
  }
  if (agentId === "memoryCompact") {
    if (isCompacting) {
      retryNow?.()
      if (retryNow) toast("已开始重试记忆梳理 Agent")
    }
    return true
  }
  if (isCompacting || !isChapterAgentKey(agentId)) {
    return true
  }
  if (isAnalyzing) {
    retryNow?.()
    if (retryNow) toast("已开始重试当前 Agent")
    return true
  }
  return false
}
