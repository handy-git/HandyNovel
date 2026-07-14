"use client"

import {
  useCallback,
  useEffect,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react"
import { toast } from "sonner"

import { createEmptyRunStats } from "@/components/novel-workbench/analysis-agent-utils"
import {
  addRunStat,
  estimateTokens,
  getProviderName,
} from "@/components/novel-workbench/analysis-format"
import type { AnalysisActivity } from "@/components/novel-workbench/analysis-types"
import { createChapterRun } from "@/components/novel-workbench/chapter-analysis-utils"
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

    const validIds = new Set(await refreshStatus())
    const sourceChapters = project.chapters.slice(0, project.sourceChapterCount)
    const chapters = sourceChapters
      .filter((chapter) => !validIds.has(chapter.id))
      .slice(0, Math.max(1, options.workspaceSettings.factExtractChapterCount))
    if (chapters.length === 0) {
      toast("全部章节事实均为最新")
      return
    }

    startFactExtraction(options, chapters)
    setIsExtractingFacts(true)
    let cursor = 0
    let failed = 0
    const workerCount = Math.min(
      chapters.length,
      Math.max(1, options.workspaceSettings.factExtractConcurrency)
    )

    async function runWorker() {
      while (cursor < chapters.length) {
        const chapter = chapters[cursor]
        cursor += 1
        if (!(await extractChapterFact(options, currentProject, chapter))) {
          failed += 1
        }
      }
    }

    try {
      await Promise.all(Array.from({ length: workerCount }, runWorker))
      await refreshStatus()
      options.setAnalysisActivity((activity) => ({
        ...activity,
        status: "done",
      }))
      if (failed > 0) {
        toast.warning(`事实提取完成，${failed} 章失败`)
      } else {
        toast.success(`已提取 ${chapters.length} 章事实`)
      }
    } finally {
      setIsExtractingFacts(false)
      options.setIsAnalyzing(false)
    }
  }, [options, refreshStatus])

  const sourceCount = options.project?.sourceChapterCount ?? 0

  return {
    extractFacts,
    isExtractingFacts,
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
  chapters: NovelProject["chapters"]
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
    agents: [],
    chapters: chapters.map((chapter) => createChapterRun(chapter)),
    lastHighlights: [],
    logName: "",
  })
}

async function extractChapterFact(
  options: FactExtractionOptions,
  project: NovelProject,
  chapter: NovelProject["chapters"][number]
) {
  const startedAt = Date.now()
  const provider = options.settings.providers.find(
    (item) => item.id === options.settings.sceneProviderIds.factExtract
  )
  const providerLabel = provider ? getProviderName(provider) : "按当前绑定"
  const attemptId = `fact-${chapter.id}-${startedAt}`
  updateChapterRunning(options, chapter, attemptId, providerLabel, startedAt)

  try {
    const response = await fetch("/api/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "factExtract",
        project: { id: project.id, name: project.name, chapters: [chapter] },
      }),
    })
    if (!response.ok) {
      throw new Error((await readResponseError(response)) || "事实提取失败")
    }
    const data = (await response.json()) as FactExtractResponse
    if (data.mode !== "factExtract" || !data.chapterFact) {
      throw new Error("事实提取返回无效")
    }

    const elapsedMs = Date.now() - startedAt
    const inputTokens = estimateTokens(chapter)
    const outputTokens = estimateTokens(data.chapterFact)
    finishChapter(options, chapter.id, attemptId, "done", elapsedMs, "已完成")
    updateRunStats(options, inputTokens, outputTokens, elapsedMs)
    if (!data.cached && data.providerId) {
      options.recordModelStats(
        [data.providerId],
        "done",
        elapsedMs,
        "事实提取完成",
        { inputTokens, outputTokens }
      )
    }
    options.setAnalysisProgress((progress) => ({
      ...progress,
      done: progress.done + 1,
    }))
    return true
  } catch (error) {
    const message = error instanceof Error ? error.message : "事实提取失败"
    const elapsedMs = Date.now() - startedAt
    finishChapter(options, chapter.id, attemptId, "error", elapsedMs, message)
    if (provider) {
      options.recordModelStats([provider.id], "error", elapsedMs, message, {
        inputTokens: estimateTokens(chapter),
      })
    }
    options.setAnalysisProgress((progress) => ({
      ...progress,
      done: progress.done + 1,
    }))
    return false
  }
}

function updateChapterRunning(
  options: FactExtractionOptions,
  chapter: NovelProject["chapters"][number],
  attemptId: string,
  providerLabel: string,
  startedAt: number
) {
  options.setAnalysisActivity((activity) => ({
    ...activity,
    currentTitle: chapter.title,
    currentChapterIndex: chapter.index,
    chapterStartedAt: startedAt,
    chapters: activity.chapters.map((item) =>
      item.id === chapter.id
        ? {
            ...item,
            status: "running",
            attempts: [
              ...item.attempts,
              {
                id: attemptId,
                providerIds: [],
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

function finishChapter(
  options: FactExtractionOptions,
  chapterId: string,
  attemptId: string,
  status: "done" | "error",
  elapsedMs: number,
  message: string
) {
  const finishedAt = Date.now()
  options.setAnalysisActivity((activity) => ({
    ...activity,
    chapters: activity.chapters.map((chapter) =>
      chapter.id === chapterId
        ? {
            ...chapter,
            status,
            attempts: chapter.attempts.map((attempt) =>
              attempt.id === attemptId
                ? {
                    ...attempt,
                    status,
                    finishedAt,
                    elapsedMs,
                    message,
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
