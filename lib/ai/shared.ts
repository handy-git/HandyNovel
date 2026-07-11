import OpenAI from "openai"
import type {
  ChatCompletion,
  ChatCompletionChunk,
  ChatCompletionCreateParamsNonStreaming,
} from "openai/resources/chat/completions"
import { z } from "zod"

import {
  buildContinuation,
  characterRoles,
  type CharacterProfile,
  type Draft,
  type Memory,
  type MemoryItem,
} from "@/lib/novel"
import {
  getAppSettings,
  getProviderForScene,
  type AiProvider,
  type SceneKey,
} from "@/lib/app-settings"
import { appendAgentLog } from "@/lib/workspace"

export const characterSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  aliases: z.array(z.string()).optional(),
  role: z.enum(characterRoles),
  disabled: z.boolean().optional(),
  appearanceCount: z.number().int().min(1).optional(),
  summary: z.string().optional(),
  appearance: z.string().optional(),
  personality: z.string().optional(),
  motivation: z.string().optional(),
  relationships: z.array(z.string()).optional(),
  abilities: z.array(z.string()).optional(),
  status: z.string().optional(),
  firstSeen: z.string().optional(),
  lastSeen: z.string().optional(),
  notes: z.array(z.string()).optional(),
})

export const memoryItemSchema = z.object({
  id: z.string().optional(),
  text: z.string().min(1),
  firstSeen: z.string().min(1),
  lastSeen: z.string().min(1),
  status: z.enum(["进行中", "已解决", "已废弃"]),
  importance: z.number().min(1).max(5),
})

export const chapterFactCharacterSchema = z.object({
  name: z.string(),
  aliases: z.array(z.string()).optional(),
  role: z.enum(characterRoles),
  appearance: z.string().optional(),
  appearanceCount: z.number().int().min(1),
  changes: z.array(z.string()).optional(),
  relationships: z.array(z.string()).optional(),
  abilities: z.array(z.string()).optional(),
  status: z.string().optional(),
})

export const chapterFactSchema = z.object({
  summary: z.string(),
  events: z.array(z.string()),
  timeline: z.array(z.string()),
  characters: z.array(chapterFactCharacterSchema),
  settings: z.array(z.string()),
  foreshadows: z.array(z.string()),
  goldenFinger: z.array(z.string()),
  worldbuilding: z.array(z.string()),
  constraints: z.array(z.string()),
  style: z.array(z.string()),
  warnings: z.array(z.string()),
})

export const savedChapterFactSchema = z
  .object({
    batchIndex: z.number().optional(),
    chapterIds: z.array(z.string()).min(1),
    chapterRange: z.object({
      startIndex: z.number(),
      endIndex: z.number(),
      startTitle: z.string(),
      endTitle: z.string(),
    }),
    sourceHash: z.string(),
    extractorVersion: z.number(),
    fact: z.record(z.string(), z.unknown()),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
  })
  .passthrough()

export const chapterSchema = z.object({
  id: z.string(),
  index: z.number(),
  title: z.string(),
  content: z.string(),
  wordCount: z.number().optional(),
})

export const draftSchema = z.object({
  title: z.string(),
  content: z.string(),
})

export const memorySchema = z.object({
  summary: z.string(),
  outline: z.array(memoryItemSchema),
  characters: z.array(characterSchema),
  style: z.array(memoryItemSchema),
  timeline: z.array(memoryItemSchema),
  unresolved: z.array(memoryItemSchema),
  goldenFinger: z.array(memoryItemSchema),
  worldbuilding: z.array(memoryItemSchema),
  constraints: z.array(memoryItemSchema),
  analyzedChapterIds: z.array(z.string()).optional(),
})

export const projectPayloadSchema = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
  targetWords: z.number().optional(),
  recentChapterCount: z.number().optional(),
  continuePrompt: z.string().optional(),
  continuePrompts: z
    .object({
      continue: z.string().optional(),
      continuePlan: z.string().optional(),
      continueDraft: z.string().optional(),
      continueReview: z.string().optional(),
      continueRevise: z.string().optional(),
    })
    .optional(),
  focusCharacterIds: z.array(z.string()).optional(),
  memory: memorySchema.optional(),
  chapter: chapterSchema.optional(),
  chapters: z.array(chapterSchema).optional(),
  recentChapters: z.array(chapterSchema).optional(),
  currentDraft: draftSchema.optional(),
})

export const chapterAnalyzeResponseSchema = z.object({
  mode: z.literal("chapterAnalyze"),
  memory: memorySchema,
  note: z.string().optional(),
})

export const memoryCompactResponseSchema = z.object({
  mode: z.literal("memoryCompact"),
  memory: memorySchema,
  note: z.string().optional(),
})

export const continueResponseSchema = z.object({
  mode: z.literal("continue"),
  draft: draftSchema,
  note: z.string().optional(),
})

export type ProjectPayload = z.infer<typeof projectPayloadSchema>
export type PromptCharacter = z.infer<typeof characterSchema>
export type ChapterFact = z.infer<typeof chapterFactSchema>
export type SavedChapterFact = z.infer<typeof savedChapterFactSchema>
export type AiResponse =
  | z.infer<typeof chapterAnalyzeResponseSchema>
  | z.infer<typeof memoryCompactResponseSchema>
  | z.infer<typeof continueResponseSchema>

export const fallbackMemory: Memory = {
  summary: "暂无全局记忆。",
  outline: [],
  characters: [],
  style: [],
  timeline: [],
  unresolved: [],
  goldenFinger: [],
  worldbuilding: [],
  constraints: [],
  analyzedChapterIds: [],
}

export const defaultThinking = { thinking: { type: "disabled" } } as const

export class AiResponseFormatError extends Error {
  rawResponse: string

  constructor(message: string, rawResponse: string) {
    super(message)
    this.name = "AiResponseFormatError"
    this.rawResponse = rawResponse
  }
}

export type AiAgentLogContext = {
  group: "chapterAnalyze" | "continuation"
  agentId: string
  agentLabel: string
  projectId?: string
  chapterId?: string
  chapterTitle?: string
}

export async function createClient(
  scene: SceneKey,
  selectedProvider?: AiProvider
) {
  const provider = selectedProvider ?? (await getProviderForScene(scene))

  if (!provider) {
    throw new Error("未配置当前场景的 AI 模型")
  }

  return createProviderClient(provider)
}

export function createProviderClient(provider: AiProvider) {
  return new OpenAI({
    apiKey: provider.apiKey || "ollama",
    baseURL: normalizeBaseUrl(provider.baseUrl),
  })
}

export async function createChatCompletionText(
  client: OpenAI,
  body: ChatCompletionCreateParamsNonStreaming,
  scene: string
) {
  const completion = await client.chat.completions.create({
    ...body,
    stream: false,
  })

  return getChatCompletionText(completion, scene)
}

export async function createLoggedChatCompletionText(
  client: OpenAI,
  body: ChatCompletionCreateParamsNonStreaming,
  scene: string,
  logContext: AiAgentLogContext
): Promise<string>
export async function createLoggedChatCompletionText<T>(
  client: OpenAI,
  body: ChatCompletionCreateParamsNonStreaming,
  scene: string,
  logContext: AiAgentLogContext,
  parseContent: (content: string) => T
): Promise<T>
export async function createLoggedChatCompletionText<T>(
  client: OpenAI,
  body: ChatCompletionCreateParamsNonStreaming,
  scene: string,
  logContext: AiAgentLogContext,
  parseContent?: (content: string) => T
) {
  const startedAt = new Date().toISOString()
  let rawResponse = ""
  let content = ""

  try {
    const { data, response } = await client.chat.completions
      .create({
        ...body,
        stream: false,
      })
      .withResponse()
    rawResponse = (await readResponseText(response)) || stringifyRaw(data)
    content = getChatCompletionText(data, scene)
    const parsed = parseContent ? parseContent(content) : content
    await appendAgentLog({
      ...logContext,
      status: "success",
      request: body,
      response: {
        content,
        rawResponse,
        parsed,
      },
      startedAt,
      endedAt: new Date().toISOString(),
    })

    return parsed
  } catch (error) {
    await appendAgentLog({
      ...logContext,
      status: "error",
      request: body,
      response: {
        content,
        rawResponse,
      },
      error,
      startedAt,
      endedAt: new Date().toISOString(),
    })
    throw error
  }
}

export async function createChatCompletionTextWithRaw(
  client: OpenAI,
  body: ChatCompletionCreateParamsNonStreaming,
  scene: string
) {
  const { data, response } = await client.chat.completions
    .create({
      ...body,
      stream: false,
    })
    .withResponse()
  const rawResponse = (await readResponseText(response)) || stringifyRaw(data)

  try {
    return {
      content: getChatCompletionText(data, scene),
      rawResponse,
    }
  } catch (error) {
    if (error instanceof Error) {
      throw new AiResponseFormatError(error.message, rawResponse)
    }
    throw new AiResponseFormatError(`${scene}返回格式异常`, rawResponse)
  }
}

export function getChatCompletionText(
  completion: ChatCompletion,
  scene: string
) {
  const choices = (completion as { choices?: unknown }).choices
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new Error(`${scene}返回缺少 choices，请检查模型接口兼容性`)
  }

  const first = choices[0]
  if (!first || typeof first !== "object") {
    throw new Error(`${scene}返回 choices 格式异常，请检查模型接口兼容性`)
  }

  const message = (first as { message?: unknown }).message
  if (!message || typeof message !== "object") {
    throw new Error(`${scene}返回缺少 message，请检查模型接口兼容性`)
  }

  const content = normalizeMessageContent(
    (message as { content?: unknown }).content
  )
  if (!content) {
    throw new Error(`${scene}返回为空，请稍后重试`)
  }

  return content
}

export function getChatCompletionDelta(chunk: ChatCompletionChunk) {
  const choices = (chunk as { choices?: unknown }).choices
  if (!Array.isArray(choices) || choices.length === 0) {
    return ""
  }

  const first = choices[0]
  if (!first || typeof first !== "object") {
    return ""
  }

  const delta = (first as { delta?: unknown }).delta
  if (!delta || typeof delta !== "object") {
    return ""
  }

  const content = (delta as { content?: unknown }).content
  if (typeof content === "string") {
    return content
  }

  if (!Array.isArray(content)) {
    return ""
  }

  return content
    .map((item) => {
      if (!item || typeof item !== "object") {
        return ""
      }

      const text = (item as { text?: unknown }).text
      return typeof text === "string" ? text : ""
    })
    .join("")
}

export async function getProviderById(providerId: string) {
  const settings = await getAppSettings()

  return settings.providers.find((provider) => provider.id === providerId)
}

export function isProviderReady(
  provider: AiProvider | undefined
): provider is AiProvider {
  return Boolean(provider?.apiKey || isOllamaUrl(provider?.baseUrl))
}

export function parseAiJson(content: string, scene: string) {
  const text = stripJsonFence(content)
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`${scene}返回非 JSON：${text.slice(0, 120)}`)
  }
}

export function normalizeReturnedMemory(
  memory: z.infer<typeof memorySchema>
): Memory {
  return {
    summary: memory.summary,
    outline: normalizeReturnedMemoryItems(memory.outline),
    characters: memory.characters.map((character) => ({
      id: character.id || createId(character.name),
      name: character.name,
      aliases: character.aliases ?? [],
      role: character.role,
      disabled: character.disabled ?? false,
      appearanceCount: character.appearanceCount ?? 1,
      summary: character.summary ?? "",
      appearance: character.appearance ?? "",
      personality: character.personality ?? "",
      motivation: character.motivation ?? "",
      relationships: character.relationships ?? [],
      abilities: character.abilities ?? [],
      status: character.status ?? "",
      firstSeen: character.firstSeen ?? "",
      lastSeen: character.lastSeen ?? "",
      notes: character.notes ?? [],
    })) satisfies CharacterProfile[],
    style: normalizeReturnedMemoryItems(memory.style),
    timeline: normalizeReturnedMemoryItems(memory.timeline),
    unresolved: normalizeReturnedMemoryItems(memory.unresolved),
    goldenFinger: normalizeReturnedMemoryItems(memory.goldenFinger),
    worldbuilding: normalizeReturnedMemoryItems(memory.worldbuilding),
    constraints: normalizeReturnedMemoryItems(memory.constraints),
    analyzedChapterIds: memory.analyzedChapterIds ?? [],
  }
}

export function normalizeReturnedCharacters(
  characters: z.infer<typeof characterSchema>[]
): CharacterProfile[] {
  return characters.map((character) => ({
    id: character.id || createId(character.name),
    name: character.name,
    aliases: character.aliases ?? [],
    role: character.role,
    disabled: character.disabled ?? false,
    appearanceCount: character.appearanceCount ?? 1,
    summary: character.summary ?? "",
    appearance: character.appearance ?? "",
    personality: character.personality ?? "",
    motivation: character.motivation ?? "",
    relationships: character.relationships ?? [],
    abilities: character.abilities ?? [],
    status: character.status ?? "",
    firstSeen: character.firstSeen ?? "",
    lastSeen: character.lastSeen ?? "",
    notes: character.notes ?? [],
  }))
}

export function createReturnedMemoryItem(
  item: z.infer<typeof memoryItemSchema> | string,
  chapterTitle = ""
): MemoryItem {
  if (typeof item === "string") {
    const text = item.trim()
    return {
      id: createId(text),
      text,
      firstSeen: chapterTitle,
      lastSeen: chapterTitle,
      status: "进行中",
      importance: 3,
    }
  }

  const text = item.text.trim()
  return {
    id: item.id || createId(text),
    text,
    firstSeen: item.firstSeen || chapterTitle,
    lastSeen: item.lastSeen || item.firstSeen || chapterTitle,
    status: item.status,
    importance: item.importance,
  }
}

export function formatPromptMemoryItems(
  items: z.infer<typeof memoryItemSchema>[]
) {
  return items.map((item) => {
    const normalized = createReturnedMemoryItem(item)
    return {
      内容: normalized.text,
      首次: normalized.firstSeen || "待补充",
      最近: normalized.lastSeen || "待补充",
      状态: normalized.status,
      重要度: normalized.importance ?? 3,
    }
  })
}

export function formatActiveMemoryItems(
  items: z.infer<typeof memoryItemSchema>[]
) {
  const active = items.filter((item) => (item.status ?? "进行中") === "进行中")

  return active.map((item) => {
    const normalized = createReturnedMemoryItem(item)
    return {
      内容: normalized.text,
      首次: normalized.firstSeen || "待补充",
      最近: normalized.lastSeen || "待补充",
      状态: normalized.status,
      重要度: normalized.importance ?? 3,
    }
  })
}

export function getFocusedCharacters(
  project: ProjectPayload | undefined,
  characters: PromptCharacter[]
) {
  const ids = project?.focusCharacterIds ?? []
  if (ids.length === 0 || characters.length === 0) {
    return []
  }

  const map = new Map(
    characters
      .filter((character) => character.id)
      .map((character) => [character.id, character])
  )
  return ids.map((id) => map.get(id)).filter(Boolean) as PromptCharacter[]
}

export function getFocusCharacterPrompt(project: ProjectPayload | undefined) {
  const memory = project?.memory ?? fallbackMemory
  const focusedCharacters = getFocusedCharacters(
    project,
    memory.characters.filter((character) => !character.disabled)
  )
  if (focusedCharacters.length === 0) {
    return "角色出场倾向：无指定，按剧情自然安排。"
  }

  return [
    "角色出场倾向：",
    `按选择顺序适度提高以下角色的出场率：${focusedCharacters
      .map((character, index) => `${index + 1}. ${character.name}`)
      .join("；")}。`,
    "这只是出场概率倾向，不要写成只有这些角色出场，也不要为出场牺牲剧情逻辑。",
  ].join("\n")
}

export function mockContinue(
  project?: ProjectPayload
): Extract<AiResponse, { mode: "continue" }> {
  const draft = buildContinuation({
    id: "模拟项目",
    name: project?.name ?? "当前小说",
    sourceName: "",
    importedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    chapters:
      project?.recentChapters?.map((chapter) => ({
        ...chapter,
        wordCount:
          chapter.wordCount ?? chapter.content.replace(/\s/g, "").length,
      })) ?? [],
    activeChapterId: "",
    memory: project?.memory
      ? normalizeReturnedMemory(project.memory)
      : fallbackMemory,
    draft: project?.currentDraft ?? { title: "续写", content: "" },
  })

  return { mode: "continue", draft, note: "已使用本地续写" }
}

export function parseStreamDraft(fallbackTitle: string, raw: string): Draft {
  const trimmed = raw.trim()
  const [firstLine = fallbackTitle, ...rest] = trimmed.split("\n")
  const title = firstLine.replace(/^#+\s*/, "").trim() || fallbackTitle
  const content = rest.join("\n").trim() || trimmed

  return { title, content }
}

export function toNdjson(items: unknown[]) {
  return `${items.map((item) => JSON.stringify(item)).join("\n")}\n`
}

function normalizeReturnedMemoryItems(
  items: z.infer<typeof memoryItemSchema>[]
): MemoryItem[] {
  return items
    .map((item) => createReturnedMemoryItem(item))
    .filter((item) => item.text)
}

function createId(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/[^\u4e00-\u9fa5a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || `角色${Date.now()}`
  )
}

function normalizeMessageContent(content: unknown) {
  if (typeof content === "string") {
    return content.trim()
  }

  if (!Array.isArray(content)) {
    return ""
  }

  return content
    .map((item) => {
      if (!item || typeof item !== "object") {
        return ""
      }

      const text = (item as { text?: unknown }).text
      return typeof text === "string" ? text : ""
    })
    .join("")
    .trim()
}

async function readResponseText(response: Response) {
  try {
    return await response.clone().text()
  } catch {
    return ""
  }
}

function stringifyRaw(value: unknown) {
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function normalizeBaseUrl(baseUrl?: string) {
  if (!baseUrl) {
    return undefined
  }

  const normalized = baseUrl.replace(/\/chat\/completions\/?$/, "")
  if (isOllamaUrl(normalized) && !/\/v1\/?$/.test(normalized)) {
    return `${normalized.replace(/\/$/, "")}/v1`
  }

  return normalized
}

function isOllamaUrl(baseUrl?: string) {
  if (!baseUrl) {
    return false
  }

  try {
    const url = new URL(baseUrl)
    return (
      url.port === "11434" &&
      ["127.0.0.1", "localhost", "::1"].includes(url.hostname)
    )
  } catch {
    return false
  }
}

function stripJsonFence(content: string) {
  return content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
}
