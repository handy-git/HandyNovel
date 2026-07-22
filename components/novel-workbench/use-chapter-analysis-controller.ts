"use client"

import { useCallback } from "react"
import { toast } from "sonner"

import {
  chapterAgentKeys,
  createEmptyRunStats,
  getAvailableProviders,
} from "@/components/novel-workbench/analysis-agent-utils"
import {
  addRunStat,
  estimateTokens,
} from "@/components/novel-workbench/analysis-format"
import type { ChapterAgentKey } from "@/components/novel-workbench/analysis-types"
import {
  rememberAgentProviderAttempts,
  retryFailedAgentsForChapterBatch,
  retrySingleAgentWithProviders,
} from "@/components/novel-workbench/chapter-analysis-batch-retry"
import {
  createAnalysisStreamContext,
  type ChapterAnalysisContext,
} from "@/components/novel-workbench/chapter-analysis-context"
import {
  finishChapterBatchAttempt,
  markChapterBatchSkipped,
  startChapterBatchAttempt,
} from "@/components/novel-workbench/chapter-analysis-run"
import { readAnalyzeStream } from "@/components/novel-workbench/chapter-analysis-stream"
import {
  cleanChapterBatchError,
  createChapterRun,
  getAnalyzeAttemptProviderIds,
  getAnalyzeAttemptProviderLabel,
  getChapterBatchLabel,
  getChapterBatchLogName,
  getFactForChapters,
  getFactRequestChapters,
  type ChapterAgentResults,
  type SavedFactData,
} from "@/components/novel-workbench/chapter-analysis-utils"
import { useChapterAgentRetry } from "@/components/novel-workbench/use-chapter-agent-retry"
import { collectMemoryHighlights } from "@/components/novel-workbench/memory-utils"
import { createEmptyMemory, mergeMemory, type NovelProject } from "@/lib/novel"
import { readResponseError } from "@/lib/response-lines"

export function useChapterAnalysisController(context: ChapterAnalysisContext) {
  const retrySingle = useCallback(
    (
      current: NovelProject,
      chapters: NovelProject["chapters"],
      agentId: ChapterAgentKey,
      retryDelayMs: number
    ) =>
      retrySingleAgentWithProviders(
        context,
        current,
        chapters,
        agentId,
        retryDelayMs
      ),
    [context]
  )
  const streamContext = createAnalysisStreamContext(context, retrySingle)
  const { retryAgent } = useChapterAgentRetry({
    project: context.project,
    analysisActivity: context.analysisActivity,
    settings: context.settings,
    analysisStreamContext: streamContext,
    analysisAgentsRef: context.analysisAgentsRef,
    chapterAgentResultsRef: context.chapterAgentResultsRef,
    chapterFactRef: context.chapterFactRef,
    countCharacterAppearancesRef: context.countCharacterAppearancesRef,
    handleActiveAgentRetry: context.handleActiveAgentRetry,
    saveProject: context.saveProject,
    recordModelStats: context.recordModelStats,
    setAnalysisActivity: context.setAnalysisActivity,
  })
  const analyzeFacts = useCallback(
    (chapterIds: string[], chapterFact: SavedFactData) =>
      runFactsAnalysis(context, chapterIds, chapterFact),
    [context]
  )

  return {
    analyzeFacts,
    retryAgent,
  }
}

async function runFactsAnalysis(
  context: ChapterAnalysisContext,
  chapterIds: string[],
  chapterFact: SavedFactData
) {
  const project = context.project
  if (!project || context.isAnalyzing) {
    return
  }

  const sourceChapters = project.chapters.slice(0, project.sourceChapterCount)
  const selectedIds = new Set(chapterIds)
  const chapters = sourceChapters.filter((chapter) =>
    selectedIds.has(chapter.id)
  )
  if (chapters.length !== sourceChapters.length) {
    toast.error("事实不完整，请先完成全部章节的事实提取")
    return
  }

  const checkpoint =
    project.chapterAnalysisCheckpoint?.sourceHash === chapterFact.sourceHash
      ? project.chapterAnalysisCheckpoint
      : undefined
  startAnalysis(context, chapters, chapterFact, checkpoint?.agentResults ?? {})
  const current = {
    ...project,
    memory: createEmptyMemory(),
    chapterAnalysisCheckpoint: undefined,
  }
  const retryDelayMs =
    Math.max(1, context.workspaceSettings.analyzeRetryDelaySeconds) * 1000

  try {
    const saved = await analyzeChapterBatchWithRetry(
      context,
      current,
      chapters,
      0,
      chapters.length,
      retryDelayMs
    )
    if (!saved) {
      throw new Error(
        Object.keys(context.chapterAgentResultsRef.current).length > 0
          ? "部分 Agent 可用模型均失败，成功结果已保存，下次将继续处理"
          : "事实分析失败，旧记忆已保留"
      )
    }
    context.setAnalysisProgress({
      done: chapters.length,
      total: chapters.length,
    })
    context.setAnalysisActivity((activity) => ({
      ...activity,
      status: "done",
    }))
    toast.success("已根据全部事实生成记忆")
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "事实分析失败")
  } finally {
    finishAnalysis(context)
  }
}

function startAnalysis(
  context: ChapterAnalysisContext,
  chapters: NovelProject["chapters"],
  chapterFact: SavedFactData,
  agentResults: ChapterAgentResults
) {
  context.setIsAnalyzing(true)
  context.setAnalysisProgress({ done: 0, total: chapters.length })
  context.setAnalysisError(null)
  context.analysisAgentsRef.current = []
  context.chapterAgentResultsRef.current = agentResults
  context.chapterFactRef.current = chapterFact
  context.countCharacterAppearancesRef.current = true
  context.agentRetryNowRef.current = {}
  context.agentProviderAttemptsRef.current = {}
  const now = Date.now()
  context.setAnalysisActivity({
    status: "running",
    currentTitle: chapters[0]?.title ?? "",
    currentChapterIndex: chapters[0]?.index ?? 0,
    startedAt: now,
    chapterStartedAt: now,
    inputTokens: 0,
    outputTokens: 0,
    runStats: createEmptyRunStats(),
    agents: [],
    chapters: chapters.map((chapter) => createChapterRun(chapter)),
    lastHighlights: [],
    logName: "",
  })
}

function finishAnalysis(context: ChapterAnalysisContext) {
  context.setIsAnalyzing(false)
  context.agentRetryNowRef.current = {}
}

async function analyzeChapterBatchWithRetry(
  context: ChapterAnalysisContext,
  current: NovelProject,
  chapters: NovelProject["chapters"],
  done: number,
  total: number,
  retryDelayMs: number
) {
  context.analysisAgentsRef.current = []
  context.agentRetryNowRef.current = {}
  context.agentProviderAttemptsRef.current = {}
  context.setAnalysisError(null)
  context.setAnalysisProgress({ done, total })

  try {
    return await analyzeChapterBatchAndSave(
      context,
      current,
      chapters,
      retryDelayMs
    )
  } catch (error) {
    const chapterLabel = getChapterBatchLabel(chapters)
    const message = cleanChapterBatchError(
      error instanceof Error ? error.message : "事实分析失败，结果未保存",
      chapters
    )
    const saved = await retryFailedAgentsForChapterBatch(
      context,
      current,
      chapters,
      retryDelayMs
    )
    if (saved) {
      return saved
    }

    const retryMax = getAvailableProviders(context.settings.providers).length
    context.setAnalysisError({
      chapterLabel,
      message,
      retryCount: retryMax,
      maxRetries: retryMax,
      nextRetryAt: 0,
      skipped: true,
    })
    markChapterBatchSkipped(
      context,
      chapters.map((chapter) => chapter.id)
    )
    await saveChapterAnalysisCheckpoint(context)
    if (total === 1) {
      throw new Error(`${chapterLabel} 可用模型均失败，本批次结果未保存`)
    }
    return null
  }
}

async function analyzeChapterBatchAndSave(
  context: ChapterAnalysisContext,
  current: NovelProject,
  chapters: NovelProject["chapters"],
  retryDelayMs: number
) {
  const batchLabel = getChapterBatchLabel(chapters)
  const chapterIds = chapters.map((chapter) => chapter.id)
  const agents = chapterAgentKeys.filter(
    (agentId) => !context.chapterAgentResultsRef.current[agentId]
  )
  const savedFact = getFactForChapters(context.chapterFactRef.current, chapters)
  const payload = {
    mode: "chapterAnalyze",
    stream: true,
    agents,
    agentResults: context.chapterAgentResultsRef.current,
    project: {
      id: current.id,
      name: current.name,
      memory: current.memory,
      chapters: getFactRequestChapters(chapters, savedFact),
    },
    chapterFact: savedFact,
    countCharacterAppearances: context.countCharacterAppearancesRef.current,
  }
  const startedAt = Date.now()
  const inputTokens = estimateTokens(payload)
  const providerIds = getAnalyzeAttemptProviderIds(
    undefined,
    agents,
    context.settings.sceneProviderIds,
    context.settings.providers
  )
  rememberAgentProviderAttempts(context, agents)
  const attemptId = startChapterBatchAttempt(
    context,
    chapters,
    providerIds,
    getAnalyzeAttemptProviderLabel(providerIds, context.settings.providers)
  )
  const recordedStats = new Set<ChapterAgentKey>()
  context.analysisAgentsRef.current = []
  context.setAnalysisActivity((activity) => ({
    ...activity,
    status: "running",
    currentTitle: batchLabel,
    currentChapterIndex: chapters[0]?.index ?? 0,
    chapterStartedAt: startedAt,
    inputTokens: activity.inputTokens + inputTokens,
    agents: [],
    logName: getChapterBatchLogName(chapters),
  }))
  try {
    const response = await fetch("/api/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
    if (!response.ok) {
      const message = await readResponseError(response)
      throw new Error(
        cleanChapterBatchError(
          message || `${batchLabel} 事实分析失败，结果未保存`,
          chapters
        )
      )
    }
    if (!response.body) {
      throw new Error(`${batchLabel} 分析结果为空，本批次结果未保存`)
    }

    const data = await readAnalyzeStream(
      createAnalysisStreamContext(context, (...args) =>
        retrySingleAgentWithProviders(context, ...args)
      ),
      response,
      chapters,
      undefined,
      recordedStats,
      { current, retryDelayMs },
      Math.ceil(inputTokens / Math.max(1, agents.length))
    )
    if (data.mode !== "chapterAnalyze" || !data.memory) {
      throw new Error(`${batchLabel} 分析结果异常，本批次结果未保存`)
    }

    const outputTokens = estimateTokens(data)
    context.setAnalysisActivity((activity) => ({
      ...activity,
      outputTokens: activity.outputTokens + outputTokens,
      runStats: addRunStat(
        activity.runStats,
        inputTokens + outputTokens,
        Date.now() - startedAt
      ),
      lastHighlights: collectMemoryHighlights(data.memory),
      logName: getChapterBatchLogName(chapters),
    }))
    const memory = mergeMemory(current.memory, {
      ...data.memory,
      analyzedChapterIds: [
        ...(data.memory.analyzedChapterIds ?? []),
        ...chapterIds,
      ],
    })
    const saved = await context.saveProject({ ...current, memory }, false)
    finishChapterBatchAttempt(
      context,
      chapterIds,
      attemptId,
      "done",
      "记忆生成成功"
    )
    return saved
  } catch (error) {
    if (recordedStats.size === 0) {
      context.recordModelStats(
        providerIds,
        "error",
        Date.now() - startedAt,
        error instanceof Error ? error.message : "事实分析失败",
        { inputTokens }
      )
    }
    finishChapterBatchAttempt(
      context,
      chapterIds,
      attemptId,
      "error",
      error instanceof Error ? error.message : "事实分析失败"
    )
    throw error
  }
}

async function saveChapterAnalysisCheckpoint(context: ChapterAnalysisContext) {
  const project = context.project
  const sourceHash = context.chapterFactRef.current?.sourceHash
  const agentResults = context.chapterAgentResultsRef.current
  if (!project || !sourceHash) {
    return
  }
  const hasResults = Object.keys(agentResults).length > 0
  if (!hasResults && !project.chapterAnalysisCheckpoint) {
    return
  }

  await context.saveProject(
    {
      ...project,
      chapterAnalysisCheckpoint: hasResults
        ? { sourceHash, agentResults }
        : undefined,
    },
    false,
    true
  )
}
