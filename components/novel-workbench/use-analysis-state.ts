"use client"

import { useCallback, useRef, useState } from "react"

import { createEmptyRunStats } from "@/components/novel-workbench/analysis-agent-utils"
import type {
  AnalysisActivity,
  AnalysisAgentStatus,
  AnalysisError,
  ChapterAgentKey,
  RetryableAgentKey,
} from "@/components/novel-workbench/analysis-types"
import type {
  ChapterAgentResults,
  SavedFactData,
} from "@/components/novel-workbench/chapter-analysis-utils"

export function useAnalysisState() {
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [isAnalyzeStopping, setIsAnalyzeStopping] = useState(false)
  const [analysisProgress, setAnalysisProgress] = useState({
    done: 0,
    total: 0,
  })
  const [analysisActivity, setAnalysisActivity] = useState<AnalysisActivity>(
    createInitialActivity
  )
  const [analysisError, setAnalysisError] = useState<AnalysisError | null>(null)
  const shouldStopAnalyzeRef = useRef(false)
  const agentRetryNowRef = useRef<
    Partial<Record<RetryableAgentKey, () => void>>
  >({})
  const chapterAgentResultsRef = useRef<ChapterAgentResults>({})
  const chapterFactRef = useRef<SavedFactData | undefined>(undefined)
  const countCharacterAppearancesRef = useRef(true)
  const analysisAgentsRef = useRef<AnalysisAgentStatus[]>([])
  const agentProviderAttemptsRef = useRef<
    Partial<Record<ChapterAgentKey, string[]>>
  >({})

  const waitAgentRetry = useCallback(
    (agentId: RetryableAgentKey, nextRetryAt: number) =>
      new Promise<void>((resolve) => {
        const finish = () => {
          delete agentRetryNowRef.current[agentId]
          resolve()
        }
        const timeout = window.setTimeout(
          finish,
          Math.max(0, nextRetryAt - Date.now())
        )
        agentRetryNowRef.current = {
          ...agentRetryNowRef.current,
          [agentId]: () => {
            window.clearTimeout(timeout)
            finish()
          },
        }
      }),
    []
  )

  return {
    isAnalyzing,
    setIsAnalyzing,
    isAnalyzeStopping,
    setIsAnalyzeStopping,
    analysisProgress,
    setAnalysisProgress,
    analysisActivity,
    setAnalysisActivity,
    analysisError,
    setAnalysisError,
    shouldStopAnalyzeRef,
    agentRetryNowRef,
    chapterAgentResultsRef,
    chapterFactRef,
    countCharacterAppearancesRef,
    analysisAgentsRef,
    agentProviderAttemptsRef,
    waitAgentRetry,
  }
}

function createInitialActivity(): AnalysisActivity {
  return {
    status: "idle",
    currentTitle: "",
    currentChapterIndex: 0,
    startedAt: 0,
    chapterStartedAt: 0,
    inputTokens: 0,
    outputTokens: 0,
    runStats: createEmptyRunStats(),
    agents: [],
    chapters: [],
    compactions: [],
    lastHighlights: [],
    logName: "",
  }
}
