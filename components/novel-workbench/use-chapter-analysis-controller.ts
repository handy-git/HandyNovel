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
  createChapterBatches,
  createChapterRun,
  getAnalyzeAttemptProviderIds,
  getAnalyzeAttemptProviderLabel,
  getChapterBatchLabel,
  getChapterBatchLogName,
  getFactForChapters,
  getFactRequestChapters,
  type SavedFactData,
} from "@/components/novel-workbench/chapter-analysis-utils"
import { useChapterAgentRetry } from "@/components/novel-workbench/use-chapter-agent-retry"
import {
  collectMemoryHighlights,
  isMemoryEmpty,
} from "@/components/novel-workbench/memory-utils"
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
  const analyzeChapters = useCallback(
    (
      chapterIds?: string[],
      chapterFact?: SavedFactData,
      replaceMemory = false
    ) => runAnalyzeChapters(context, chapterIds, chapterFact, replaceMemory),
    [context]
  )
  const pauseAnalyze = useCallback(() => pauseAnalysis(context), [context])
  const analyzeRecentChaptersBeforeContinue = useCallback(
    (project: NovelProject) => analyzeRecentChapters(context, project),
    [context]
  )

  return {
    analyzeChapters,
    analyzeRecentChaptersBeforeContinue,
    pauseAnalyze,
    retryAgent,
  }
}

async function runAnalyzeChapters(
  context: ChapterAnalysisContext,
  chapterIds?: string[],
  chapterFact?: SavedFactData,
  replaceMemory = false
) {
  const project = context.project
  if (!project || context.isAnalyzing) {
    return
  }
  if (replaceMemory && !isMemoryEmpty(project.memory)) {
    toast.error("当前已有记忆，不能使用事实分析")
    return
  }

  const sourceChapters = project.chapters.slice(0, project.sourceChapterCount)
  const selectedIds = new Set(chapterIds ?? [])
  const pending =
    selectedIds.size > 0
      ? sourceChapters.filter((chapter) => selectedIds.has(chapter.id))
      : sourceChapters.filter(
          (chapter) => !project.memory.analyzedChapterIds.includes(chapter.id)
        )
  if (pending.length === 0) {
    toast("没有待搜刮章节")
    return
  }

  startAnalysis(context, pending, chapterFact, replaceMemory)
  let current = replaceMemory
    ? { ...project, memory: createEmptyMemory() }
    : project
  let hasSkippedChapter = false
  let successfulRunsSinceCompact = 0
  let completedChapters = 0
  const batchCount = Math.max(
    1,
    context.workspaceSettings.analyzeChapterBatchCount
  )
  const compactInterval = Math.max(
    1,
    context.workspaceSettings.memoryCompactChapterInterval
  )
  const retryDelayMs =
    Math.max(1, context.workspaceSettings.analyzeRetryDelaySeconds) * 1000
  const batches = chapterFact
    ? [pending]
    : createChapterBatches(pending, batchCount)

  try {
    for (const batch of batches) {
      const nextProject = await analyzeChapterBatchWithRetry(
        context,
        current,
        batch,
        completedChapters,
        pending.length,
        retryDelayMs
      )
      completedChapters += batch.length
      context.setAnalysisProgress({
        done: completedChapters,
        total: pending.length,
      })

      if (nextProject) {
        current = nextProject
        successfulRunsSinceCompact += 1
        if (!replaceMemory && successfulRunsSinceCompact >= compactInterval) {
          current = await context.compactMemoryAndSave(current, "auto")
          successfulRunsSinceCompact -= compactInterval
        }
      } else if (!context.shouldStopAnalyzeRef.current) {
        hasSkippedChapter = true
      }
      if (context.shouldStopAnalyzeRef.current) {
        context.setAnalysisActivity((activity) => ({
          ...activity,
          status: "stopping",
        }))
        toast("已暂停 AI 搜刮")
        break
      }
    }
    if (!context.shouldStopAnalyzeRef.current) {
      context.setAnalysisActivity((activity) => ({
        ...activity,
        status: "done",
      }))
      toast.success(
        hasSkippedChapter ? "AI 搜刮完成，部分章节已跳过" : "AI 搜刮完成"
      )
    }
  } catch {
    context.setAnalysisActivity((activity) => ({
      ...activity,
      status: "done",
    }))
  } finally {
    finishAnalysis(context)
  }
}

function startAnalysis(
  context: ChapterAnalysisContext,
  chapters: NovelProject["chapters"],
  chapterFact: SavedFactData | undefined,
  replaceMemory: boolean
) {
  context.setIsAnalyzing(true)
  context.setIsAnalyzeStopping(false)
  context.shouldStopAnalyzeRef.current = false
  context.setAnalysisProgress({ done: 0, total: chapters.length })
  context.setAnalysisError(null)
  context.analysisAgentsRef.current = []
  context.chapterFactRef.current = chapterFact
  context.countCharacterAppearancesRef.current = replaceMemory || !chapterFact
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
    compactions: [],
    lastHighlights: [],
    logName: "",
  })
}

function finishAnalysis(context: ChapterAnalysisContext) {
  context.setIsAnalyzing(false)
  context.setIsAnalyzeStopping(false)
  context.shouldStopAnalyzeRef.current = false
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
  if (context.shouldStopAnalyzeRef.current) {
    return null
  }
  context.analysisAgentsRef.current = []
  context.chapterAgentResultsRef.current = {}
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
    if (context.shouldStopAnalyzeRef.current) {
      return null
    }
    const chapterLabel = getChapterBatchLabel(chapters)
    const message = cleanChapterBatchError(
      error instanceof Error ? error.message : "本批次搜刮失败，结果未保存",
      chapters
    )
    const saved = await retryFailedAgentsForChapterBatch(
      context,
      current,
      chapters,
      retryDelayMs
    )
    if (saved || context.shouldStopAnalyzeRef.current) {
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
  const savedFact = getFactForChapters(context.chapterFactRef.current, chapters)
  const payload = {
    mode: "chapterAnalyze",
    stream: true,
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
    undefined,
    context.settings.sceneProviderIds,
    context.settings.providers
  )
  rememberAgentProviderAttempts(context, chapterAgentKeys)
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
    status: context.shouldStopAnalyzeRef.current ? "stopping" : "running",
    currentTitle: batchLabel,
    currentChapterIndex: chapters[0]?.index ?? 0,
    chapterStartedAt: startedAt,
    inputTokens: activity.inputTokens + inputTokens,
    agents: [],
    logName: getChapterBatchLogName(chapters),
  }))
  context.chapterAgentResultsRef.current = {}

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
          message || `${batchLabel} 搜刮失败，本批次结果未保存`,
          chapters
        )
      )
    }
    if (!response.body) {
      throw new Error(`${batchLabel} 搜刮结果为空，本批次结果未保存`)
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
      Math.ceil(inputTokens / chapterAgentKeys.length)
    )
    if (data.mode !== "chapterAnalyze" || !data.memory) {
      throw new Error(`${batchLabel} 搜刮结果异常，本批次结果未保存`)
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
      "搜刮成功"
    )
    return saved
  } catch (error) {
    if (recordedStats.size === 0) {
      context.recordModelStats(
        providerIds,
        "error",
        Date.now() - startedAt,
        error instanceof Error ? error.message : "搜刮失败",
        { inputTokens }
      )
    }
    finishChapterBatchAttempt(
      context,
      chapterIds,
      attemptId,
      "error",
      error instanceof Error ? error.message : "搜刮失败"
    )
    throw error
  }
}

function pauseAnalysis(context: ChapterAnalysisContext) {
  if (!context.isAnalyzing) {
    return
  }
  const stopping = !context.shouldStopAnalyzeRef.current
  context.shouldStopAnalyzeRef.current = stopping
  if (stopping) {
    Object.values(context.agentRetryNowRef.current).forEach((retryNow) =>
      retryNow?.()
    )
  }
  context.setIsAnalyzeStopping(stopping)
  context.setAnalysisActivity((activity) => ({
    ...activity,
    status: stopping ? "stopping" : "running",
  }))
  toast(stopping ? "当前章节请求完成后暂停" : "已取消暂停，继续搜刮")
}

async function analyzeRecentChapters(
  context: ChapterAnalysisContext,
  current: NovelProject
) {
  if (!context.settings.autoAnalyzeRecentChapters) {
    return current
  }
  const analyzedIds = new Set(current.memory.analyzedChapterIds)
  const pending = current.chapters
    .slice(-Math.max(1, context.workspaceSettings.recentChapterCount))
    .filter((chapter) => !analyzedIds.has(chapter.id))
  if (pending.length === 0) {
    return current
  }

  startRecentAnalysis(context, pending)
  const retryDelayMs =
    Math.max(1, context.workspaceSettings.analyzeRetryDelaySeconds) * 1000
  try {
    const saved = await analyzeChapterBatchWithRetry(
      context,
      current,
      pending,
      0,
      1,
      retryDelayMs
    )
    if (!saved) {
      throw new Error("最近章节搜刮失败，续写已停止")
    }
    context.setAnalysisProgress({ done: pending.length, total: pending.length })
    toast.success("续写前最近章节搜刮完成")
    return saved
  } finally {
    finishAnalysis(context)
  }
}

function startRecentAnalysis(
  context: ChapterAnalysisContext,
  chapters: NovelProject["chapters"]
) {
  context.setIsAnalyzing(true)
  context.setIsAnalyzeStopping(false)
  context.shouldStopAnalyzeRef.current = false
  context.setAnalysisProgress({ done: 0, total: chapters.length })
  context.setAnalysisError(null)
  context.analysisAgentsRef.current = []
  context.agentRetryNowRef.current = {}
  context.agentProviderAttemptsRef.current = {}
  const now = Date.now()
  context.setAnalysisActivity({
    status: "running",
    currentTitle: "续写前搜刮最近章节",
    currentChapterIndex: chapters[0]?.index ?? 0,
    startedAt: now,
    chapterStartedAt: now,
    inputTokens: 0,
    outputTokens: 0,
    runStats: createEmptyRunStats(),
    agents: [],
    chapters: chapters.map((chapter) => createChapterRun(chapter)),
    compactions: [],
    lastHighlights: [],
    logName: "",
  })
}
