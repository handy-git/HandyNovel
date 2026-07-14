import type { Dispatch, SetStateAction } from "react"

import type { AnalysisStreamContext } from "@/components/novel-workbench/chapter-analysis-stream"
import type {
  AnalysisActivity,
  AnalysisAgentStatus,
  AnalysisError,
  ChapterAgentKey,
  RetryableAgentKey,
} from "@/components/novel-workbench/analysis-types"
import type {
  AiResponse,
  ChapterAgentResults,
  SavedFactData,
} from "@/components/novel-workbench/chapter-analysis-utils"
import type { AppSettings, WorkspaceSettings } from "@/lib/app-settings"
import type { NovelProject } from "@/lib/novel"

type RecordModelStats = AnalysisStreamContext["recordModelStats"]

export type ChapterAnalysisContext = {
  project: NovelProject | null
  settings: AppSettings
  workspaceSettings: WorkspaceSettings
  isAnalyzing: boolean
  analysisActivity: AnalysisActivity
  shouldStopAnalyzeRef: { current: boolean }
  agentRetryNowRef: {
    current: Partial<Record<RetryableAgentKey, () => void>>
  }
  chapterAgentResultsRef: { current: ChapterAgentResults }
  chapterFactRef: { current: SavedFactData | undefined }
  countCharacterAppearancesRef: { current: boolean }
  analysisAgentsRef: { current: AnalysisAgentStatus[] }
  agentProviderAttemptsRef: {
    current: Partial<Record<ChapterAgentKey, string[]>>
  }
  setIsAnalyzing: Dispatch<SetStateAction<boolean>>
  setIsAnalyzeStopping: Dispatch<SetStateAction<boolean>>
  setAnalysisProgress: Dispatch<SetStateAction<{ done: number; total: number }>>
  setAnalysisActivity: Dispatch<SetStateAction<AnalysisActivity>>
  setAnalysisError: Dispatch<SetStateAction<AnalysisError | null>>
  saveProject: (
    project: NovelProject,
    showToast?: boolean
  ) => Promise<NovelProject>
  compactMemoryAndSave: (
    project: NovelProject,
    source: "auto" | "manual"
  ) => Promise<NovelProject>
  recordModelStats: RecordModelStats
  waitAgentRetry: (
    agentId: RetryableAgentKey,
    nextRetryAt: number
  ) => Promise<void>
  handleActiveAgentRetry: (agentId: string) => boolean
}

type RetrySingleAgent = (
  current: NovelProject,
  chapters: NovelProject["chapters"],
  agentId: ChapterAgentKey,
  retryDelayMs: number
) => Promise<AiResponse | null>

export function createAnalysisStreamContext(
  context: ChapterAnalysisContext,
  retrySingleAgentWithProviders: RetrySingleAgent
): AnalysisStreamContext {
  return {
    settings: context.settings,
    analysisAgentsRef: context.analysisAgentsRef,
    chapterAgentResultsRef: context.chapterAgentResultsRef,
    chapterFactRef: context.chapterFactRef,
    countCharacterAppearancesRef: context.countCharacterAppearancesRef,
    agentProviderAttemptsRef: context.agentProviderAttemptsRef,
    setAnalysisActivity: context.setAnalysisActivity,
    recordModelStats: context.recordModelStats,
    retrySingleAgentWithProviders,
  }
}
