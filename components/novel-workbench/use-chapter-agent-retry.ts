"use client"

import { useCallback, type Dispatch, type SetStateAction } from "react"
import { toast } from "sonner"

import {
  chapterAgentKeys,
  getAgentDetail,
  getAgentProviderId,
  getProviderText,
  isChapterAgentKey,
  markAgentsRetrying,
  upsertAgentStatus,
} from "@/components/novel-workbench/analysis-agent-utils"
import {
  addRunStat,
  estimateTokens,
} from "@/components/novel-workbench/analysis-format"
import type {
  AnalysisActivity,
  AnalysisAgentStatus,
  ChapterAgentKey,
} from "@/components/novel-workbench/analysis-types"
import {
  readAnalyzeStream,
  type AnalysisStreamContext,
} from "@/components/novel-workbench/chapter-analysis-stream"
import {
  getFactForChapters,
  getFactRequestChapters,
  type ChapterAgentResults,
  type SavedFactData,
} from "@/components/novel-workbench/chapter-analysis-utils"
import { collectMemoryHighlights } from "@/components/novel-workbench/memory-utils"
import type { AppSettings } from "@/lib/app-settings"
import { createEmptyMemory, mergeMemory, type NovelProject } from "@/lib/novel"
import { readResponseError } from "@/lib/response-lines"

type RecordModelStats = AnalysisStreamContext["recordModelStats"]

type ChapterAgentRetryOptions = {
  project: NovelProject | null
  analysisActivity: AnalysisActivity
  settings: AppSettings
  analysisStreamContext: AnalysisStreamContext
  analysisAgentsRef: { current: AnalysisAgentStatus[] }
  chapterAgentResultsRef: { current: ChapterAgentResults }
  chapterFactRef: { current: SavedFactData | undefined }
  countCharacterAppearancesRef: { current: boolean }
  handleActiveAgentRetry: (agentId: string) => boolean
  saveProject: (
    project: NovelProject,
    showToast?: boolean,
    throwOnError?: boolean
  ) => Promise<NovelProject>
  recordModelStats: RecordModelStats
  setAnalysisActivity: Dispatch<SetStateAction<AnalysisActivity>>
}

export function useChapterAgentRetry(options: ChapterAgentRetryOptions) {
  const retryAgent = useCallback(
    async (agentId: string, providerOverrideId?: string) => {
      if (
        !options.project ||
        options.handleActiveAgentRetry(agentId) ||
        !isChapterAgentKey(agentId)
      ) {
        return
      }

      const chapters = getRetryChapters(
        options.project,
        options.analysisActivity
      )
      if (chapters.length === 0) {
        toast.error("没有可重试的章节")
        return
      }

      const payload = createRetryPayload(
        options,
        chapters,
        agentId,
        providerOverrideId
      )
      const startedAt = Date.now()
      const inputTokens = estimateTokens(payload)
      const providerIds = providerOverrideId
        ? [providerOverrideId]
        : [
            getAgentProviderId(
              agentId,
              options.settings.sceneProviderIds,
              options.settings.providers
            ),
          ]
      const recordedStats = new Set<ChapterAgentKey>()
      markRetryStarted(options, agentId, providerIds[0], startedAt, inputTokens)

      try {
        const response = await fetch("/api/ai", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
        if (!response.ok) {
          throw new Error(
            (await readResponseError(response)) || "Agent 重试失败"
          )
        }
        if (!response.body) {
          throw new Error("Agent 重试结果为空")
        }

        const data = await readAnalyzeStream(
          options.analysisStreamContext,
          response,
          chapters,
          providerOverrideId,
          recordedStats,
          undefined,
          inputTokens
        )
        if (data.mode !== "chapterAnalyze" || !data.memory) {
          throw new Error("Agent 重试结果异常")
        }
        const complete = chapterAgentKeys.every(
          (key) => options.chapterAgentResultsRef.current[key]
        )
        const memory = complete
          ? mergeMemory(createEmptyMemory(), {
              ...data.memory,
              analyzedChapterIds: chapters.map((chapter) => chapter.id),
            })
          : options.project.memory
        markRetryDone(
          options,
          agentId,
          memory,
          startedAt,
          inputTokens,
          estimateTokens(data)
        )
        const sourceHash = options.chapterFactRef.current?.sourceHash
        await options.saveProject(
          {
            ...options.project,
            memory,
            chapterAnalysisCheckpoint:
              !complete && sourceHash
                ? {
                    sourceHash,
                    agentResults: options.chapterAgentResultsRef.current,
                  }
                : undefined,
          },
          false,
          true
        )
        const providerName = options.settings.providers.find(
          (provider) => provider.id === providerOverrideId
        )?.name
        toast.success(
          complete
            ? providerName
              ? `已用${providerName}完成重试`
              : "Agent 重试完成"
            : "Agent 重试完成，其余未完成结果已保留"
        )
      } catch (error) {
        markRetryFailed(options, agentId, providerIds[0], startedAt, error)
        if (!recordedStats.has(agentId)) {
          options.recordModelStats(
            providerIds,
            "error",
            Date.now() - startedAt,
            error instanceof Error ? error.message : "Agent 重试失败",
            { inputTokens }
          )
        }
      }
    },
    [options]
  )

  return { retryAgent }
}

function getRetryChapters(project: NovelProject, activity: AnalysisActivity) {
  const runChapterIds = new Set(activity.chapters.map((chapter) => chapter.id))
  const chapters = project.chapters.filter((chapter) =>
    runChapterIds.has(chapter.id)
  )
  const fallback = project.chapters.find(
    (chapter) => chapter.index === activity.currentChapterIndex
  )
  return chapters.length > 0 ? chapters : fallback ? [fallback] : []
}

function createRetryPayload(
  options: ChapterAgentRetryOptions,
  chapters: NovelProject["chapters"],
  agentId: ChapterAgentKey,
  providerOverrideId?: string
) {
  const savedFact = getFactForChapters(options.chapterFactRef.current, chapters)
  return {
    mode: "chapterAnalyze",
    stream: true,
    agents: [agentId],
    agentResults: options.chapterAgentResultsRef.current,
    providerOverrideId,
    project: {
      id: options.project?.id,
      name: options.project?.name,
      memory: createEmptyMemory(),
      chapters: getFactRequestChapters(chapters, savedFact),
    },
    chapterFact: savedFact,
    countCharacterAppearances: options.countCharacterAppearancesRef.current,
  }
}

function markRetryStarted(
  options: ChapterAgentRetryOptions,
  agentId: ChapterAgentKey,
  providerId: string,
  startedAt: number,
  inputTokens: number
) {
  const agents = markAgentsRetrying(
    options.analysisAgentsRef.current,
    [agentId],
    providerId,
    getProviderText(providerId, options.settings.providers)
  )
  options.analysisAgentsRef.current = agents
  options.setAnalysisActivity((activity) => ({
    ...activity,
    status: "running",
    chapterStartedAt: startedAt,
    inputTokens: activity.inputTokens + inputTokens,
    agents,
  }))
}

function markRetryDone(
  options: ChapterAgentRetryOptions,
  agentId: ChapterAgentKey,
  memory: NovelProject["memory"],
  startedAt: number,
  inputTokens: number,
  outputTokens: number
) {
  options.setAnalysisActivity((activity) => {
    const agents = activity.agents.map((agent) =>
      agent.id === agentId
        ? {
            ...agent,
            status: "done" as const,
            finishedAt: Date.now(),
            elapsedMs: Date.now() - startedAt,
            detail: getAgentDetail(
              options.chapterAgentResultsRef.current[agentId]
            ),
            result: options.chapterAgentResultsRef.current[agentId],
          }
        : agent
    )
    options.analysisAgentsRef.current = agents
    return {
      ...activity,
      status: "done",
      outputTokens: activity.outputTokens + outputTokens,
      runStats: addRunStat(
        activity.runStats,
        inputTokens + outputTokens,
        Date.now() - startedAt
      ),
      agents,
      lastHighlights: collectMemoryHighlights(memory),
    }
  })
}

function markRetryFailed(
  options: ChapterAgentRetryOptions,
  agentId: ChapterAgentKey,
  providerId: string,
  startedAt: number,
  error: unknown
) {
  options.setAnalysisActivity((activity) => {
    const current = activity.agents.find((agent) => agent.id === agentId)
    const agents = upsertAgentStatus(activity.agents, {
      id: agentId,
      label: current?.label ?? "Agent",
      description: current?.description ?? "",
      status: "error",
      startedAt,
      finishedAt: Date.now(),
      elapsedMs: Date.now() - startedAt,
      detail: error instanceof Error ? error.message : "Agent 重试失败",
      providerId,
      providerText:
        current?.providerText ??
        getProviderText(providerId, options.settings.providers),
    })
    options.analysisAgentsRef.current = agents
    return { ...activity, status: "done", agents }
  })
}
