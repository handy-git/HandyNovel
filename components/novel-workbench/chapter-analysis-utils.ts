import { getProviderName } from "@/components/novel-workbench/analysis-format"
import {
  chapterAgentKeys,
  getAgentProviderId,
} from "@/components/novel-workbench/analysis-agent-utils"
import type {
  AnalysisChapterRun,
  ChapterAgentKey,
} from "@/components/novel-workbench/analysis-types"
import type { AiProvider, SceneKey } from "@/lib/app-settings"
import type { Memory, NovelProject } from "@/lib/novel"

export type ChapterAgentResults = Partial<Record<ChapterAgentKey, unknown>>

export type SavedFactData = {
  chapterIds: string[]
  chapterRange: {
    startIndex: number
    endIndex: number
    startTitle: string
    endTitle: string
  }
  sourceHash: string
  extractorVersion: number
  fact: unknown
}

export type AiResponse = {
  mode: "chapterAnalyze" | "continue" | "memoryCompact"
  memory?: Memory
  draft?: { title: string; content: string }
  note?: string
  agents?: Array<{ id: string; label: string; elapsedMs: number }>
  agentResults?: ChapterAgentResults
  chapterFact?: SavedFactData
}

export type AnalyzeStreamEvent = {
  type: "agentStart" | "agentDone" | "agentError" | "done" | "error"
  agent?: string
  label?: string
  description?: string
  elapsedMs?: number
  request?: unknown
  result?: unknown
  error?: string
  mode?: "chapterAnalyze"
  memory?: Memory
  note?: string
  agents?: Array<{ id: string; label: string; elapsedMs: number }>
  chapterFact?: unknown
}

function getChapterLabel(chapter: NovelProject["chapters"][number]) {
  return (
    chapter.title.match(
      /^\s*(第[零〇一二两三四五六七八九十百千万\d]+[章节回卷集部篇])/
    )?.[1] ?? `第${chapter.index}章`
  )
}

export function getChapterBatchLabel(chapters: NovelProject["chapters"]) {
  if (chapters.length === 0) {
    return "当前批次"
  }
  if (chapters.length === 1) {
    return getChapterLabel(chapters[0])
  }
  return `第${chapters[0].index}-${chapters.at(-1)?.index ?? chapters[0].index}章`
}

export function getChapterBatchLogName(chapters: NovelProject["chapters"]) {
  if (chapters.length === 0) {
    return "chapter-batch.json"
  }
  if (chapters.length === 1) {
    return `${chapters[0].id}.json`
  }
  return `chapter-${chapters[0].id}-${chapters.at(-1)?.id ?? chapters[0].id}.json`
}

export function createChapterBatches(
  chapters: NovelProject["chapters"],
  batchSize: number
) {
  const size = Math.max(1, batchSize)
  const batches: NovelProject["chapters"][] = []
  for (let index = 0; index < chapters.length; index += size) {
    batches.push(chapters.slice(index, index + size))
  }
  return batches
}

export function createChapterRun(
  chapter: NovelProject["chapters"][number]
): AnalysisChapterRun {
  return {
    id: chapter.id,
    index: chapter.index,
    title: chapter.title || getChapterLabel(chapter),
    status: "pending",
    attempts: [],
  }
}

export function getAnalyzeAttemptProviderLabel(
  providerIds: string[],
  providers: AiProvider[]
) {
  const names = providerIds.map((providerId) => {
    const provider = providers.find((item) => item.id === providerId)
    return provider ? getProviderName(provider) : providerId
  })
  const uniqueNames = Array.from(new Set(names))
  return uniqueNames.length > 0 ? uniqueNames.join(" / ") : "按当前绑定"
}

export function getAnalyzeAttemptProviderIds(
  providerOverrideId: string | undefined,
  agentIds: ChapterAgentKey[] | undefined,
  sceneProviderIds: Record<SceneKey, string>,
  providers: AiProvider[]
) {
  if (providerOverrideId) {
    return [providerOverrideId]
  }
  const targetAgentIds = agentIds?.length ? agentIds : chapterAgentKeys
  const providerIds = targetAgentIds
    .map((agentId) => getAgentProviderId(agentId, sceneProviderIds, providers))
    .filter((providerId): providerId is string => Boolean(providerId))
  return Array.from(new Set(providerIds))
}

export function cleanChapterBatchError(
  message: string,
  chapters: NovelProject["chapters"]
) {
  return chapters.reduce(
    (current, chapter) => cleanChapterError(current, chapter),
    message
  )
}

export function parseAnalyzeEvent(line: string) {
  try {
    return JSON.parse(line) as AnalyzeStreamEvent
  } catch {
    throw new Error(`AI 搜刮流式返回非 JSON：${line.slice(0, 120)}`)
  }
}

export function isSavedFactData(value: unknown): value is SavedFactData {
  if (!value || typeof value !== "object") {
    return false
  }
  const fact = value as Partial<SavedFactData>
  return (
    Array.isArray(fact.chapterIds) &&
    fact.chapterIds.length > 0 &&
    fact.chapterIds.every((id) => typeof id === "string") &&
    typeof fact.sourceHash === "string" &&
    typeof fact.extractorVersion === "number" &&
    Boolean(fact.fact && typeof fact.fact === "object")
  )
}

export function getFactForChapters(
  fact: SavedFactData | undefined,
  chapters: NovelProject["chapters"]
) {
  if (
    !fact ||
    fact.chapterIds.length !== chapters.length ||
    fact.chapterIds.some((id, index) => id !== chapters[index]?.id)
  ) {
    return undefined
  }
  return fact
}

export function getFactRequestChapters(
  chapters: NovelProject["chapters"],
  fact?: SavedFactData
) {
  return fact
    ? chapters.map((chapter) => ({ ...chapter, content: "" }))
    : chapters
}

function cleanChapterError(
  message: string,
  chapter: NovelProject["chapters"][number]
) {
  const label = getChapterLabel(chapter)
  return !chapter.title || chapter.title === label
    ? message
    : message.replaceAll(chapter.title, label)
}
