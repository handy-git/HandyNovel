import { getProviderName } from "@/components/novel-workbench/analysis-format"
import type {
  AnalysisAgentStatus,
  AnalysisRunStats,
  ChapterAgentKey,
  ContinuationAgentKey,
  RetryableAgentKey,
} from "@/components/novel-workbench/analysis-types"
import type { AiProvider, SceneKey } from "@/lib/app-settings"

export const chapterAgentKeys: ChapterAgentKey[] = [
  "plot",
  "timeline",
  "characters",
  "setting",
  "style",
]

const chapterAgentScenes: Record<ChapterAgentKey, SceneKey> = {
  plot: "plotAnalyze",
  timeline: "timelineAnalyze",
  characters: "characterAnalyze",
  setting: "settingAnalyze",
  style: "styleAnalyze",
}

const chapterAgentLabels: Record<ChapterAgentKey, string> = {
  plot: "剧情 Agent",
  timeline: "时间线 Agent",
  characters: "角色 Agent",
  setting: "设定 Agent",
  style: "风格 Agent",
}

const continuationAgentLabels: Record<ContinuationAgentKey, string> = {
  continuePlan: "章节规划 Agent",
  continueDraft: "正文续写 Agent",
  continueReview: "续写自检 Agent",
  continueRevise: "续写修订 Agent",
}

const continuationAgentDescriptions: Record<ContinuationAgentKey, string> = {
  continuePlan: "规划下一章关键节拍",
  continueDraft: "根据规划和上下文生成正文",
  continueReview: "检查正文承接、设定和计划一致性",
  continueRevise: "仅在自检发现严重问题时修订正文",
}

export function getAgentDetail(result: unknown) {
  if (!result || typeof result !== "object") {
    return "已完成"
  }
  const rawValue = result as Record<string, unknown>
  const value =
    rawValue.fact && typeof rawValue.fact === "object"
      ? (rawValue.fact as Record<string, unknown>)
      : rawValue
  const fields: Array<[string, string]> = [
    ["events", "事件"],
    ["outline", "大纲"],
    ["timeline", "时间线"],
    ["characters", "角色"],
    ["settings", "设定"],
    ["foreshadows", "伏笔"],
    ["style", "风格"],
    ["unresolved", "伏笔"],
    ["goldenFinger", "金手指"],
    ["worldbuilding", "世界观"],
    ["constraints", "约束"],
  ]
  const parts = fields.flatMap(([key, label]) => {
    const items = value[key]
    return Array.isArray(items) && items.length > 0
      ? [`${label} ${items.length}`]
      : []
  })
  return parts.length > 0 ? parts.join(" / ") : "已完成"
}

export function getAgentStatusLabel(status: AnalysisAgentStatus["status"]) {
  return {
    idle: "待命",
    running: "运行中",
    done: "完成",
    error: "异常",
  }[status]
}

export function isChapterAgentKey(value: string): value is ChapterAgentKey {
  return chapterAgentKeys.includes(value as ChapterAgentKey)
}

export function isContinuationAgentKey(
  value: string
): value is ContinuationAgentKey {
  return value in continuationAgentLabels
}

export function isRetryableAgentKey(value: string): value is RetryableAgentKey {
  return (
    value === "memoryCompact" ||
    value === "formatCleanup" ||
    isChapterAgentKey(value) ||
    isContinuationAgentKey(value)
  )
}

function getAgentSceneKey(agentId: ChapterAgentKey) {
  return chapterAgentScenes[agentId]
}

function getContinuationAgentSceneKey(agentId: ContinuationAgentKey) {
  return agentId
}

export function getContinuationAgentProviderId(
  agentId: ContinuationAgentKey,
  sceneProviderIds: Record<SceneKey, string>,
  providers: AiProvider[],
  providerOverrideId?: string
) {
  if (providerOverrideId) {
    return providerOverrideId
  }
  return getAvailableProviderId(
    sceneProviderIds[getContinuationAgentSceneKey(agentId)],
    providers
  )
}

export function getProviderText(
  providerId: string | undefined,
  providers: AiProvider[]
) {
  const provider = providers.find((item) => item.id === providerId)
  return (
    provider?.model || (provider ? getProviderName(provider) : providerId) || ""
  )
}

export function getAgentProviderText(
  agentId: ChapterAgentKey,
  sceneProviderIds: Record<SceneKey, string>,
  providers: AiProvider[],
  providerOverrideId?: string
) {
  return getProviderText(
    getAgentProviderId(
      agentId,
      sceneProviderIds,
      providers,
      providerOverrideId
    ),
    providers
  )
}

export function getAgentProviderId(
  agentId: ChapterAgentKey,
  sceneProviderIds: Record<SceneKey, string>,
  providers: AiProvider[],
  providerOverrideId?: string
) {
  if (providerOverrideId) {
    return providerOverrideId
  }
  return getAvailableProviderId(
    sceneProviderIds[getAgentSceneKey(agentId)],
    providers
  )
}

export function getContinuationAgentLabel(agentId: ContinuationAgentKey) {
  return continuationAgentLabels[agentId]
}

export function getContinuationAgentDescription(agentId: ContinuationAgentKey) {
  return continuationAgentDescriptions[agentId]
}

export function getFailedAgentIds(agents: AnalysisAgentStatus[]) {
  return agents
    .filter((agent) => agent.status === "error" && isChapterAgentKey(agent.id))
    .map((agent) => agent.id as ChapterAgentKey)
}

export function getAvailableProviders(providers: AiProvider[]) {
  return providers.filter((provider) => provider.enabled)
}

export function getOrderedProviders(
  providerId: string,
  providers: AiProvider[]
) {
  const availableProviders = getAvailableProviders(providers)
  const currentIndex = availableProviders.findIndex(
    (provider) => provider.id === providerId
  )
  return currentIndex < 0
    ? availableProviders
    : [
        ...availableProviders.slice(currentIndex),
        ...availableProviders.slice(0, currentIndex),
      ]
}

export function getAgentLabel(agentId: ChapterAgentKey) {
  return chapterAgentLabels[agentId]
}

export function markAgentsRetrying(
  agents: AnalysisAgentStatus[],
  agentIds: ChapterAgentKey[],
  providerId?: string,
  providerText?: string
) {
  const retryIds = new Set(agentIds)
  return agents.map((agent) =>
    retryIds.has(agent.id as ChapterAgentKey)
      ? {
          ...agent,
          status: "running" as const,
          startedAt: Date.now(),
          finishedAt: 0,
          elapsedMs: 0,
          detail: "重试中",
          providerId: providerId || agent.providerId,
          providerText: providerText || agent.providerText,
          retryNextAt: 0,
          retryProviderId: "",
          retryProviderName: "",
        }
      : agent
  )
}

export function createEmptyRunStats(): AnalysisRunStats {
  return {
    count: 0,
    totalTokens: 0,
    totalMs: 0,
    maxTokens: 0,
    maxMs: 0,
  }
}

export function upsertAgentStatus(
  agents: AnalysisAgentStatus[],
  next: AnalysisAgentStatus
) {
  const index = agents.findIndex((agent) => agent.id === next.id)
  if (index < 0) {
    return [...agents, next]
  }

  return agents.map((agent, itemIndex) =>
    itemIndex === index ? { ...agent, ...next } : agent
  )
}

function getAvailableProviderId(providerId: string, providers: AiProvider[]) {
  return providers.some((provider) => provider.id === providerId)
    ? providerId
    : (providers[0]?.id ?? "")
}
