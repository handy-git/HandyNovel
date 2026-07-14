import {
  getAgentLabel,
  getAgentProviderId,
  getAvailableProviders,
  getFailedAgentIds,
  getProviderText,
  markAgentsRetrying,
  upsertAgentStatus,
} from "@/components/novel-workbench/analysis-agent-utils"
import {
  addRunStat,
  estimateTokens,
  getProviderName,
} from "@/components/novel-workbench/analysis-format"
import type { ChapterAgentKey } from "@/components/novel-workbench/analysis-types"
import {
  createAnalysisStreamContext,
  type ChapterAnalysisContext,
} from "@/components/novel-workbench/chapter-analysis-context"
import {
  finishChapterBatchAttempt,
  startChapterBatchAttempt,
} from "@/components/novel-workbench/chapter-analysis-run"
import { readAnalyzeStream } from "@/components/novel-workbench/chapter-analysis-stream"
import {
  getAnalyzeAttemptProviderLabel,
  getFactForChapters,
  getFactRequestChapters,
  type AiResponse,
} from "@/components/novel-workbench/chapter-analysis-utils"
import { collectMemoryHighlights } from "@/components/novel-workbench/memory-utils"
import { mergeMemory, type NovelProject } from "@/lib/novel"
import { readResponseError } from "@/lib/response-lines"

type AgentRetryWaiter = {
  agentId: ChapterAgentKey
  providerId: string
  ready: Promise<void>
}

const chapterAgentKeys: ChapterAgentKey[] = [
  "plot",
  "timeline",
  "characters",
  "setting",
  "style",
]

export async function retryFailedAgentsForChapterBatch(
  context: ChapterAnalysisContext,
  current: NovelProject,
  chapters: NovelProject["chapters"],
  retryDelayMs: number
) {
  let latestData: AiResponse | null = null

  while (!context.shouldStopAnalyzeRef.current) {
    const retryAgents = getRetriableAgentIds(context).filter((agentId) =>
      Boolean(getNextAgentRetryProviderId(context, agentId))
    )
    if (retryAgents.length === 0) {
      break
    }

    const nextRetryAt = Date.now() + retryDelayMs
    const waiters = createRetryWaiters(context, retryAgents, nextRetryAt)
    while (waiters.length > 0 && !context.shouldStopAnalyzeRef.current) {
      const ready = await Promise.race(
        waiters.map((waiter) => waiter.ready.then(() => waiter))
      )
      const index = waiters.indexOf(ready)
      if (index >= 0) {
        waiters.splice(index, 1)
      }
      if (context.shouldStopAnalyzeRef.current) {
        break
      }

      try {
        latestData = await retryChapterAgent(
          context,
          current,
          chapters,
          ready.agentId,
          ready.providerId
        )
      } catch {
        // 单个 Agent 失败后继续尝试它的下一个可用模型。
      }
      if (isChapterAgentComplete(context)) {
        return saveRetriedChapterBatch(context, current, chapters, latestData)
      }
    }
  }
  return null
}

export async function retrySingleAgentWithProviders(
  context: ChapterAnalysisContext,
  current: NovelProject,
  chapters: NovelProject["chapters"],
  agentId: ChapterAgentKey,
  retryDelayMs: number
) {
  let latestData: AiResponse | null = null

  while (!context.shouldStopAnalyzeRef.current) {
    const providerId = getNextAgentRetryProviderId(context, agentId)
    if (!providerId) {
      break
    }

    const nextRetryAt = Date.now() + retryDelayMs
    scheduleAgentRetry(context, agentId, providerId, nextRetryAt)
    await context.waitAgentRetry(agentId, nextRetryAt)
    if (context.shouldStopAnalyzeRef.current) {
      break
    }

    try {
      latestData = await retryChapterAgent(
        context,
        current,
        chapters,
        agentId,
        providerId
      )
      return latestData
    } catch {
      // 当前模型失败后继续尝试该 Agent 的下一个可用模型。
    }
  }
  return latestData
}

function createRetryWaiters(
  context: ChapterAnalysisContext,
  agentIds: ChapterAgentKey[],
  nextRetryAt: number
) {
  return agentIds
    .map((agentId) => {
      const providerId = getNextAgentRetryProviderId(context, agentId)
      if (!providerId) {
        return null
      }
      scheduleAgentRetry(context, agentId, providerId, nextRetryAt)
      return {
        agentId,
        providerId,
        ready: context.waitAgentRetry(agentId, nextRetryAt),
      }
    })
    .filter((waiter): waiter is AgentRetryWaiter => Boolean(waiter))
}

function getRetriableAgentIds(context: ChapterAnalysisContext) {
  const failedAgents = getFailedAgentIds(context.analysisAgentsRef.current)
  return failedAgents.length > 0
    ? failedAgents
    : chapterAgentKeys.filter(
        (agentId) => !context.chapterAgentResultsRef.current[agentId]
      )
}

export function rememberAgentProviderAttempts(
  context: ChapterAnalysisContext,
  agentIds: ChapterAgentKey[],
  providerOverrideId?: string
) {
  for (const agentId of agentIds) {
    const providerId =
      providerOverrideId ??
      getAgentProviderId(
        agentId,
        context.settings.sceneProviderIds,
        context.settings.providers
      )
    if (!providerId) {
      continue
    }
    const attempts = context.agentProviderAttemptsRef.current[agentId] ?? []
    if (!attempts.includes(providerId)) {
      context.agentProviderAttemptsRef.current = {
        ...context.agentProviderAttemptsRef.current,
        [agentId]: [...attempts, providerId],
      }
    }
  }
}

function getNextAgentRetryProviderId(
  context: ChapterAnalysisContext,
  agentId: ChapterAgentKey
) {
  const providers = getAvailableProviders(context.settings.providers)
  if (providers.length === 0) {
    return undefined
  }
  const attempts = context.agentProviderAttemptsRef.current[agentId] ?? []
  const lastProviderId =
    attempts.at(-1) ??
    getAgentProviderId(
      agentId,
      context.settings.sceneProviderIds,
      context.settings.providers
    )
  const lastIndex = providers.findIndex(
    (provider) => provider.id === lastProviderId
  )
  const baseIndex = lastIndex >= 0 ? lastIndex : -1

  for (let offset = 1; offset <= providers.length; offset += 1) {
    const provider = providers[(baseIndex + offset) % providers.length]
    if (provider && !attempts.includes(provider.id)) {
      return provider.id
    }
  }
  return undefined
}

function scheduleAgentRetry(
  context: ChapterAnalysisContext,
  agentId: ChapterAgentKey,
  providerId: string,
  nextRetryAt: number
) {
  const provider = context.settings.providers.find(
    (item) => item.id === providerId
  )
  const attempts = context.agentProviderAttemptsRef.current[agentId] ?? []
  const current = context.analysisAgentsRef.current.find(
    (agent) => agent.id === agentId
  )
  const agents = upsertAgentStatus(context.analysisAgentsRef.current, {
    id: agentId,
    label: current?.label ?? getAgentLabel(agentId),
    description: current?.description ?? "",
    status: "error",
    startedAt: current?.startedAt ?? 0,
    finishedAt: Date.now(),
    elapsedMs: current?.elapsedMs ?? 0,
    detail: current?.detail ?? "执行失败",
    retryNextAt: nextRetryAt,
    retryProviderId: providerId,
    retryProviderName: provider ? getProviderName(provider) : providerId,
    retryAttempt: attempts.length + 1,
    retryMax: getAvailableProviders(context.settings.providers).length,
  })
  context.analysisAgentsRef.current = agents
  context.setAnalysisActivity((activity) => ({ ...activity, agents }))
}

async function retryChapterAgent(
  context: ChapterAnalysisContext,
  current: NovelProject,
  chapters: NovelProject["chapters"],
  agentId: ChapterAgentKey,
  providerId: string
) {
  const chapterIds = chapters.map((chapter) => chapter.id)
  const savedFact = getFactForChapters(context.chapterFactRef.current, chapters)
  const payload = {
    mode: "chapterAnalyze",
    stream: true,
    agents: [agentId],
    agentResults: context.chapterAgentResultsRef.current,
    providerOverrideId: providerId,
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
  const attemptId = startChapterBatchAttempt(
    context,
    chapters,
    [providerId],
    getAnalyzeAttemptProviderLabel([providerId], context.settings.providers)
  )
  const recordedStats = new Set<ChapterAgentKey>()
  rememberAgentProviderAttempts(context, [agentId], providerId)
  const agents = markAgentsRetrying(
    context.analysisAgentsRef.current,
    [agentId],
    providerId,
    getProviderText(providerId, context.settings.providers)
  )
  context.analysisAgentsRef.current = agents
  context.setAnalysisActivity((activity) => ({
    ...activity,
    status: context.shouldStopAnalyzeRef.current ? "stopping" : "running",
    chapterStartedAt: startedAt,
    inputTokens: activity.inputTokens + inputTokens,
    agents,
  }))

  try {
    const response = await fetch("/api/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
    if (!response.ok) {
      throw new Error((await readResponseError(response)) || "Agent 重试失败")
    }
    if (!response.body) {
      throw new Error("Agent 重试结果为空")
    }

    const data = await readAnalyzeStream(
      createAnalysisStreamContext(context, (...args) =>
        retrySingleAgentWithProviders(context, ...args)
      ),
      response,
      chapters,
      providerId,
      recordedStats,
      undefined,
      inputTokens
    )
    if (data.mode !== "chapterAnalyze" || !data.memory) {
      throw new Error("Agent 重试结果异常")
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
    }))
    finishChapterBatchAttempt(
      context,
      chapterIds,
      attemptId,
      "done",
      "Agent 重试完成"
    )
    return data
  } catch (error) {
    markRetryFailure(context, agentId, providerId, startedAt, error)
    if (!recordedStats.has(agentId)) {
      context.recordModelStats(
        [providerId],
        "error",
        Date.now() - startedAt,
        error instanceof Error ? error.message : "Agent 重试失败",
        { inputTokens }
      )
    }
    finishChapterBatchAttempt(
      context,
      chapterIds,
      attemptId,
      "error",
      error instanceof Error ? error.message : "Agent 重试失败"
    )
    throw error
  }
}

function markRetryFailure(
  context: ChapterAnalysisContext,
  agentId: ChapterAgentKey,
  providerId: string,
  startedAt: number,
  error: unknown
) {
  const current = context.analysisAgentsRef.current.find(
    (agent) => agent.id === agentId
  )
  const agents = upsertAgentStatus(context.analysisAgentsRef.current, {
    id: agentId,
    label: current?.label ?? getAgentLabel(agentId),
    description: current?.description ?? "",
    status: "error",
    startedAt,
    finishedAt: Date.now(),
    elapsedMs: Date.now() - startedAt,
    detail: error instanceof Error ? error.message : "Agent 重试失败",
    providerId,
    providerText:
      current?.providerText ??
      getProviderText(providerId, context.settings.providers),
    retryNextAt: 0,
    retryProviderId: "",
    retryProviderName: "",
  })
  context.analysisAgentsRef.current = agents
  context.setAnalysisActivity((activity) => ({ ...activity, agents }))
}

function isChapterAgentComplete(context: ChapterAnalysisContext) {
  return chapterAgentKeys.every(
    (agentId) => context.chapterAgentResultsRef.current[agentId]
  )
}

async function saveRetriedChapterBatch(
  context: ChapterAnalysisContext,
  current: NovelProject,
  chapters: NovelProject["chapters"],
  data: AiResponse | null
) {
  if (!data?.memory) {
    return null
  }
  const memory = mergeMemory(current.memory, {
    ...data.memory,
    analyzedChapterIds: [
      ...(data.memory.analyzedChapterIds ?? []),
      ...chapters.map((chapter) => chapter.id),
    ],
  })
  const saved = await context.saveProject({ ...current, memory }, false)
  context.setAnalysisActivity((activity) => ({
    ...activity,
    lastHighlights: collectMemoryHighlights(memory),
  }))
  return saved
}
