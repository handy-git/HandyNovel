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
import { useFactExtraction } from "@/components/novel-workbench/use-fact-extraction"
import { useFactsAnalysis } from "@/components/novel-workbench/use-facts-analysis"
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
    showToast?: boolean,
    throwOnError?: boolean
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
  const continuation = useContinuationController({
    project: options.project,
    settings: options.settings,
    workspaceSettings: options.workspaceSettings,
    isAnalyzing: analysis.isAnalyzing,
    hasAnalyzedChapters,
    analysisAgentsRef: analysis.analysisAgentsRef,
    setProject: options.setProject,
    saveProject: options.saveProject,
    saveWorkspaceSettings: options.saveWorkspaceSettings,
    waitAgentRetry: analysis.waitAgentRetry,
    setAnalysisProgress: analysis.setAnalysisProgress,
    setAnalysisActivity: analysis.setAnalysisActivity,
    recordModelStats: options.recordModelStats,
  })
  const { isWriting } = continuation
  const formatting = useFormattingController({
    project: options.project,
    providerId: options.settings.sceneProviderIds.formatCleanup,
    isAnalyzing: analysis.isAnalyzing,
    isWriting,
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
        isAnalyzing: analysis.isAnalyzing,
        retryNow: isRetryableAgentKey(agentId)
          ? analysis.agentRetryNowRef.current[agentId]
          : undefined,
      }),
    [analysis.agentRetryNowRef, analysis.isAnalyzing, isWriting]
  )
  const chapterAnalysis = useChapterAnalysisController({
    project: options.project,
    settings: options.settings,
    workspaceSettings: options.workspaceSettings,
    isAnalyzing: analysis.isAnalyzing,
    analysisActivity: analysis.analysisActivity,
    agentRetryNowRef: analysis.agentRetryNowRef,
    chapterAgentResultsRef: analysis.chapterAgentResultsRef,
    chapterFactRef: analysis.chapterFactRef,
    countCharacterAppearancesRef: analysis.countCharacterAppearancesRef,
    analysisAgentsRef: analysis.analysisAgentsRef,
    agentProviderAttemptsRef: analysis.agentProviderAttemptsRef,
    setIsAnalyzing: analysis.setIsAnalyzing,
    setAnalysisProgress: analysis.setAnalysisProgress,
    setAnalysisActivity: analysis.setAnalysisActivity,
    setAnalysisError: analysis.setAnalysisError,
    saveProject: options.saveProject,
    recordModelStats: options.recordModelStats,
    waitAgentRetry: analysis.waitAgentRetry,
    handleActiveAgentRetry,
  })
  const facts = useFactsAnalysis({
    project: options.project,
    busy: analysis.isAnalyzing || isWriting || formatting.isFormatting,
    analyzeFacts: chapterAnalysis.analyzeFacts,
  })
  const factExtraction = useFactExtraction({
    project: options.project,
    settings: options.settings,
    workspaceSettings: options.workspaceSettings,
    isAnalyzing: analysis.isAnalyzing,
    busy: isWriting || formatting.isFormatting,
    setIsAnalyzing: analysis.setIsAnalyzing,
    setAnalysisProgress: analysis.setAnalysisProgress,
    setAnalysisActivity: analysis.setAnalysisActivity,
    recordModelStats: options.recordModelStats,
  })

  return {
    ...analysis,
    ...chapterAnalysis,
    ...formatting,
    ...continuation,
    hasAnalyzedChapters,
    ...facts,
    ...factExtraction,
  }
}

function dispatchActiveRetry({
  agentId,
  isWriting,
  isAnalyzing,
  retryNow,
}: {
  agentId: string
  isWriting: boolean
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
  if (!isChapterAgentKey(agentId)) {
    return true
  }
  if (isAnalyzing) {
    retryNow?.()
    if (retryNow) toast("已开始重试当前 Agent")
    return true
  }
  return false
}
