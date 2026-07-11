import { createHash } from "node:crypto"

import { z } from "zod"
import type { ChatCompletionCreateParamsNonStreaming } from "openai/resources/chat/completions"

import { characterRoles, mergeMemory, type Memory } from "@/lib/novel"
import { getAppSettings, getProviderForScene, type SceneKey } from "@/lib/app-settings"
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
  createReturnedMemoryItem,
  defaultThinking,
  fallbackMemory,
  formatPromptMemoryItems,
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

/** 章节分析Agent类型列表 */
export const chapterAgentKeys = [
  "plot", // 剧情Agent
  "timeline", // 时间线Agent
  "characters", // 角色Agent
  "setting", // 设定Agent
  "style", // 风格Agent
] as const

export type ChapterAgentKey = (typeof chapterAgentKeys)[number]

// 事实抽取Agent常量
const factExtractAgentId = "factExtract"
const factExtractAgentLabel = "事实抽取 Agent"
const factExtractorVersion = 2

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
  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      const results: ChapterAgentResult[] =
        parseChapterAgentResults(agentResults)

      try {
        const requestedAgents = getRequestedAgents(agents)
        let chapterFact: SavedChapterFact | null = savedChapterFact ?? null

        if (requestedAgents.length > 0 && !chapterFact) {
          controller.enqueue(
            encoder.encode(
              toNdjson([
                {
                  type: "agentStart",
                  agent: factExtractAgentId,
                  label: factExtractAgentLabel,
                  description: "抽取当前批次章节事实包",
                },
              ])
            )
          )

          try {
            const startedAt = Date.now()
            const { fact: chapterFactResult, request: factRequest } = await getOrCreateChapterFact(
                project,
                settings.prompts,
                providerOverrideId,
                settings.temperatures?.factExtract
              )
            chapterFact = chapterFactResult
            controller.enqueue(
              encoder.encode(
                toNdjson([
                  {
                    type: "agentDone",
                    agent: factExtractAgentId,
                    label: factExtractAgentLabel,
                    elapsedMs: Date.now() - startedAt,
                    request: factRequest,
                    result: chapterFact,
                  },
                ])
              )
            )
          } catch (error) {
            const message =
              error instanceof Error ? error.message : "事实抽取失败"
            controller.enqueue(
              encoder.encode(
                toNdjson([
                  {
                    type: "agentError",
                    agent: factExtractAgentId,
                    label: factExtractAgentLabel,
                    error: message,
                  },
                ])
              )
            )
            // 事实抽取失败，直接结束，不执行其他 Agent
            controller.enqueue(
              encoder.encode(
                toNdjson([
                  {
                    type: "error",
                    error: message,
                  },
                ])
              )
            )
            controller.close()
            return
          }
        }

        const failures: string[] = []
        await Promise.all(
          requestedAgents.map(async (agent) => {
            const config = chapterAgentConfigs[agent]
            controller.enqueue(
              encoder.encode(
                toNdjson([
                  {
                    type: "agentStart",
                    agent,
                    label: config.label,
                    description: config.description,
                  },
                ])
              )
            )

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
              controller.enqueue(
                encoder.encode(
                  toNdjson([
                    {
                      type: "agentDone",
                      agent,
                      label: result.label,
                      elapsedMs: result.elapsedMs,
                      request: result.request,
                      result: result.data,
                    },
                  ])
                )
              )
            } catch (error) {
              const message =
                error instanceof Error
                  ? error.message
                  : `${config.label} 执行失败`
              failures.push(message)
              controller.enqueue(
                encoder.encode(
                  toNdjson([
                    {
                      type: "agentError",
                      agent,
                      label: config.label,
                      error: message,
                    },
                  ])
                )
              )
            }
          })
        )

        if (failures.length > 0) {
          throw new Error(failures.join("；"))
        }

        const data = {
          ...buildChapterAnalyzeResponse(
            project,
            results,
            countCharacterAppearances
          ),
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
        controller.enqueue(
          encoder.encode(toNdjson([{ type: "done", ...data }]))
        )
      } catch (error) {
        controller.enqueue(
          encoder.encode(
            toNdjson([
              {
                type: "error",
                error:
                  error instanceof Error
                    ? error.message
                    : "AI 搜刮失败，本批次结果未保存",
              },
            ])
          )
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

function getProjectChapters(project: ProjectPayload | undefined) {
  if (project?.chapters?.length) {
    return project.chapters
  }
  if (project?.chapter) {
    return [project.chapter]
  }

  return []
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
): Promise<{ fact: SavedChapterFact; request: unknown }> {
  const chapters = getProjectChapters(project)
  const sourceHash = createChapterFactHash(chapters)
  const cached = (await findChapterFactByHash(sourceHash)) as
    | SavedChapterFact
    | null

  if (
    cached?.sourceHash === sourceHash &&
    cached.extractorVersion === factExtractorVersion
  ) {
    return { fact: cached, request: null }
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
    ? allProviders.find((p) => p.id === providerOverrideId) ?? allProviders[0]
    : await getProviderForScene("factExtract") ?? allProviders[0]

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
        fact,
        createdAt: new Date().toISOString(),
      })

      return { fact: saved as SavedChapterFact, request: body }
    } catch (error) {
      lastError =
        error instanceof Error ? error : new Error("事实抽取失败")
      // 继续尝试下一个 provider
    }
  }

  throw lastError ?? new Error("所有事实抽取模型均失败")
}

function createChapterFactHash(
  chapters: ReturnType<typeof getProjectChapters>
) {
  return createHash("sha256")
    .update(
      JSON.stringify(
        chapters.map((chapter) => ({
          id: chapter.id,
          index: chapter.index,
          title: chapter.title,
          content: chapter.content,
        }))
      )
    )
    .digest("hex")
}

function chapterFactPrompt(
  project: ProjectPayload | undefined,
  prompts: Record<SceneKey, string>
) {
  const chapters = getProjectChapters(project)

  return [
    prompts.factExtract,
    "抽取原则：",
    "1. summary 写本批次整体发生了什么，控制在 200 字内。",
    "2. events 记录本批次主要事件、冲突、选择、结果和状态变化。",
    "3. timeline 记录明确或隐含的事件顺序、时间推进、阶段变化和因果承接。",
    "4. characters 只记录本批次实际出场的重要角色，包括类型、身份、别名、外貌、关系、动机、能力、资源、伤势、位置、情绪、立场和状态变化；仅被提及不计入出场。",
    `5. role 只能从系统角色类型中选择：${characterRoles.join("、")}；appearance 必须优先提取原文中的五官、体型、发型、衣着和辨识特征，原文没有则留空，禁止编造；appearanceCount 统计角色在本批次实际出场的次数。`,
    "6. settings 记录组织、地点、势力、规则、功法、物品、资源、制度、任务、契约等设定事实。",
    "7. foreshadows 记录伏笔、悬念、未解问题、隐藏身份、异常细节、未来承诺和可能回收点。",
    "8. goldenFinger 记录系统、特殊能力、外挂、血脉、天赋、法宝、技能、资源优势及其限制。",
    "9. worldbuilding 记录世界观、势力结构、修炼体系、等级体系、地理、历史、经济、社会规则。",
    "10. constraints 记录后续续写必须遵守的硬约束，例如角色不能知道的信息、能力限制、关系状态、时间地点、承诺、伤势、资源消耗。",
    "11. style 记录本批次可观察到的文本风格事实，例如视角、叙事节奏、对白比例、爽点节奏、句式、常用描写方式。不要提任何现实作者。",
    "12. warnings 记录原文中疑似矛盾、缺失、跳章、称谓不一致、角色身份不确定、时间线不清等问题。",
    "输出要求：只输出 JSON，不要解释，不要使用 Markdown。所有字段必须存在，没有内容则返回空数组或空字符串。数组元素使用简短但完整的中文句子。不要输出原文大段摘抄。",
    "当前批次章节：",
    JSON.stringify(chapters, null, 2),
    "请只输出以下 JSON：",
    "{",
    '  "summary": "本批次整体摘要，200字内",',
    '  "events": ["事件事实"],',
    '  "timeline": ["时间线/因果顺序事实"],',
    '  "characters": [{',
    '    "name": "角色名",',
    '    "aliases": ["别名"],',
    `    "role": "${characterRoles.join("/")}",`,
    '    "appearance": "原文明示的外貌描写，无则为空字符串",',
    '    "appearanceCount": 1,',
    '    "changes": ["本批次状态变化"],',
    '    "relationships": ["关系变化"],',
    '    "abilities": ["能力/资源/限制"],',
    '    "status": "批次结束时状态"',
    "  }],",
    '  "settings": ["设定事实"],',
    '  "foreshadows": ["伏笔/悬念/未解问题"],',
    '  "goldenFinger": ["金手指/特殊能力/资源优势及限制"],',
    '  "worldbuilding": ["世界观/势力/等级/规则"],',
    '  "constraints": ["后续续写必须遵守的约束"],',
    '  "style": ["文本风格事实"],',
    '  "warnings": ["疑似问题或不确定信息"]',
    "}",
  ].join("\n")
}

function plotAgentPrompt(
  project: ProjectPayload | undefined,
  prompts: Record<SceneKey, string>,
  chapterFact: SavedChapterFact | null
) {
  const memory = project?.memory ?? fallbackMemory

  return [
    prompts.plotAnalyze,
    "任务：把当前批次章节作为一个整体，分析剧情推进和大纲变化，输出本批次合并后的增量，不要重写完整项目记忆。",
    "记忆条目必须完整填写：text、firstSeen、lastSeen、status、importance。status 只能是中文：进行中、已解决、已废弃；importance 为 1-5。",
    "重要规则：旧的大纲条目如果已解决或已废弃，更新其 status 字段；新增条目要克制，只添加对后续续写有重要影响的大纲节点，不要添加细枝末节。",
    "已有完整剧情记忆：",
    JSON.stringify(
      {
        摘要: memory.summary,
        大纲: formatPromptMemoryItems(memory.outline),
      },
      null,
      2
    ),
    "当前批次事实包：",
    JSON.stringify(chapterFact, null, 2),
    "请只输出以下 JSON：",
    "{",
    '  "summary": "本批次后项目全局状态，120字内",',
    '  "outline": [{ "text": "长期有效的大纲节点", "firstSeen": "首次章节", "lastSeen": "最近章节", "status": "进行中", "importance": 4 }],',
    '  "note": "简短状态"',
    "}",
  ].join("\n")
}

function timelineAgentPrompt(
  project: ProjectPayload | undefined,
  prompts: Record<SceneKey, string>,
  chapterFact: SavedChapterFact | null
) {
  const memory = project?.memory ?? fallbackMemory

  return [
    prompts.timelineAnalyze,
    "任务：把当前批次章节作为一个整体，分析时间线节点、事件顺序、阶段变化和因果承接，输出本批次合并后的增量。",
    "记忆条目必须完整填写：text、firstSeen、lastSeen、status、importance。status 只能是中文：进行中、已解决、已废弃；importance 为 1-5。",
    "重要规则：旧的时间线条目如果已解决或已废弃，更新其 status 字段；新增条目要克制，只添加对后续续写有重要影响的时间线节点，不要添加细枝末节。",
    "已有完整时间线记忆：",
    JSON.stringify(
      {
        时间线: formatPromptMemoryItems(memory.timeline),
      },
      null,
      2
    ),
    "当前批次事实包：",
    JSON.stringify(chapterFact, null, 2),
    "请只输出以下 JSON：",
    "{",
    '  "timeline": [{ "text": "时间线节点", "firstSeen": "首次章节", "lastSeen": "最近章节", "status": "进行中", "importance": 4 }],',
    '  "note": "简短状态"',
    "}",
  ].join("\n")
}

function characterAgentPrompt(
  project: ProjectPayload | undefined,
  prompts: Record<SceneKey, string>,
  chapterFact: SavedChapterFact | null
) {
  const memory = project?.memory ?? fallbackMemory

  return [
    prompts.characterAnalyze,
    "任务：把当前批次章节作为一个整体，分析角色信息，只输出本批次实际出场的角色增量。",
    "优先复用已有角色 id/name/aliases；不确定同一人时在 notes 中说明，不要硬合并。",
    `role 只能从系统角色类型中选择：${characterRoles.join("、")}。`,
    "appearance 必须保留已有外貌，并补充当前原文明示的五官、体型、发型、衣着和辨识特征；原文没有新描写时复用已有内容，禁止编造。",
    "appearanceCount 必须填写角色在当前批次实际出场的次数，仅被提及不计数。",
    "已有角色索引：",
    JSON.stringify(
      memory.characters
        .filter((character) => !character.disabled)
        .map((character) => ({
          id: character.id,
          name: character.name,
          aliases: character.aliases,
          role: character.role,
          appearanceCount: character.appearanceCount,
          summary: character.summary,
          appearance: character.appearance,
          status: character.status,
          lastSeen: character.lastSeen,
        })),
      null,
      2
    ),
    "当前批次事实包：",
    JSON.stringify(chapterFact, null, 2),
    "请只输出以下 JSON：",
    "{",
    '  "characters": [{',
    '    "id": "稳定短标识，已有角色必须复用原 id",',
    '    "name": "角色名",',
    '    "aliases": ["别名"],',
    `    "role": "${characterRoles.join("/")}",`,
    '    "appearanceCount": 1,',
    '    "summary": "人物设定摘要",',
    '    "appearance": "外貌",',
    '    "personality": "性格",',
    '    "motivation": "动机",',
    '    "relationships": ["关系"],',
    '    "abilities": ["能力/资源"],',
    '    "status": "当前状态",',
    '    "firstSeen": "首次出现章节",',
    '    "lastSeen": "最近出现章节",',
    '    "notes": ["备注"]',
    "  }],",
    '  "note": "简短状态"',
    "}",
  ].join("\n")
}

function settingAgentPrompt(
  project: ProjectPayload | undefined,
  prompts: Record<SceneKey, string>,
  chapterFact: SavedChapterFact | null
) {
  const memory = project?.memory ?? fallbackMemory

  return [
    prompts.settingAnalyze,
    "任务：把当前批次章节作为一个整体，分析伏笔、金手指、世界观和续写约束，输出本批次合并后的增量。",
    "记忆条目必须完整填写：text、firstSeen、lastSeen、status、importance。status 只能是中文：进行中、已解决、已废弃；importance 为 1-5。",
    "重要规则：旧的条目如果已解决或已废弃，更新其 status 字段；新增条目要克制，只添加对后续续写有重要影响的设定，不要添加细枝末节。伏笔被使用后更新为已解决；约束被废弃后更新为已废弃。",
    "已有轻量设定记忆：",
    JSON.stringify(
      {
        伏笔: formatPromptMemoryItems(memory.unresolved),
        金手指: formatPromptMemoryItems(memory.goldenFinger),
        世界观: formatPromptMemoryItems(memory.worldbuilding),
        约束: formatPromptMemoryItems(memory.constraints),
      },
      null,
      2
    ),
    "当前批次事实包：",
    JSON.stringify(chapterFact, null, 2),
    "请只输出以下 JSON：",
    "{",
    '  "unresolved": [{ "text": "伏笔/悬念", "firstSeen": "埋下章节", "lastSeen": "最近提及章节", "status": "进行中", "importance": 4 }],',
    '  "goldenFinger": [{ "text": "金手指/系统/特殊能力", "firstSeen": "首次章节", "lastSeen": "最近使用章节", "status": "进行中", "importance": 5 }],',
    '  "worldbuilding": [{ "text": "世界观/势力/规则", "firstSeen": "首次章节", "lastSeen": "最近确认章节", "status": "进行中", "importance": 4 }],',
    '  "constraints": [{ "text": "续写约束", "firstSeen": "首次章节", "lastSeen": "最近确认章节", "status": "进行中", "importance": 5 }],',
    '  "note": "简短状态"',
    "}",
  ].join("\n")
}

function styleAgentPrompt(
  project: ProjectPayload | undefined,
  prompts: Record<SceneKey, string>,
  chapterFact: SavedChapterFact | null
) {
  const memory = project?.memory ?? fallbackMemory

  return [
    prompts.styleAnalyze,
    "任务：把当前批次章节作为一个整体，分析文本风格，输出本批次合并后的风格增量。",
    "文本风格只能描述当前项目文本特征，不要提任何现实作者。",
    "记忆条目必须完整填写：text、firstSeen、lastSeen、status、importance。status 只能是中文：进行中、已解决、已废弃；importance 为 1-5。",
    "重要规则：旧的风格条目如果已废弃，更新其 status 字段；新增条目要克制，只添加对后续续写有重要影响的风格特征，不要添加细枝末节。",
    "已有轻量风格记忆：",
    JSON.stringify(
      {
        风格: formatPromptMemoryItems(memory.style),
      },
      null,
      2
    ),
    "当前批次事实包：",
    JSON.stringify(chapterFact, null, 2),
    "请只输出以下 JSON：",
    "{",
    '  "style": [{ "text": "文本特征，不提现实作者", "firstSeen": "首次章节", "lastSeen": "最近章节", "status": "进行中", "importance": 3 }],',
    '  "note": "简短状态"',
    "}",
  ].join("\n")
}
