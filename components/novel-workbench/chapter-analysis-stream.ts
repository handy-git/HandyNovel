import type { Dispatch, SetStateAction } from "react"

import {
  getAgentDetail,
  getAgentProviderId,
  getAgentProviderText,
  getAvailableProviders,
  isChapterAgentKey,
  upsertAgentStatus,
} from "@/components/novel-workbench/analysis-agent-utils"
import { estimateTokens } from "@/components/novel-workbench/analysis-format"
import type {
  AnalysisActivity,
  AnalysisAgentStatus,
  ChapterAgentKey,
} from "@/components/novel-workbench/analysis-types"
import {
  cleanChapterBatchError,
  getChapterBatchLabel,
  getFactForChapters,
  isSavedFactData,
  parseAnalyzeEvent,
  type AiResponse,
  type AnalyzeStreamEvent,
  type ChapterAgentResults,
  type SavedFactData,
} from "@/components/novel-workbench/chapter-analysis-utils"
import type { AppSettings } from "@/lib/app-settings"
import type { NovelProject } from "@/lib/novel"
import { readResponseLines } from "@/lib/response-lines"

type RecordModelStats = (
  providerIds: string[],
  status: "done" | "error",
  elapsedMs: number,
  message: string,
  tokens?: { inputTokens?: number; outputTokens?: number }
) => void

export type AnalysisStreamContext = {
  settings: AppSettings
  analysisAgentsRef: { current: AnalysisAgentStatus[] }
  chapterAgentResultsRef: { current: ChapterAgentResults }
  chapterFactRef: { current: SavedFactData | undefined }
  countCharacterAppearancesRef: { current: boolean }
  agentProviderAttemptsRef: {
    current: Partial<Record<ChapterAgentKey, string[]>>
  }
  setAnalysisActivity: Dispatch<SetStateAction<AnalysisActivity>>
  recordModelStats: RecordModelStats
  retrySingleAgentWithProviders: (
    current: NovelProject,
    chapters: NovelProject["chapters"],
    agentId: ChapterAgentKey,
    retryDelayMs: number
  ) => Promise<AiResponse | null>
}

export async function readAnalyzeStream(
  context: AnalysisStreamContext,
  response: Response,
  chapters: NovelProject["chapters"],
  providerOverrideId?: string,
  recordedAgentStats = new Set<ChapterAgentKey>(),
  immediateRetry?: { current: NovelProject; retryDelayMs: number },
  statsInputTokens = 0
) {
  let finalData: AiResponse | null = null
  const activeRetries = new Map<ChapterAgentKey, Promise<AiResponse | null>>()

  for await (const line of readResponseLines(response)) {
    const event = parseAnalyzeEvent(line)
    if (event.type === "agentStart") {
      handleAgentStart(context, event, providerOverrideId)
    } else if (event.type === "agentDone") {
      handleAgentDone(
        context,
        event,
        providerOverrideId,
        recordedAgentStats,
        statsInputTokens
      )
    } else if (event.type === "agentError") {
      handleAgentError(
        context,
        event,
        chapters,
        providerOverrideId,
        recordedAgentStats,
        activeRetries,
        immediateRetry,
        statsInputTokens
      )
    } else if (event.type === "error") {
      const recovered = await handleStreamError(
        context,
        event,
        chapters,
        providerOverrideId,
        recordedAgentStats,
        activeRetries,
        immediateRetry,
        statsInputTokens
      )
      if (recovered) {
        return recovered
      }
    } else if (event.type === "done") {
      if (isSavedFactData(event.chapterFact)) {
        context.chapterFactRef.current = event.chapterFact
      }
      finalData = {
        ...(event as AiResponse),
        agentResults: context.chapterAgentResultsRef.current,
      }
    }
  }

  if (!finalData) {
    throw new Error(
      `${getChapterBatchLabel(chapters)} 分析结果为空，本批次结果未保存`
    )
  }
  return finalData
}

function handleAgentStart(
  context: AnalysisStreamContext,
  event: AnalyzeStreamEvent,
  providerOverrideId?: string
) {
  const provider = getAnalyzeProvider(context, event.agent, providerOverrideId)
  commitAgents(
    context,
    upsertAgentStatus(context.analysisAgentsRef.current, {
      id: event.agent ?? "",
      label: event.label ?? "Agent",
      description: event.description ?? "",
      status: "running",
      startedAt: Date.now(),
      finishedAt: 0,
      elapsedMs: 0,
      detail: "运行中",
      ...provider,
      retryNextAt: 0,
      retryProviderId: "",
      retryProviderName: "",
    })
  )
}

function handleAgentDone(
  context: AnalysisStreamContext,
  event: AnalyzeStreamEvent,
  providerOverrideId: string | undefined,
  recordedAgentStats: Set<ChapterAgentKey>,
  statsInputTokens: number
) {
  if (event.agent === "factExtract" && isSavedFactData(event.result)) {
    context.chapterFactRef.current = event.result
  }
  const chapterAgentId =
    event.agent && isChapterAgentKey(event.agent) ? event.agent : undefined
  if (chapterAgentId) {
    context.chapterAgentResultsRef.current = {
      ...context.chapterAgentResultsRef.current,
      [chapterAgentId]: event.result,
    }
  }

  const current = context.analysisAgentsRef.current.find(
    (agent) => agent.id === event.agent
  )
  const provider = getAnalyzeProvider(context, event.agent, providerOverrideId)
  commitAgents(
    context,
    upsertAgentStatus(context.analysisAgentsRef.current, {
      id: event.agent ?? "",
      label: event.label ?? "Agent",
      description: current?.description ?? "",
      status: "done",
      startedAt: current?.startedAt ?? 0,
      finishedAt: Date.now(),
      elapsedMs: event.elapsedMs ?? 0,
      detail: getAgentDetail(event.result),
      request: event.request,
      result: event.result,
      providerId: current?.providerId || provider.providerId,
      providerText: current?.providerText ?? provider.providerText,
      retryNextAt: 0,
      retryProviderId: "",
      retryProviderName: "",
      retryAttempt: 0,
      retryMax: 0,
    })
  )

  if (chapterAgentId) {
    context.recordModelStats(
      [provider.providerId],
      "done",
      event.elapsedMs ?? 0,
      `${event.label ?? "Agent"} 完成`,
      {
        inputTokens: statsInputTokens,
        outputTokens: estimateTokens(event.result),
      }
    )
    recordedAgentStats.add(chapterAgentId)
  }
}

function handleAgentError(
  context: AnalysisStreamContext,
  event: AnalyzeStreamEvent,
  chapters: NovelProject["chapters"],
  providerOverrideId: string | undefined,
  recordedAgentStats: Set<ChapterAgentKey>,
  activeRetries: Map<ChapterAgentKey, Promise<AiResponse | null>>,
  immediateRetry: { current: NovelProject; retryDelayMs: number } | undefined,
  statsInputTokens: number
) {
  const chapterAgentId =
    event.agent && isChapterAgentKey(event.agent) ? event.agent : undefined
  const current = context.analysisAgentsRef.current.find(
    (agent) => agent.id === event.agent
  )
  const provider = getAnalyzeProvider(context, event.agent, providerOverrideId)
  commitAgents(
    context,
    upsertAgentStatus(context.analysisAgentsRef.current, {
      id: event.agent ?? "",
      label: event.label ?? "Agent",
      description: current?.description ?? "",
      status: "error",
      startedAt: current?.startedAt ?? 0,
      finishedAt: Date.now(),
      elapsedMs: 0,
      detail: event.error ?? "执行失败",
      providerId: current?.providerId || provider.providerId,
      providerText: current?.providerText ?? provider.providerText,
      retryNextAt: 0,
      retryProviderId: "",
      retryProviderName: "",
      retryAttempt: chapterAgentId
        ? (context.agentProviderAttemptsRef.current[chapterAgentId]?.length ??
          0)
        : 0,
      retryMax: getAvailableProviders(context.settings.providers).length,
    })
  )

  if (!chapterAgentId) {
    return
  }
  context.recordModelStats(
    [provider.providerId],
    "error",
    0,
    event.error ?? "执行失败",
    { inputTokens: statsInputTokens }
  )
  recordedAgentStats.add(chapterAgentId)
  if (immediateRetry && !activeRetries.has(chapterAgentId)) {
    activeRetries.set(
      chapterAgentId,
      context.retrySingleAgentWithProviders(
        immediateRetry.current,
        chapters,
        chapterAgentId,
        immediateRetry.retryDelayMs
      )
    )
  }
}

async function handleStreamError(
  context: AnalysisStreamContext,
  event: AnalyzeStreamEvent,
  chapters: NovelProject["chapters"],
  providerOverrideId: string | undefined,
  recordedAgentStats: Set<ChapterAgentKey>,
  activeRetries: Map<ChapterAgentKey, Promise<AiResponse | null>>,
  immediateRetry: { current: NovelProject; retryDelayMs: number } | undefined,
  statsInputTokens: number
) {
  if (activeRetries.size > 0 && immediateRetry) {
    // Agent 重试与主流并行；主流报错前先收拢重试结果，避免丢弃已恢复的完整批次。
    await Promise.allSettled(activeRetries.values())
    if (isChapterAgentComplete(context)) {
      return buildChapterDataFromResults(
        context,
        immediateRetry.current,
        chapters
      )
    }
  }

  const message = event.error ?? "执行失败"
  const failedAgents = context.analysisAgentsRef.current.filter(
    (agent) => agent.status === "running" && isChapterAgentKey(agent.id)
  )
  for (const agent of failedAgents) {
    const agentId = agent.id as ChapterAgentKey
    context.recordModelStats(
      [
        getAgentProviderId(
          agentId,
          context.settings.sceneProviderIds,
          context.settings.providers,
          providerOverrideId
        ),
      ],
      "error",
      agent.startedAt ? Date.now() - agent.startedAt : 0,
      message,
      { inputTokens: statsInputTokens }
    )
    recordedAgentStats.add(agentId)
  }
  commitAgents(
    context,
    context.analysisAgentsRef.current.map((agent) =>
      agent.status === "running"
        ? {
            ...agent,
            status: "error" as const,
            finishedAt: Date.now(),
            detail: message,
            providerText: agent.providerText ?? "",
          }
        : agent
    )
  )
  throw new Error(
    cleanChapterBatchError(
      event.error || "本批次分析失败，结果未保存",
      chapters
    )
  )
}

async function buildChapterDataFromResults(
  context: AnalysisStreamContext,
  current: NovelProject,
  chapters: NovelProject["chapters"]
) {
  const response = await fetch("/api/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: "chapterAnalyze",
      agents: [],
      agentResults: context.chapterAgentResultsRef.current,
      chapterFact: getFactForChapters(context.chapterFactRef.current, chapters),
      countCharacterAppearances: context.countCharacterAppearancesRef.current,
      project: {
        id: current.id,
        name: current.name,
        memory: current.memory,
        chapters,
      },
    }),
  })
  const data = (await response.json()) as AiResponse & { error?: string }
  if (!response.ok || data.mode !== "chapterAnalyze" || !data.memory) {
    throw new Error(data.error || "Agent 重试结果合并失败")
  }
  return data
}

function getAnalyzeProvider(
  context: AnalysisStreamContext,
  agentId: string | undefined,
  providerOverrideId?: string
) {
  if (!agentId || !isChapterAgentKey(agentId)) {
    return { providerId: "", providerText: "" }
  }
  return {
    providerId: getAgentProviderId(
      agentId,
      context.settings.sceneProviderIds,
      context.settings.providers,
      providerOverrideId
    ),
    providerText: getAgentProviderText(
      agentId,
      context.settings.sceneProviderIds,
      context.settings.providers,
      providerOverrideId
    ),
  }
}

function isChapterAgentComplete(context: AnalysisStreamContext) {
  return (
    context.chapterAgentResultsRef.current.plot &&
    context.chapterAgentResultsRef.current.timeline &&
    context.chapterAgentResultsRef.current.characters &&
    context.chapterAgentResultsRef.current.setting &&
    context.chapterAgentResultsRef.current.style
  )
}

function commitAgents(
  context: AnalysisStreamContext,
  agents: AnalysisAgentStatus[]
) {
  context.analysisAgentsRef.current = agents
  context.setAnalysisActivity((activity) => ({ ...activity, agents }))
}
