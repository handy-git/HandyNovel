"use client"

import {
  useCallback,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react"
import { toast } from "sonner"

import {
  getOrderedProviders,
  getProviderText,
  upsertAgentStatus,
} from "@/components/novel-workbench/analysis-agent-utils"
import {
  addRunStat,
  estimateTokens,
  getProviderName,
} from "@/components/novel-workbench/analysis-format"
import type {
  AnalysisActivity,
  AnalysisCompactRun,
  RetryableAgentKey,
} from "@/components/novel-workbench/analysis-types"
import {
  collectMemoryHighlights,
  createCompactedMemory,
  formatMemoryCountChanges,
} from "@/components/novel-workbench/memory-utils"
import type { AppSettings, WorkspaceSettings } from "@/lib/app-settings"
import type { Memory, NovelProject } from "@/lib/novel"

type RecordModelStats = (
  providerIds: string[],
  status: "done" | "error",
  elapsedMs: number,
  message: string,
  tokens?: { inputTokens?: number; outputTokens?: number }
) => void

type MemoryCompactionOptions = {
  project: NovelProject | null
  settings: AppSettings
  workspaceSettings: WorkspaceSettings
  isAnalyzing: boolean
  isWriting: boolean
  agentRetryNowRef: {
    current: Partial<Record<RetryableAgentKey, () => void>>
  }
  setProject: (project: NovelProject | null) => void
  saveProject: (
    project: NovelProject,
    showToast?: boolean
  ) => Promise<NovelProject>
  recordModelStats: RecordModelStats
  waitAgentRetry: (
    agentId: RetryableAgentKey,
    nextRetryAt: number
  ) => Promise<void>
  setAnalysisActivity: Dispatch<SetStateAction<AnalysisActivity>>
}

export function useMemoryCompactionController(
  options: MemoryCompactionOptions
) {
  const [isCompacting, setIsCompacting] = useState(false)

  const compactMemoryAndSave = useCallback(
    async (project: NovelProject, source: "auto" | "manual") => {
      setIsCompacting(true)
      const compactRunId = startCompactRun(
        project,
        source,
        options.setAnalysisActivity
      )
      const providers = getOrderedProviders(
        options.settings.sceneProviderIds.memoryCompact,
        options.settings.providers
      )
      const retryDelayMs =
        Math.max(1, options.workspaceSettings.analyzeRetryDelaySeconds) * 1000
      let lastMessage =
        providers.length > 0 ? "记忆梳理失败" : "没有启用的记忆梳理模型"

      try {
        for (const [index, provider] of providers.entries()) {
          const startedAt = Date.now()
          const payload = createCompactionPayload(project, provider.id)
          const inputTokens = estimateTokens(payload)
          setCompactionRunning(
            options,
            source,
            provider.id,
            startedAt,
            inputTokens
          )

          try {
            const result = await requestCompaction(payload)
            const outputTokens = estimateTokens(result)
            const memory = createCompactedMemory(project.memory, result.memory)
            const summary = formatMemoryCountChanges(project.memory, memory)
            finishCompactRun(
              compactRunId,
              "done",
              summary,
              options.setAnalysisActivity
            )
            setCompactionDone(
              options,
              source,
              provider.id,
              startedAt,
              inputTokens,
              outputTokens,
              memory,
              summary
            )
            const saved = await options.saveProject(
              { ...project, memory },
              false
            )
            options.recordModelStats(
              [provider.id],
              "done",
              Date.now() - startedAt,
              summary,
              { inputTokens, outputTokens }
            )
            toast.success(
              source === "auto"
                ? `已自动梳理记忆：${summary}`
                : `记忆梳理完成：${summary}`
            )
            return saved
          } catch (error) {
            lastMessage =
              error instanceof Error ? error.message : "记忆梳理失败"
            options.recordModelStats(
              [provider.id],
              "error",
              Date.now() - startedAt,
              lastMessage,
              { inputTokens }
            )
            const nextProvider = providers[index + 1]
            if (!nextProvider) {
              break
            }

            const nextRetryAt = Date.now() + retryDelayMs
            setCompactionRetry(
              options,
              source,
              provider.id,
              nextProvider.id,
              startedAt,
              nextRetryAt,
              index + 2,
              providers.length,
              lastMessage
            )
            await options.waitAgentRetry("memoryCompact", nextRetryAt)
          }
        }

        finishCompactRun(
          compactRunId,
          "error",
          lastMessage,
          options.setAnalysisActivity
        )
        setCompactionFailed(options, source, lastMessage)
        return project
      } finally {
        setIsCompacting(false)
        delete options.agentRetryNowRef.current.memoryCompact
      }
    },
    [options]
  )

  const compactMemoryManually = useCallback(async () => {
    if (
      !options.project ||
      options.isAnalyzing ||
      options.isWriting ||
      isCompacting
    ) {
      return
    }
    options.setProject(await compactMemoryAndSave(options.project, "manual"))
  }, [compactMemoryAndSave, isCompacting, options])

  return { isCompacting, compactMemoryAndSave, compactMemoryManually }
}

function createCompactionPayload(project: NovelProject, providerId: string) {
  return {
    mode: "memoryCompact",
    providerOverrideId: providerId,
    project: {
      id: project.id,
      name: project.name,
      memory: project.memory,
      recentChapters: project.chapters.slice(-5),
    },
  }
}

async function requestCompaction(payload: unknown) {
  const response = await fetch("/api/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  const data = (await response.json()) as {
    mode?: string
    memory?: Memory
    error?: string
  }
  if (!response.ok || data.mode !== "memoryCompact" || !data.memory) {
    throw new Error(data.error || "记忆梳理失败")
  }
  return { ...data, memory: data.memory }
}

function startCompactRun(
  project: NovelProject,
  source: "auto" | "manual",
  setActivity: Dispatch<SetStateAction<AnalysisActivity>>
) {
  const startedAt = Date.now()
  const latestId = project.memory.analyzedChapterIds.at(-1)
  const afterChapter = project.chapters.find(
    (chapter) => chapter.id === latestId
  )
  const compactRun: AnalysisCompactRun = {
    id: `compact-${startedAt}`,
    source,
    afterChapterIndex: afterChapter?.index ?? 0,
    afterChapterTitle: afterChapter?.title ?? "",
    analyzedCount: project.memory.analyzedChapterIds.length,
    status: "running",
    startedAt,
    finishedAt: 0,
    elapsedMs: 0,
    message: "梳理中",
  }
  setActivity((activity) => ({
    ...activity,
    compactions: [...activity.compactions, compactRun],
  }))
  return compactRun.id
}

function finishCompactRun(
  compactRunId: string,
  status: "done" | "error",
  message: string,
  setActivity: Dispatch<SetStateAction<AnalysisActivity>>
) {
  const finishedAt = Date.now()
  setActivity((activity) => ({
    ...activity,
    compactions: activity.compactions.map((compact) =>
      compact.id === compactRunId
        ? {
            ...compact,
            status,
            finishedAt,
            elapsedMs: finishedAt - compact.startedAt,
            message,
          }
        : compact
    ),
  }))
}

function setCompactionRunning(
  options: MemoryCompactionOptions,
  source: "auto" | "manual",
  providerId: string,
  startedAt: number,
  inputTokens: number
) {
  options.setAnalysisActivity((activity) => ({
    ...activity,
    status: "running",
    currentTitle: "记忆梳理",
    currentChapterIndex: 0,
    chapterStartedAt: startedAt,
    inputTokens: activity.inputTokens + inputTokens,
    agents: upsertAgentStatus(activity.agents, {
      ...createCompactionAgent(options, source, providerId, startedAt),
      status: "running",
      detail: "校准长期记忆状态并永久保留已有内容",
    }),
    logName: "memory-compact.json",
  }))
}

function setCompactionDone(
  options: MemoryCompactionOptions,
  source: "auto" | "manual",
  providerId: string,
  startedAt: number,
  inputTokens: number,
  outputTokens: number,
  memory: Memory,
  summary: string
) {
  options.setAnalysisActivity((activity) => ({
    ...activity,
    outputTokens: activity.outputTokens + outputTokens,
    runStats: addRunStat(
      activity.runStats,
      inputTokens + outputTokens,
      Date.now() - startedAt
    ),
    agents: upsertAgentStatus(activity.agents, {
      ...createCompactionAgent(options, source, providerId, startedAt),
      status: "done",
      finishedAt: Date.now(),
      elapsedMs: Date.now() - startedAt,
      detail: summary,
    }),
    lastHighlights: collectMemoryHighlights(memory),
    logName: "memory-compact.json",
  }))
}

function setCompactionRetry(
  options: MemoryCompactionOptions,
  source: "auto" | "manual",
  providerId: string,
  nextProviderId: string,
  startedAt: number,
  nextRetryAt: number,
  retryAttempt: number,
  retryMax: number,
  message: string
) {
  const nextProvider = options.settings.providers.find(
    (provider) => provider.id === nextProviderId
  )
  options.setAnalysisActivity((activity) => ({
    ...activity,
    agents: upsertAgentStatus(activity.agents, {
      ...createCompactionAgent(options, source, providerId, startedAt),
      status: "error",
      finishedAt: Date.now(),
      elapsedMs: Date.now() - startedAt,
      detail: message,
      retryNextAt: nextRetryAt,
      retryProviderId: nextProviderId,
      retryProviderName: nextProvider ? getProviderName(nextProvider) : "",
      retryAttempt,
      retryMax,
    }),
  }))
}

function setCompactionFailed(
  options: MemoryCompactionOptions,
  source: "auto" | "manual",
  message: string
) {
  const now = Date.now()
  options.setAnalysisActivity((activity) => ({
    ...activity,
    agents: upsertAgentStatus(activity.agents, {
      ...createCompactionAgent(options, source, "", now),
      status: "error",
      finishedAt: now,
      detail: message,
    }),
  }))
}

function createCompactionAgent(
  options: MemoryCompactionOptions,
  source: "auto" | "manual",
  providerId: string,
  startedAt: number
) {
  return {
    id: "memoryCompact",
    label: "记忆梳理 Agent",
    description: source === "auto" ? "按间隔自动整理" : "手动整理当前记忆",
    startedAt,
    finishedAt: 0,
    elapsedMs: 0,
    providerId,
    providerText: providerId
      ? getProviderText(providerId, options.settings.providers)
      : "",
    retryNextAt: 0,
    retryProviderId: "",
    retryProviderName: "",
  }
}
