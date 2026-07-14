"use client"

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react"
import { toast } from "sonner"

import {
  createEmptyRunStats,
  getAgentDetail,
} from "@/components/novel-workbench/analysis-agent-utils"
import {
  addRunStat,
  estimateTokens,
  getProviderName,
} from "@/components/novel-workbench/analysis-format"
import type { AnalysisActivity } from "@/components/novel-workbench/analysis-types"
import {
  createChapterBatches,
  createChapterRun,
  getChapterBatchLabel,
} from "@/components/novel-workbench/chapter-analysis-utils"
import type { AppSettings, WorkspaceSettings } from "@/lib/app-settings"
import type { NovelProject } from "@/lib/novel"
import { readResponseError } from "@/lib/response-lines"

type RecordModelStats = (
  providerIds: string[],
  status: "done" | "error",
  elapsedMs: number,
  message: string,
  tokens?: { inputTokens?: number; outputTokens?: number }
) => void

type FactExtractionOptions = {
  project: NovelProject | null
  settings: AppSettings
  workspaceSettings: WorkspaceSettings
  isAnalyzing: boolean
  busy: boolean
  setIsAnalyzing: Dispatch<SetStateAction<boolean>>
  setAnalysisProgress: Dispatch<SetStateAction<{ done: number; total: number }>>
  setAnalysisActivity: Dispatch<SetStateAction<AnalysisActivity>>
  recordModelStats: RecordModelStats
}

type FactExtractResponse = {
  mode?: "factExtract"
  chapterFact?: unknown
  providerId?: string
  cached?: boolean
}

export function useFactExtraction(options: FactExtractionOptions) {
  const [validChapterIds, setValidChapterIds] = useState<string[]>([])
  const [isExtractingFacts, setIsExtractingFacts] = useState(false)
  const [isFactExtractionPauseRequested, setIsPauseRequested] = useState(false)
  const [pausedProjectId, setPausedProjectId] = useState<string | null>(null)
  const pauseRequestedRef = useRef(false)

  const refreshStatus = useCallback(async () => {
    if (!options.project) {
      return []
    }
    const chapterIds = await requestFactStatus()
    setValidChapterIds(chapterIds)
    return chapterIds
  }, [options.project])

  useEffect(() => {
    if (!options.project) {
      return
    }
    let cancelled = false
    void requestFactStatus().then((chapterIds) => {
      if (!cancelled) {
        setValidChapterIds(chapterIds)
      }
    })
    return () => {
      cancelled = true
    }
  }, [options.project])

  const extractFacts = useCallback(async () => {
    const project = options.project
    if (!project || options.isAnalyzing || options.busy) {
      return
    }
    const currentProject = project
    pauseRequestedRef.current = false
    setIsPauseRequested(false)
    setPausedProjectId(null)

    const validIds = new Set(await refreshStatus())
    const sourceChapters = project.chapters.slice(0, project.sourceChapterCount)
    const chapters = sourceChapters.filter(
      (chapter) => !validIds.has(chapter.id)
    )
    if (chapters.length === 0) {
      toast("全部章节事实均为最新")
      return
    }

    const batches = createChapterBatches(
      chapters,
      options.workspaceSettings.factExtractChapterCount
    )
    const workerCount = Math.min(
      batches.length,
      Math.max(1, options.workspaceSettings.factExtractConcurrency)
    )
    startFactExtraction(options, chapters, workerCount)
    setIsExtractingFacts(true)
    let cursor = 0
    let processed = 0
    let failedBatches = 0
    let failedChapters = 0

    async function runWorker(workerIndex: number) {
      const agentId = `factExtract-${workerIndex + 1}`
      while (cursor < batches.length) {
        if (pauseRequestedRef.current) {
          return
        }
        const batch = batches[cursor]
        cursor += 1
        if (
          !(await extractChapterFact(options, currentProject, batch, agentId))
        ) {
          failedBatches += 1
          failedChapters += batch.length
        }
        processed += batch.length
      }
    }

    try {
      await Promise.all(
        Array.from({ length: workerCount }, (_, index) => runWorker(index))
      )
      await refreshStatus()
      const paused = pauseRequestedRef.current && cursor < batches.length
      options.setAnalysisActivity((activity) => ({
        ...activity,
        status: paused ? "paused" : "done",
      }))
      if (paused) {
        setPausedProjectId(currentProject.id)
        toast(
          `事实提取已暂停，已处理 ${processed}/${chapters.length} 章${
            failedChapters ? `，${failedChapters} 章失败` : ""
          }`
        )
      } else if (failedBatches > 0) {
        toast.warning(
          `事实提取完成，${failedBatches} 批（${failedChapters} 章）失败`
        )
      } else {
        toast.success(
          `已提取 ${chapters.length} 章事实（${batches.length} 批）`
        )
      }
    } finally {
      pauseRequestedRef.current = false
      setIsPauseRequested(false)
      setIsExtractingFacts(false)
      options.setIsAnalyzing(false)
    }
  }, [options, refreshStatus])

  const pauseFactExtraction = useCallback(() => {
    if (!isExtractingFacts || pauseRequestedRef.current) {
      return
    }
    pauseRequestedRef.current = true
    setIsPauseRequested(true)
  }, [isExtractingFacts])

  const continueFactExtraction = useCallback(async () => {
    setPausedProjectId(null)
    await extractFacts()
  }, [extractFacts])

  const sourceCount = options.project?.sourceChapterCount ?? 0
  const isFactExtractionPaused = pausedProjectId === options.project?.id

  return {
    extractFacts,
    pauseFactExtraction,
    continueFactExtraction,
    isExtractingFacts,
    isFactExtractionPauseRequested,
    isFactExtractionPaused,
    validFactCount: validChapterIds.length,
    pendingFactCount: Math.max(0, sourceCount - validChapterIds.length),
  }
}

async function requestFactStatus() {
  try {
    const response = await fetch("/api/facts?status=1")
    const data = (await response.json()) as { chapterIds?: string[] }
    return response.ok ? (data.chapterIds ?? []) : []
  } catch {
    return []
  }
}

function startFactExtraction(
  options: FactExtractionOptions,
  chapters: NovelProject["chapters"],
  workerCount: number
) {
  const now = Date.now()
  options.setIsAnalyzing(true)
  options.setAnalysisProgress({ done: 0, total: chapters.length })
  options.setAnalysisActivity({
    status: "running",
    currentTitle: chapters[0]?.title ?? "",
    currentChapterIndex: chapters[0]?.index ?? 0,
    startedAt: now,
    chapterStartedAt: now,
    inputTokens: 0,
    outputTokens: 0,
    runStats: createEmptyRunStats(),
    agents: Array.from({ length: workerCount }, (_, index) => ({
      id: `factExtract-${index + 1}`,
      label: `事实提取 Agent ${index + 1}`,
      description: "等待分配章节",
      status: "idle",
      startedAt: 0,
      finishedAt: 0,
      elapsedMs: 0,
      detail: "等待分配章节",
    })),
    chapters: chapters.map((chapter) => createChapterRun(chapter)),
    lastHighlights: [],
    logName: "",
  })
}

async function extractChapterFact(
  options: FactExtractionOptions,
  project: NovelProject,
  chapters: NovelProject["chapters"],
  agentId: string
) {
  const startedAt = Date.now()
  const provider = options.settings.providers.find(
    (item) => item.id === options.settings.sceneProviderIds.factExtract
  )
  const providerLabel = provider ? getProviderName(provider) : "按当前绑定"
  const batchLabel = getChapterBatchLabel(chapters)
  const attemptId = `fact-${chapters[0]?.id}-${chapters.at(-1)?.id}-${startedAt}`
  const payload = {
    mode: "factExtract",
    project: { id: project.id, name: project.name, chapters },
  }
  updateFactRunning(
    options,
    chapters,
    agentId,
    attemptId,
    provider?.id,
    provider?.model || providerLabel,
    providerLabel,
    payload,
    startedAt
  )

  try {
    const response = await fetch("/api/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
    if (!response.ok) {
      throw new Error((await readResponseError(response)) || "事实提取失败")
    }
    const data = (await response.json()) as FactExtractResponse
    if (data.mode !== "factExtract" || !data.chapterFact) {
      throw new Error("事实提取返回无效")
    }

    const elapsedMs = Date.now() - startedAt
    const inputTokens = estimateTokens(chapters)
    const outputTokens = estimateTokens(data.chapterFact)
    const completedProvider = options.settings.providers.find(
      (item) => item.id === data.providerId
    )
    finishFactTask(options, {
      agentId,
      chapterIds: chapters.map((chapter) => chapter.id),
      attemptId,
      status: "done",
      elapsedMs,
      message: getAgentDetail(data.chapterFact),
      result: data.chapterFact,
      providerId: data.providerId || provider?.id,
      providerText:
        completedProvider?.model || provider?.model || providerLabel,
    })
    updateRunStats(options, inputTokens, outputTokens, elapsedMs)
    if (!data.cached && data.providerId) {
      options.recordModelStats(
        [data.providerId],
        "done",
        elapsedMs,
        `${batchLabel}事实提取完成`,
        { inputTokens, outputTokens }
      )
    }
    options.setAnalysisProgress((progress) => ({
      ...progress,
      done: progress.done + chapters.length,
    }))
    return true
  } catch (error) {
    const message = error instanceof Error ? error.message : "事实提取失败"
    const elapsedMs = Date.now() - startedAt
    finishFactTask(options, {
      agentId,
      chapterIds: chapters.map((chapter) => chapter.id),
      attemptId,
      status: "error",
      elapsedMs,
      message,
      providerId: provider?.id,
      providerText: provider?.model || providerLabel,
    })
    if (provider) {
      options.recordModelStats([provider.id], "error", elapsedMs, message, {
        inputTokens: estimateTokens(chapters),
      })
    }
    options.setAnalysisProgress((progress) => ({
      ...progress,
      done: progress.done + chapters.length,
    }))
    return false
  }
}

function updateFactRunning(
  options: FactExtractionOptions,
  chapters: NovelProject["chapters"],
  agentId: string,
  attemptId: string,
  providerId: string | undefined,
  providerText: string,
  providerLabel: string,
  request: unknown,
  startedAt: number
) {
  const chapterIds = new Set(chapters.map((chapter) => chapter.id))
  const batchLabel = getChapterBatchLabel(chapters)
  const firstChapter = chapters[0]
  options.setAnalysisActivity((activity) => ({
    ...activity,
    currentTitle: batchLabel,
    currentChapterIndex: firstChapter?.index ?? 0,
    chapterStartedAt: startedAt,
    agents: activity.agents.map((agent) =>
      agent.id === agentId
        ? {
            ...agent,
            description: `${batchLabel} · ${chapters.length} 章`,
            status: "running",
            startedAt,
            finishedAt: 0,
            elapsedMs: 0,
            detail: `正在提取 ${chapters.length} 章事实`,
            request,
            result: undefined,
            providerId,
            providerText,
          }
        : agent
    ),
    chapters: activity.chapters.map((item) =>
      chapterIds.has(item.id)
        ? {
            ...item,
            status: "running",
            attempts: [
              ...item.attempts,
              {
                id: attemptId,
                providerIds: providerId ? [providerId] : [],
                providerLabel,
                status: "running",
                startedAt,
                finishedAt: 0,
                elapsedMs: 0,
                message: "运行中",
              },
            ],
          }
        : item
    ),
  }))
}

function finishFactTask(
  options: FactExtractionOptions,
  task: {
    agentId: string
    chapterIds: string[]
    attemptId: string
    status: "done" | "error"
    elapsedMs: number
    message: string
    result?: unknown
    providerId?: string
    providerText: string
  }
) {
  const finishedAt = Date.now()
  const chapterIds = new Set(task.chapterIds)
  options.setAnalysisActivity((activity) => ({
    ...activity,
    agents: activity.agents.map((agent) =>
      agent.id === task.agentId
        ? {
            ...agent,
            status: task.status,
            finishedAt,
            elapsedMs: task.elapsedMs,
            detail: task.message,
            result: task.result,
            providerId: task.providerId,
            providerText: task.providerText,
          }
        : agent
    ),
    chapters: activity.chapters.map((chapter) =>
      chapterIds.has(chapter.id)
        ? {
            ...chapter,
            status: task.status,
            attempts: chapter.attempts.map((attempt) =>
              attempt.id === task.attemptId
                ? {
                    ...attempt,
                    status: task.status,
                    finishedAt,
                    elapsedMs: task.elapsedMs,
                    message: task.message,
                  }
                : attempt
            ),
          }
        : chapter
    ),
  }))
}

function updateRunStats(
  options: FactExtractionOptions,
  inputTokens: number,
  outputTokens: number,
  elapsedMs: number
) {
  options.setAnalysisActivity((activity) => ({
    ...activity,
    inputTokens: activity.inputTokens + inputTokens,
    outputTokens: activity.outputTokens + outputTokens,
    runStats: addRunStat(
      activity.runStats,
      inputTokens + outputTokens,
      elapsedMs
    ),
  }))
}
