import { z } from "zod"
import type { ChatCompletionCreateParamsNonStreaming } from "openai/resources/chat/completions"

import { mergeMemory } from "@/lib/novel"
import { createChapterFactHash, factExtractorVersion } from "@/lib/ai/fact-hash"
import {
  getAppSettings,
  getProviderForScene,
  type SceneKey,
} from "@/lib/app-settings"
import {
  appendAnalyzeLog,
  findChapterFactByHash,
  saveChapterFactByHash,
} from "@/lib/workspace"
import { getWorkspaceSettings } from "@/lib/workspace-settings"
import {
  chapterFactSchema,
  characterSchema,
  createClient,
  createLoggedChatCompletionText,
  defaultThinking,
  fallbackMemory,
  getProviderById,
  isProviderReady,
  memoryItemSchema,
  normalizeReturnedCharacters,
  normalizeReturnedMemory,
  parseAiJson,
  type SavedChapterFact,
  toNdjson,
  type AiResponse,
  type ProjectPayload,
} from "@/lib/ai/shared"
import {
  chapterFactPrompt,
  characterAgentPrompt,
  getProjectChapters,
  plotAgentPrompt,
  settingAgentPrompt,
  styleAgentPrompt,
  timelineAgentPrompt,
} from "@/lib/ai/agents/chapter-analyze/prompts"

/** 章节分析Agent类型列表 */
export const chapterAgentKeys = [
  "plot", // 剧情Agent
  "timeline", // 时间线Agent
  "characters", // 角色Agent
  "setting", // 设定Agent
  "style", // 风格Agent
] as const

type ChapterAgentKey = (typeof chapterAgentKeys)[number]

// 事实抽取Agent常量
const factExtractAgentId = "factExtract"
const factExtractAgentLabel = "事实抽取 Agent"

// 各Agent的响应Schema定义
const plotAgentResponseSchema = z.object({
  summary: z.string(),
  outline: z.array(memoryItemSchema),
  note: z.string().optional(),
})

const timelineAgentResponseSchema = z.object({
  timeline: z.array(memoryItemSchema),
  note: z.string().optional(),
})

const characterAgentResponseSchema = z.object({
  characters: z.array(characterSchema),
  note: z.string().optional(),
})

const settingAgentResponseSchema = z.object({
  unresolved: z.array(memoryItemSchema),
  goldenFinger: z.array(memoryItemSchema),
  worldbuilding: z.array(memoryItemSchema),
  constraints: z.array(memoryItemSchema),
  note: z.string().optional(),
})

const styleAgentResponseSchema = z.object({
  style: z.array(memoryItemSchema),
  note: z.string().optional(),
})

/** 章节分析Agent结果类型 */
type ChapterAgentResult =
  | {
      agent: "plot"
      label: string
      elapsedMs: number
      request: unknown
      data: z.infer<typeof plotAgentResponseSchema>
    }
  | {
      agent: "timeline"
      label: string
      elapsedMs: number
      request: unknown
      data: z.infer<typeof timelineAgentResponseSchema>
    }
  | {
      agent: "characters"
      label: string
      elapsedMs: number
      request: unknown
      data: z.infer<typeof characterAgentResponseSchema>
    }
  | {
      agent: "setting"
      label: string
      elapsedMs: number
      request: unknown
      data: z.infer<typeof settingAgentResponseSchema>
    }
  | {
      agent: "style"
      label: string
      elapsedMs: number
      request: unknown
      data: z.infer<typeof styleAgentResponseSchema>
    }

/** Agent场景映射 */
const chapterAgentScenes: Record<ChapterAgentKey, SceneKey> = {
  plot: "plotAnalyze",
  timeline: "timelineAnalyze",
  characters: "characterAnalyze",
  setting: "settingAnalyze",
  style: "styleAnalyze",
}

/** Agent配置 - 包含标签、描述、Schema和提示词生成函数 */
const chapterAgentConfigs = {
  plot: {
    label: "剧情 Agent",
    description: "抽取当前批次事件和大纲推进",
    scene: chapterAgentScenes.plot,
    schema: plotAgentResponseSchema,
    system:
      "你是小说剧情分析 Agent，只负责剧情和主线推进。不要分析角色细节、时间线、设定或文风。只输出 JSON。",
    prompt: plotAgentPrompt,
  },
  timeline: {
    label: "时间线 Agent",
    description: "抽取时间线节点、事件顺序和因果承接",
    scene: chapterAgentScenes.timeline,
    schema: timelineAgentResponseSchema,
    system:
      "你是小说时间线分析 Agent，只负责事件顺序、阶段变化和因果承接。不要分析大纲、角色、设定或文风。只输出 JSON。",
    prompt: timelineAgentPrompt,
  },
  characters: {
    label: "角色 Agent",
    description: "抽取角色出场、关系、动机、能力和状态变化",
    scene: chapterAgentScenes.characters,
    schema: characterAgentResponseSchema,
    system:
      "你是小说角色分析 Agent，只负责角色身份、关系、状态和能力变化。不要改写大纲。只输出 JSON。",
    prompt: characterAgentPrompt,
  },
  setting: {
    label: "设定 Agent",
    description: "抽取伏笔、金手指、世界观和续写约束",
    scene: chapterAgentScenes.setting,
    schema: settingAgentResponseSchema,
    system:
      "你是小说设定分析 Agent，只负责伏笔、金手指、世界观和续写约束。不要分析角色细节或文风。只输出 JSON。",
    prompt: settingAgentPrompt,
  },
  style: {
    label: "风格 Agent",
    description: "抽取文本风格、叙事节奏和表达习惯",
    scene: chapterAgentScenes.style,
    schema: styleAgentResponseSchema,
    system:
      "你是小说风格分析 Agent，只负责当前项目文本风格。不要声称模仿任何现实作者。只输出 JSON。",
    prompt: styleAgentPrompt,
  },
} as const

/**
 * 非流式章节分析
 * 先执行事实抽取，然后并行执行5个分析Agent
 * @param project 项目数据
 * @param agents 指定要执行的Agent列表
 * @param agentResults 已有的Agent结果
 * @param providerOverrideId 指定的模型ID
 */
export async function callChapterAnalyze(
  project: ProjectPayload | undefined,
  agents?: ChapterAgentKey[],
  agentResults?: Record<string, unknown>,
  providerOverrideId?: string,
  savedChapterFact?: SavedChapterFact,
  countCharacterAppearances = !savedChapterFact
) {
  const settings = await getWorkspaceSettings()
  const existingResults = parseChapterAgentResults(agentResults)
  const requestedAgents = getRequestedAgents(agents)
  if (requestedAgents.length === 0) {
    return buildChapterAnalyzeResponse(
      project,
      existingResults,
      countCharacterAppearances
    )
  }
  const chapterFact = savedChapterFact
    ? savedChapterFact
    : (
        await getOrCreateChapterFact(
          project,
          settings.prompts,
          providerOverrideId,
          settings.temperatures?.factExtract
        )
      ).fact
  const results = await Promise.all(
    requestedAgents.map((agent) =>
      callChapterAgent(
        project,
        agent,
        settings.prompts,
        chapterFact,
        providerOverrideId,
        settings.temperatures?.[chapterAgentScenes[agent]]
      )
    )
  )

  return {
    ...buildChapterAnalyzeResponse(
      project,
      [...existingResults, ...results],
      countCharacterAppearances
    ),
    chapterFact,
  }
}

/**
 * 抽取单批章节事实，不执行长期记忆分析 Agent。
 */
export async function callFactExtract(
  project: ProjectPayload | undefined,
  providerOverrideId?: string
) {
  const settings = await getWorkspaceSettings()
  const { fact, providerId, request } = await getOrCreateChapterFact(
    project,
    settings.prompts,
    providerOverrideId,
    settings.temperatures?.factExtract
  )

  return {
    mode: "factExtract" as const,
    chapterFact: fact,
    providerId,
    cached: request === null,
  }
}

/**
 * 流式章节分析
 * 使用NDJSON格式流式返回分析进度和结果
 * 流程：事实抽取 → 5个分析Agent并行执行
 * 事实抽取失败会直接终止，不执行其他Agent
 */
export async function streamChapterAnalyze(
  project: ProjectPayload | undefined,
  agents?: ChapterAgentKey[],
  agentResults?: Record<string, unknown>,
  providerOverrideId?: string,
  savedChapterFact?: SavedChapterFact,
  countCharacterAppearances = !savedChapterFact
) {
  const settings = await getWorkspaceSettings()
  const stream = new ReadableStream({
    async start(controller) {
      const emitter = createChapterAnalyzeEmitter(controller)
      try {
        await runStreamChapterAnalyze({
          project,
          agents,
          agentResults,
          providerOverrideId,
          savedChapterFact,
          countCharacterAppearances,
          settings,
          emitter,
        })
      } catch (error) {
        emitter.error(
          error instanceof Error
            ? error.message
            : "事实分析失败，本批次结果未保存"
        )
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      "Cache-Control": "no-cache",
      "Content-Type": "application/x-ndjson; charset=utf-8",
    },
  })
}

async function runStreamChapterAnalyze({
  project,
  agents,
  agentResults,
  providerOverrideId,
  savedChapterFact,
  countCharacterAppearances,
  settings,
  emitter,
}: {
  project: ProjectPayload | undefined
  agents?: ChapterAgentKey[]
  agentResults?: Record<string, unknown>
  providerOverrideId?: string
  savedChapterFact?: SavedChapterFact
  countCharacterAppearances: boolean
  settings: Awaited<ReturnType<typeof getWorkspaceSettings>>
  emitter: ReturnType<typeof createChapterAnalyzeEmitter>
}) {
  const results = parseChapterAgentResults(agentResults)
  const requestedAgents = getRequestedAgents(agents)
  const chapterFact = await resolveStreamChapterFact(
    project,
    requestedAgents,
    savedChapterFact,
    providerOverrideId,
    settings,
    emitter
  )
  await runStreamChapterAgents(
    project,
    requestedAgents,
    results,
    chapterFact,
    providerOverrideId,
    settings,
    emitter
  )

  const data = {
    ...buildChapterAnalyzeResponse(project, results, countCharacterAppearances),
    chapterFact,
  }
  const chapters = getProjectChapters(project)
  await appendAnalyzeLog({
    projectId: project?.id,
    chapters,
    chapterId: chapters.map((chapter) => chapter.id).join(","),
    chapterTitle: getChapterBatchTitle(chapters),
    response: data,
  }).catch(() => undefined)
  emitter.done(data)
}

async function resolveStreamChapterFact(
  project: ProjectPayload | undefined,
  requestedAgents: readonly ChapterAgentKey[],
  savedChapterFact: SavedChapterFact | undefined,
  providerOverrideId: string | undefined,
  settings: Awaited<ReturnType<typeof getWorkspaceSettings>>,
  emitter: ReturnType<typeof createChapterAnalyzeEmitter>
) {
  if (requestedAgents.length === 0 || savedChapterFact) {
    return savedChapterFact ?? null
  }

  emitter.start(
    factExtractAgentId,
    factExtractAgentLabel,
    "抽取当前批次章节事实包"
  )
  const startedAt = Date.now()
  try {
    const { fact, request } = await getOrCreateChapterFact(
      project,
      settings.prompts,
      providerOverrideId,
      settings.temperatures?.factExtract
    )
    emitter.doneAgent(
      factExtractAgentId,
      factExtractAgentLabel,
      Date.now() - startedAt,
      request,
      fact
    )
    return fact
  } catch (error) {
    const message = error instanceof Error ? error.message : "事实抽取失败"
    emitter.fail(factExtractAgentId, factExtractAgentLabel, message)
    throw new Error(message)
  }
}

async function runStreamChapterAgents(
  project: ProjectPayload | undefined,
  agents: readonly ChapterAgentKey[],
  results: ChapterAgentResult[],
  chapterFact: SavedChapterFact | null,
  providerOverrideId: string | undefined,
  settings: Awaited<ReturnType<typeof getWorkspaceSettings>>,
  emitter: ReturnType<typeof createChapterAnalyzeEmitter>
) {
  const failures: string[] = []
  await Promise.all(
    agents.map(async (agent) => {
      const config = chapterAgentConfigs[agent]
      emitter.start(agent, config.label, config.description)
      try {
        const result = await callChapterAgent(
          project,
          agent,
          settings.prompts,
          chapterFact,
          providerOverrideId,
          settings.temperatures?.[chapterAgentScenes[agent]]
        )
        results.push(result)
        emitter.doneAgent(
          agent,
          result.label,
          result.elapsedMs,
          result.request,
          result.data
        )
      } catch (error) {
        const message =
          error instanceof Error ? error.message : `${config.label} 执行失败`
        failures.push(message)
        emitter.fail(agent, config.label, message)
      }
    })
  )
  if (failures.length > 0) {
    throw new Error(failures.join("；"))
  }
}

function createChapterAnalyzeEmitter(
  controller: ReadableStreamDefaultController<Uint8Array>
) {
  const encoder = new TextEncoder()
  const emit = (event: Record<string, unknown>) =>
    controller.enqueue(encoder.encode(toNdjson([event])))

  return {
    start(agent: string, label: string, description: string) {
      emit({ type: "agentStart", agent, label, description })
    },
    doneAgent(
      agent: string,
      label: string,
      elapsedMs: number,
      request: unknown,
      result: unknown
    ) {
      emit({
        type: "agentDone",
        agent,
        label,
        elapsedMs,
        request,
        result,
      })
    },
    fail(agent: string, label: string, error: string) {
      emit({ type: "agentError", agent, label, error })
    },
    done(data: Record<string, unknown>) {
      emit({ type: "done", ...data })
    },
    error(error: string) {
      emit({ type: "error", error })
    },
  }
}
async function callChapterAgent(
  project: ProjectPayload | undefined,
  agent: ChapterAgentKey,
  prompts: Record<SceneKey, string>,
  chapterFact: SavedChapterFact | null,
  providerOverrideId?: string,
  temperature?: number
): Promise<ChapterAgentResult> {
  const config = chapterAgentConfigs[agent]
  const startedAt = Date.now()
  const provider = providerOverrideId
    ? await getProviderById(providerOverrideId)
    : await getProviderForScene(config.scene)

  if (!isProviderReady(provider)) {
    throw new Error(`未配置${config.label}模型，请先检查场景绑定`)
  }

  const client = await createClient(config.scene, provider)
  const chapters = getProjectChapters(project)
  const body = {
    ...defaultThinking,
    model: provider.model,
    temperature: temperature ?? 0.2,
    messages: [
      {
        role: "system",
        content: config.system,
      },
      {
        role: "user",
        content: config.prompt(project, prompts, chapterFact),
      },
    ],
  } satisfies ChatCompletionCreateParamsNonStreaming
  const data = await createLoggedChatCompletionText(
    client,
    body,
    config.label,
    {
      group: "chapterAnalyze",
      agentId: agent,
      agentLabel: config.label,
      projectId: project?.id,
      chapterId: chapters.map((chapter) => chapter.id).join(","),
      chapterTitle: getChapterBatchTitle(chapters),
    },
    (content) => config.schema.parse(parseAiJson(content, config.label))
  )

  return {
    agent,
    label: config.label,
    elapsedMs: Date.now() - startedAt,
    request: body,
    data,
  } as ChapterAgentResult
}

function getRequestedAgents(agents?: ChapterAgentKey[]) {
  if (!agents) {
    return chapterAgentKeys
  }

  const requested = new Set(agents)
  return chapterAgentKeys.filter((agent) => requested.has(agent))
}

function parseChapterAgentResults(agentResults?: Record<string, unknown>) {
  if (!agentResults) {
    return []
  }

  return chapterAgentKeys
    .map((agent) => {
      const raw = agentResults[agent]
      if (!raw) {
        return null
      }
      const config = chapterAgentConfigs[agent]
      const data = config.schema.parse(raw)

      return {
        agent,
        label: config.label,
        elapsedMs: 0,
        data,
      } as ChapterAgentResult
    })
    .filter(Boolean) as ChapterAgentResult[]
}

function buildChapterAnalyzeResponse(
  project: ProjectPayload | undefined,
  results: ChapterAgentResult[],
  countCharacterAppearances = true
) {
  const chapters = getProjectChapters(project)
  const base = project?.memory
    ? normalizeReturnedMemory(project.memory)
    : fallbackMemory
  const plot = results.find(
    (result): result is Extract<ChapterAgentResult, { agent: "plot" }> =>
      result.agent === "plot"
  )
  const timeline = results.find(
    (result): result is Extract<ChapterAgentResult, { agent: "timeline" }> =>
      result.agent === "timeline"
  )
  const characters = results.find(
    (result): result is Extract<ChapterAgentResult, { agent: "characters" }> =>
      result.agent === "characters"
  )
  const setting = results.find(
    (result): result is Extract<ChapterAgentResult, { agent: "setting" }> =>
      result.agent === "setting"
  )
  const style = results.find(
    (result): result is Extract<ChapterAgentResult, { agent: "style" }> =>
      result.agent === "style"
  )
  const memory = mergeMemory(
    base,
    {
      summary: plot?.data.summary || base.summary,
      outline: plot?.data.outline ?? [],
      characters: normalizeReturnedCharacters(
        characters?.data.characters ?? []
      ),
      timeline: timeline?.data.timeline ?? [],
      style: style?.data.style ?? [],
      unresolved: setting?.data.unresolved ?? [],
      goldenFinger: setting?.data.goldenFinger ?? [],
      worldbuilding: setting?.data.worldbuilding ?? [],
      constraints: setting?.data.constraints ?? [],
      analyzedChapterIds: chapters.map((chapter) => chapter.id),
    },
    { countCharacterAppearances }
  )

  return {
    mode: "chapterAnalyze",
    memory,
    note: `已完成 ${results.length} 个章节 Agent`,
    agentResults: Object.fromEntries(
      results.map((result) => [result.agent, result.data])
    ),
    agents: results.map((result) => ({
      id: result.agent,
      label: result.label,
      elapsedMs: result.elapsedMs,
    })),
  } satisfies AiResponse & {
    agentResults: Partial<Record<ChapterAgentKey, unknown>>
    agents: Array<{ id: ChapterAgentKey; label: string; elapsedMs: number }>
  }
}

function getChapterBatchTitle(chapters: ReturnType<typeof getProjectChapters>) {
  if (chapters.length === 0) {
    return ""
  }
  if (chapters.length === 1) {
    return chapters[0]?.title ?? ""
  }

  const first = chapters[0]
  const last = chapters.at(-1)
  return `第${first?.index ?? "?"}-${last?.index ?? "?"}章`
}

async function getOrCreateChapterFact(
  project: ProjectPayload | undefined,
  prompts: Record<SceneKey, string>,
  providerOverrideId?: string,
  temperature?: number
): Promise<{
  fact: SavedChapterFact
  request: unknown
  providerId?: string
}> {
  const chapters = getProjectChapters(project)
  const sourceHash = createChapterFactHash(chapters)
  const cached = (await findChapterFactByHash(
    sourceHash
  )) as SavedChapterFact | null

  if (
    cached?.sourceHash === sourceHash &&
    cached.extractorVersion === factExtractorVersion
  ) {
    return {
      fact: cached,
      request: null,
      providerId: (cached as SavedChapterFact & { providerId?: string })
        .providerId,
    }
  }

  // 获取可用的 provider列表
  const allProviders = (await getAppSettings()).providers.filter(
    (p) => p.enabled
  )
  if (allProviders.length === 0) {
    throw new Error("未配置事实抽取模型，请先检查场景绑定")
  }

  // 确定起始 provider
  const startProvider = providerOverrideId
    ? (allProviders.find((p) => p.id === providerOverrideId) ?? allProviders[0])
    : ((await getProviderForScene("factExtract")) ?? allProviders[0])

  // 按顺序尝试所有 provider
  const startIndex = allProviders.findIndex((p) => p.id === startProvider.id)
  const providersToTry = [
    ...allProviders.slice(startIndex),
    ...allProviders.slice(0, startIndex),
  ]

  let lastError: Error | null = null

  for (const provider of providersToTry) {
    if (!isProviderReady(provider)) {
      continue
    }

    try {
      const client = await createClient("factExtract", provider)
      const body = {
        ...defaultThinking,
        model: provider.model,
        temperature: temperature ?? 0.1,
        messages: [
          {
            role: "system",
            content:
              "你是小说批次事实抽取 Agent，只负责从原文抽取事实。不要续写，不要脑补。只输出 JSON。",
          },
          {
            role: "user",
            content: chapterFactPrompt(project, prompts),
          },
        ],
      } satisfies ChatCompletionCreateParamsNonStreaming
      const fact = await createLoggedChatCompletionText(
        client,
        body,
        factExtractAgentLabel,
        {
          group: "chapterAnalyze",
          agentId: factExtractAgentId,
          agentLabel: factExtractAgentLabel,
          projectId: project?.id,
          chapterId: chapters.map((chapter) => chapter.id).join(","),
          chapterTitle: getChapterBatchTitle(chapters),
        },
        (content) => chapterFactSchema.parse(parseAiJson(content, "事实抽取"))
      )
      const first = chapters[0]
      const last = chapters.at(-1)
      const saved = await saveChapterFactByHash(sourceHash, {
        chapterIds: chapters.map((chapter) => chapter.id),
        chapterRange: {
          startIndex: first?.index ?? 0,
          endIndex: last?.index ?? 0,
          startTitle: first?.title ?? "",
          endTitle: last?.title ?? "",
        },
        extractorVersion: factExtractorVersion,
        providerId: provider.id,
        fact,
        createdAt: new Date().toISOString(),
      })

      return {
        fact: saved as SavedChapterFact,
        request: body,
        providerId: provider.id,
      }
    } catch (error) {
      lastError = error instanceof Error ? error : new Error("事实抽取失败")
      // 继续尝试下一个 provider
    }
  }

  throw lastError ?? new Error("所有事实抽取模型均失败")
}
