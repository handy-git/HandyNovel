import OpenAI from "openai"
import { NextResponse } from "next/server"
import { z } from "zod"

import {
  buildContinuation,
  mergeMemory,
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
import { appendAnalyzeLog } from "@/lib/workspace"
import { getWorkspaceSettings } from "@/lib/workspace-settings"

const characterSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  aliases: z.array(z.string()).optional(),
  role: z.string().optional(),
  disabled: z.boolean().optional(),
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

const memoryItemSchema = z.union([
  z.string(),
  z.object({
    id: z.string().optional(),
    text: z.string(),
    firstSeen: z.string().optional(),
    lastSeen: z.string().optional(),
    status: z.enum(["active", "resolved", "deprecated"]).optional(),
    importance: z.number().optional(),
  }),
])

const chapterSchema = z.object({
  id: z.string(),
  index: z.number(),
  title: z.string(),
  content: z.string(),
  wordCount: z.number().optional(),
})

const draftSchema = z.object({
  title: z.string(),
  content: z.string(),
})

const memorySchema = z.object({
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

const projectPayloadSchema = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
  targetWords: z.number().optional(),
  recentChapterCount: z.number().optional(),
  continuePrompt: z.string().optional(),
  focusCharacterIds: z.array(z.string()).optional(),
  memory: memorySchema.optional(),
  chapter: chapterSchema.optional(),
  chapters: z.array(chapterSchema).optional(),
  recentChapters: z.array(chapterSchema).optional(),
  currentDraft: draftSchema.optional(),
})

const requestSchema = z.object({
  mode: z.enum(["analyze", "chapterAnalyze", "continue", "memoryCompact"]),
  project: projectPayloadSchema.optional(),
  stream: z.boolean().optional(),
  agents: z
    .array(z.enum(["plot", "timeline", "characters", "setting", "style"]))
    .optional(),
  agentResults: z.record(z.string(), z.unknown()).optional(),
  providerOverrideId: z.string().optional(),
})

const chapterAnalyzeResponseSchema = z.object({
  mode: z.literal("chapterAnalyze"),
  memory: memorySchema,
  note: z.string().optional(),
})

const memoryCompactResponseSchema = z.object({
  mode: z.literal("memoryCompact"),
  memory: memorySchema,
  note: z.string().optional(),
})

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

const continueResponseSchema = z.object({
  mode: z.literal("continue"),
  draft: draftSchema,
  note: z.string().optional(),
})

type ProjectPayload = z.infer<typeof projectPayloadSchema>
type PromptCharacter = z.infer<typeof characterSchema>
type AiResponse =
  | z.infer<typeof chapterAnalyzeResponseSchema>
  | z.infer<typeof memoryCompactResponseSchema>
  | z.infer<typeof continueResponseSchema>
type ChapterAgentKey = "plot" | "timeline" | "characters" | "setting" | "style"
type ChapterAgentResult =
  | {
      agent: "plot"
      label: string
      elapsedMs: number
      data: z.infer<typeof plotAgentResponseSchema>
    }
  | {
      agent: "timeline"
      label: string
      elapsedMs: number
      data: z.infer<typeof timelineAgentResponseSchema>
    }
  | {
      agent: "characters"
      label: string
      elapsedMs: number
      data: z.infer<typeof characterAgentResponseSchema>
    }
  | {
      agent: "setting"
      label: string
      elapsedMs: number
      data: z.infer<typeof settingAgentResponseSchema>
    }
  | {
      agent: "style"
      label: string
      elapsedMs: number
      data: z.infer<typeof styleAgentResponseSchema>
    }

const fallbackMemory: Memory = {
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
const defaultThinking = { thinking: { type: "disabled" } } as const
const chapterAgentKeys: ChapterAgentKey[] = [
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
const chapterAgentConfigs = {
  plot: {
    label: "剧情 Agent",
    description: "抽取本章事件和大纲推进",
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

export async function POST(request: Request) {
  const json = await readJson(request)
  const parsed = requestSchema.safeParse(json)

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 })
  }

  const mode =
    parsed.data.mode === "analyze" ? "chapterAnalyze" : parsed.data.mode
  const { project } = parsed.data

  if (mode === "continue" && parsed.data.stream) {
    return streamContinuation(project)
  }
  if (mode === "chapterAnalyze" && parsed.data.stream) {
    return streamChapterAnalyze(
      project,
      parsed.data.agents,
      parsed.data.agentResults,
      parsed.data.providerOverrideId
    )
  }

  let data: AiResponse

  try {
    if (mode === "chapterAnalyze") {
      data = await callChapterAnalyze(
        project,
        parsed.data.agents,
        parsed.data.agentResults,
        parsed.data.providerOverrideId
      )
    } else if (mode === "memoryCompact") {
      data = await callMemoryCompact(project)
    } else {
      data = await callContinuation(project)
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "AI 调用失败，请检查模型配置"
    if (mode === "chapterAnalyze" || mode === "memoryCompact") {
      return NextResponse.json({ error: message }, { status: 502 })
    }

    data = {
      ...mockResponse(mode, project),
      note: message,
    }
  }

  if (mode === "chapterAnalyze") {
    await appendAnalyzeLog({
      projectId: project?.id,
      chapterId: project?.chapter?.id,
      chapterTitle: project?.chapter?.title,
      request: parsed.data,
      response: data,
    }).catch(() => undefined)
  }
  if (mode === "memoryCompact") {
    await appendAnalyzeLog({
      projectId: project?.id,
      chapterId: "memory-compact",
      chapterTitle: "记忆梳理",
      request: parsed.data,
      response: data,
    }).catch(() => undefined)
  }

  return NextResponse.json(data)
}

async function readJson(request: Request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}

async function callChapterAnalyze(
  project: ProjectPayload | undefined,
  agents?: ChapterAgentKey[],
  agentResults?: Record<string, unknown>,
  providerOverrideId?: string
) {
  const settings = await getWorkspaceSettings()
  const existingResults = parseChapterAgentResults(agentResults)
  const results = await Promise.all(
    getRequestedAgents(agents).map((agent) =>
      callChapterAgent(project, agent, settings.prompts, providerOverrideId)
    )
  )

  return buildChapterAnalyzeResponse(project, [...existingResults, ...results])
}

async function streamChapterAnalyze(
  project: ProjectPayload | undefined,
  agents?: ChapterAgentKey[],
  agentResults?: Record<string, unknown>,
  providerOverrideId?: string
) {
  const settings = await getWorkspaceSettings()
  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      const results: ChapterAgentResult[] =
        parseChapterAgentResults(agentResults)

      try {
        const failures: string[] = []
        await Promise.all(
          getRequestedAgents(agents).map(async (agent) => {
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
                providerOverrideId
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

        const data = buildChapterAnalyzeResponse(project, results)
        await appendAnalyzeLog({
          projectId: project?.id,
          chapterId: project?.chapter?.id,
          chapterTitle: project?.chapter?.title,
          request: { mode: "chapterAnalyze", project, stream: true },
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
                    : "逐章搜刮失败，本章结果未保存",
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
  providerOverrideId?: string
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
  const completion = await client.chat.completions.create({
    ...defaultThinking,
    model: provider.model,
    temperature: 0.2,
    messages: [
      {
        role: "system",
        content: config.system,
      },
      {
        role: "user",
        content: config.prompt(project, prompts),
      },
    ],
  })
  const content = completion.choices[0]?.message?.content

  if (!content) {
    throw new Error(`${config.label} 返回为空，请稍后重试`)
  }

  return {
    agent,
    label: config.label,
    elapsedMs: Date.now() - startedAt,
    data: config.schema.parse(parseAiJson(content, config.label)),
  } as ChapterAgentResult
}

function getRequestedAgents(agents?: ChapterAgentKey[]) {
  if (!agents || agents.length === 0) {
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

async function callMemoryCompact(project: ProjectPayload | undefined) {
  const settings = await getWorkspaceSettings()
  const provider = await getProviderForScene("memoryCompact")

  if (!isProviderReady(provider)) {
    throw new Error("未配置记忆梳理模型，请先检查场景绑定")
  }

  const client = await createClient("memoryCompact", provider)
  const completion = await client.chat.completions.create({
    ...defaultThinking,
    model: provider.model,
    temperature: 0.2,
    messages: [
      {
        role: "system",
        content:
          "你是小说项目记忆整理器，只梳理当前项目内部记忆。不要声称模仿任何现实作者。只输出 JSON。",
      },
      {
        role: "user",
        content: memoryCompactPrompt(project, settings.prompts.memoryCompact),
      },
    ],
  })
  const content = completion.choices[0]?.message?.content

  if (!content) {
    throw new Error("记忆梳理返回为空，请稍后重试")
  }

  const data = memoryCompactResponseSchema.parse(
    parseAiJson(content, "记忆梳理")
  )

  return {
    ...data,
    memory: normalizeReturnedMemory(data.memory),
  } satisfies AiResponse
}

async function callContinuation(project: ProjectPayload | undefined) {
  const settings = await getWorkspaceSettings()
  const provider = await getProviderForScene("continue")

  if (!isProviderReady(provider)) {
    return mockResponse("continue", project)
  }

  const client = await createClient("continue")
  const completion = await client.chat.completions.create({
    ...defaultThinking,
    model: provider.model,
    temperature: 0.75,
    messages: [
      {
        role: "system",
        content:
          "你是小说续写助手，只延续当前项目文本特征和已沉淀设定。不要声称模仿任何现实作者。只输出 JSON。",
      },
      {
        role: "user",
        content: continuePrompt(
          project,
          project?.continuePrompt || settings.prompts.continue
        ),
      },
    ],
  })
  const content = completion.choices[0]?.message?.content

  if (!content) {
    throw new Error("AI 返回为空，已使用本地续写")
  }

  return continueResponseSchema.parse(parseAiJson(content, "续写"))
}

async function streamContinuation(project: ProjectPayload | undefined) {
  const settings = await getWorkspaceSettings()
  const provider = await getProviderForScene("continue")
  const encoder = new TextEncoder()

  if (!isProviderReady(provider)) {
    const mock = mockContinue(project)

    return new Response(
      toNdjson([
        { type: "title", title: mock.draft.title },
        { type: "delta", content: mock.draft.content },
        { type: "done", draft: mock.draft, note: mock.note },
      ]),
      { headers: { "Content-Type": "application/x-ndjson; charset=utf-8" } }
    )
  }

  const stream = new ReadableStream({
    async start(controller) {
      let title = project?.currentDraft?.title || "续写"
      let content = ""

      try {
        const client = await createClient("continue")
        const completion = await client.chat.completions.create({
          ...defaultThinking,
          model: provider.model,
          temperature: 0.75,
          stream: true,
          messages: [
            {
              role: "system",
              content:
                "你是小说续写助手，只输出下一章正文。第一行是章节标题，其后是正文。不要解释写作方法。",
            },
            {
              role: "user",
              content: streamContinuePrompt(
                project,
                project?.continuePrompt || settings.prompts.continue
              ),
            },
          ],
        })

        for await (const chunk of completion) {
          const delta = chunk.choices[0]?.delta?.content ?? ""
          if (!delta) {
            continue
          }
          content += delta
          controller.enqueue(
            encoder.encode(toNdjson([{ type: "delta", content: delta }]))
          )
        }

        const parsed = parseStreamDraft(title, content)
        title = parsed.title
        controller.enqueue(
          encoder.encode(toNdjson([{ type: "done", draft: parsed }]))
        )
      } catch (error) {
        const fallback = mockContinue(project)
        controller.enqueue(
          encoder.encode(
            toNdjson([
              { type: "title", title: fallback.draft.title },
              { type: "delta", content: fallback.draft.content },
              {
                type: "done",
                draft: fallback.draft,
                note:
                  error instanceof Error
                    ? error.message
                    : "AI 调用失败，已使用本地续写",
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

async function createClient(scene: SceneKey, selectedProvider?: AiProvider) {
  const provider = selectedProvider ?? (await getProviderForScene(scene))

  if (!provider) {
    throw new Error("未配置当前场景的 AI 模型")
  }

  return new OpenAI({
    apiKey: provider.apiKey || "ollama",
    baseURL: normalizeBaseUrl(provider.baseUrl),
  })
}

async function getProviderById(providerId: string) {
  const settings = await getAppSettings()

  return settings.providers.find((provider) => provider.id === providerId)
}

function isProviderReady(
  provider: AiProvider | undefined
): provider is AiProvider {
  return Boolean(provider?.apiKey || isOllamaUrl(provider?.baseUrl))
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

function parseAiJson(content: string, scene: string) {
  const text = stripJsonFence(content)
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`${scene}返回非 JSON：${text.slice(0, 120)}`)
  }
}

function mockResponse(
  mode: "chapterAnalyze" | "continue",
  project?: ProjectPayload
): AiResponse {
  if (mode === "chapterAnalyze") {
    const chapter = project?.chapter ?? project?.chapters?.at(-1)
    const base = project?.memory
      ? normalizeReturnedMemory(project.memory)
      : fallbackMemory
    const incoming: Partial<Memory> = {
      summary: `${project?.name ?? "当前小说"} 已吸收「${chapter?.title ?? "当前章节"}」的核心信息。`,
      outline: [
        createReturnedMemoryItem(
          `${chapter?.title ?? "当前章节"}：本章完成一次剧情推进，后续需要承接结果。`,
          chapter?.title ?? ""
        ),
      ],
      characters: [
        {
          id: "主角",
          name: "主角",
          aliases: [],
          role: "主角",
          summary: "当前处境仍有压力，需要在下一章做出选择。",
          appearance: "",
          personality: "目标明确，行动前会复盘线索。",
          motivation: "解决当前冲突并推进主线。",
          relationships: ["关键同伴：可承担信息补足和情绪反应。"],
          abilities: [],
          status: "待人工校准",
          firstSeen: chapter?.title ?? "",
          lastSeen: chapter?.title ?? "",
          notes: ["本地分析结果，建议后续用 AI 重新搜刮。"],
        },
      ],
      style: [
        createReturnedMemoryItem(
          "保留原文称谓、视角和章节标题格式。",
          chapter?.title ?? ""
        ),
        createReturnedMemoryItem(
          "对白用于推进关系，叙述用于补足心理。",
          chapter?.title ?? ""
        ),
      ],
      timeline: [
        createReturnedMemoryItem(
          `${chapter?.title ?? "当前章节"}：最近剧情节点。`,
          chapter?.title ?? ""
        ),
      ],
      unresolved: [
        createReturnedMemoryItem(
          "关键线索需要在后续章节再次触碰。",
          chapter?.title ?? ""
        ),
      ],
      goldenFinger: [
        createReturnedMemoryItem(
          "核心能力或特殊资源继续遵守已出现边界。",
          chapter?.title ?? ""
        ),
      ],
      worldbuilding: [
        createReturnedMemoryItem(
          "地点、组织与规则以原文已出现内容为准。",
          chapter?.title ?? ""
        ),
      ],
      constraints: [
        createReturnedMemoryItem(
          "续写不得突然引入未铺垫的新设定。",
          chapter?.title ?? ""
        ),
      ],
      analyzedChapterIds: chapter?.id ? [chapter.id] : [],
    }

    return {
      mode,
      memory: mergeMemory(base, incoming),
      note: "已使用本地逐章分析",
    }
  }

  return mockContinue(project)
}

function mockContinue(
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

function plotAgentPrompt(
  project: ProjectPayload | undefined,
  prompts: Record<SceneKey, string>
) {
  const memory = project?.memory ?? fallbackMemory
  const chapter = project?.chapter

  return [
    prompts.chapterAnalyze,
    prompts.plotAnalyze,
    "任务：只分析当前章节的剧情推进和大纲变化，输出本章增量，不要重写完整项目记忆。",
    "记忆条目必须使用当前结构：text、firstSeen、lastSeen、status、importance。importance 为 1-5。",
    "已有轻量剧情记忆：",
    JSON.stringify(
      {
        摘要: memory.summary,
        大纲: formatPromptMemoryItems(memory.outline).slice(-20),
      },
      null,
      2
    ),
    "当前章节：",
    JSON.stringify(chapter ?? null, null, 2),
    "请只输出以下 JSON：",
    "{",
    '  "summary": "本章后项目全局状态，120字内",',
    '  "outline": [{ "text": "长期有效的大纲节点", "firstSeen": "首次章节", "lastSeen": "最近章节", "status": "active", "importance": 4 }],',
    '  "note": "简短状态"',
    "}",
  ].join("\n")
}

function timelineAgentPrompt(
  project: ProjectPayload | undefined,
  prompts: Record<SceneKey, string>
) {
  const memory = project?.memory ?? fallbackMemory
  const chapter = project?.chapter

  return [
    prompts.chapterAnalyze,
    prompts.timelineAnalyze,
    "任务：只分析当前章节的时间线节点、事件顺序、阶段变化和因果承接，输出本章增量。",
    "记忆条目必须使用当前结构：text、firstSeen、lastSeen、status、importance。importance 为 1-5。",
    "已有轻量时间线记忆：",
    JSON.stringify(
      {
        时间线: formatPromptMemoryItems(memory.timeline).slice(-30),
      },
      null,
      2
    ),
    "当前章节：",
    JSON.stringify(chapter ?? null, null, 2),
    "请只输出以下 JSON：",
    "{",
    '  "timeline": [{ "text": "时间线节点", "firstSeen": "首次章节", "lastSeen": "最近章节", "status": "active", "importance": 4 }],',
    '  "note": "简短状态"',
    "}",
  ].join("\n")
}

function characterAgentPrompt(
  project: ProjectPayload | undefined,
  prompts: Record<SceneKey, string>
) {
  const memory = project?.memory ?? fallbackMemory
  const chapter = project?.chapter

  return [
    prompts.chapterAnalyze,
    prompts.characterAnalyze,
    "任务：只分析当前章节的角色信息，输出本章出现或状态变化的角色增量。",
    "优先复用已有角色 id/name/aliases；不确定同一人时在 notes 中说明，不要硬合并。",
    "已有角色索引：",
    JSON.stringify(
      memory.characters
        .filter((character) => !character.disabled)
        .slice(0, 80)
        .map((character) => ({
          id: character.id,
          name: character.name,
          aliases: character.aliases,
          role: character.role,
          summary: character.summary,
          status: character.status,
          lastSeen: character.lastSeen,
        })),
      null,
      2
    ),
    "当前章节：",
    JSON.stringify(chapter ?? null, null, 2),
    "请只输出以下 JSON：",
    "{",
    '  "characters": [{',
    '    "id": "稳定短标识，已有角色必须复用原 id",',
    '    "name": "角色名",',
    '    "aliases": ["别名"],',
    '    "role": "定位",',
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
  prompts: Record<SceneKey, string>
) {
  const memory = project?.memory ?? fallbackMemory
  const chapter = project?.chapter

  return [
    prompts.chapterAnalyze,
    prompts.settingAnalyze,
    "任务：只分析当前章节的伏笔、金手指、世界观和续写约束，输出本章增量。",
    "记忆条目必须使用当前结构：text、firstSeen、lastSeen、status、importance。importance 为 1-5。",
    "已有轻量设定记忆：",
    JSON.stringify(
      {
        伏笔: formatPromptMemoryItems(memory.unresolved).slice(-20),
        金手指: formatPromptMemoryItems(memory.goldenFinger).slice(-20),
        世界观: formatPromptMemoryItems(memory.worldbuilding).slice(-20),
        约束: formatPromptMemoryItems(memory.constraints).slice(-20),
      },
      null,
      2
    ),
    "当前章节：",
    JSON.stringify(chapter ?? null, null, 2),
    "请只输出以下 JSON：",
    "{",
    '  "unresolved": [{ "text": "伏笔/悬念", "firstSeen": "埋下章节", "lastSeen": "最近提及章节", "status": "active", "importance": 4 }],',
    '  "goldenFinger": [{ "text": "金手指/系统/特殊能力", "firstSeen": "首次章节", "lastSeen": "最近使用章节", "status": "active", "importance": 5 }],',
    '  "worldbuilding": [{ "text": "世界观/势力/规则", "firstSeen": "首次章节", "lastSeen": "最近确认章节", "status": "active", "importance": 4 }],',
    '  "constraints": [{ "text": "续写约束", "firstSeen": "首次章节", "lastSeen": "最近确认章节", "status": "active", "importance": 5 }],',
    '  "note": "简短状态"',
    "}",
  ].join("\n")
}

function styleAgentPrompt(
  project: ProjectPayload | undefined,
  prompts: Record<SceneKey, string>
) {
  const memory = project?.memory ?? fallbackMemory
  const chapter = project?.chapter

  return [
    prompts.chapterAnalyze,
    prompts.styleAnalyze,
    "任务：只分析当前章节体现出来的文本风格，输出本章增量。",
    "文本风格只能描述当前项目文本特征，不要提任何现实作者。",
    "记忆条目必须使用当前结构：text、firstSeen、lastSeen、status、importance。importance 为 1-5。",
    "已有轻量风格记忆：",
    JSON.stringify(
      {
        风格: formatPromptMemoryItems(memory.style).slice(-20),
      },
      null,
      2
    ),
    "当前章节：",
    JSON.stringify(chapter ?? null, null, 2),
    "请只输出以下 JSON：",
    "{",
    '  "style": [{ "text": "文本特征，不提现实作者", "firstSeen": "首次章节", "lastSeen": "最近章节", "status": "active", "importance": 3 }],',
    '  "note": "简短状态"',
    "}",
  ].join("\n")
}

function memoryCompactPrompt(
  project: ProjectPayload | undefined,
  prompt: string
) {
  const memory = project?.memory ?? fallbackMemory

  return [
    prompt,
    "任务：梳理当前项目记忆，去重、合并近义条目、压缩过长内容，保留长期影响续写的信息。",
    "不要删除 analyzedChapterIds，不要新增章节事实；只整理已有记忆。角色 id 尽量保持稳定。",
    "记忆条目必须使用当前结构：text、firstSeen、lastSeen、status、importance。importance 为 1-5。",
    "最近章节仅用于判断 lastSeen 和状态，不要当成新分析任务：",
    JSON.stringify(project?.recentChapters ?? [], null, 2).slice(0, 12000),
    "当前完整记忆：",
    JSON.stringify(memory, null, 2).slice(0, 36000),
    "请只输出以下 JSON：",
    "{",
    '  "mode": "memoryCompact",',
    '  "memory": {',
    '    "summary": "全局状态，120字内",',
    '    "outline": [{ "text": "长期有效的大纲节点", "firstSeen": "首次章节", "lastSeen": "最近章节", "status": "active", "importance": 4 }],',
    '    "characters": [{ "id": "稳定短标识", "name": "角色名", "aliases": ["别名"], "role": "定位", "summary": "人物设定摘要", "appearance": "外貌", "personality": "性格", "motivation": "动机", "relationships": ["关系"], "abilities": ["能力/资源"], "status": "当前状态", "firstSeen": "首次出现章节", "lastSeen": "最近出现章节", "notes": ["备注"] }],',
    '    "style": [{ "text": "文本特征，不提现实作者", "firstSeen": "首次章节", "lastSeen": "最近章节", "status": "active", "importance": 3 }],',
    '    "timeline": [{ "text": "时间线节点", "firstSeen": "首次章节", "lastSeen": "最近章节", "status": "active", "importance": 4 }],',
    '    "unresolved": [{ "text": "伏笔/悬念", "firstSeen": "埋下章节", "lastSeen": "最近提及章节", "status": "active", "importance": 4 }],',
    '    "goldenFinger": [{ "text": "金手指/系统/特殊能力", "firstSeen": "首次章节", "lastSeen": "最近使用章节", "status": "active", "importance": 5 }],',
    '    "worldbuilding": [{ "text": "世界观/势力/规则", "firstSeen": "首次章节", "lastSeen": "最近确认章节", "status": "active", "importance": 4 }],',
    '    "constraints": [{ "text": "续写约束", "firstSeen": "首次章节", "lastSeen": "最近确认章节", "status": "active", "importance": 5 }],',
    '    "analyzedChapterIds": ["已分析章节 id"]',
    "  },",
    '  "note": "简短状态"',
    "}",
  ].join("\n")
}

function buildChapterAnalyzeResponse(
  project: ProjectPayload | undefined,
  results: ChapterAgentResult[]
) {
  const chapter = project?.chapter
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
  const memory = mergeMemory(base, {
    summary: plot?.data.summary || base.summary,
    outline: plot?.data.outline ?? [],
    characters: normalizeReturnedCharacters(characters?.data.characters ?? []),
    timeline: timeline?.data.timeline ?? [],
    style: style?.data.style ?? [],
    unresolved: setting?.data.unresolved ?? [],
    goldenFinger: setting?.data.goldenFinger ?? [],
    worldbuilding: setting?.data.worldbuilding ?? [],
    constraints: setting?.data.constraints ?? [],
    analyzedChapterIds: chapter?.id ? [chapter.id] : [],
  })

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

function normalizeReturnedCharacters(
  characters: z.infer<typeof characterSchema>[]
): CharacterProfile[] {
  return characters.map((character) => ({
    id: character.id || createId(character.name),
    name: character.name,
    aliases: character.aliases ?? [],
    role: character.role ?? "角色",
    disabled: character.disabled ?? false,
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

function continuePrompt(project: ProjectPayload | undefined, prompt: string) {
  return [
    prompt,
    "请根据续写上下文中的最近章节、目标字数、角色、大纲、风格、时间线、伏笔金手指、世界观和约束续写下一章。",
    "请只输出以下 JSON 结构：",
    "{",
    '  "mode": "continue",',
    '  "draft": { "title": "章节标题", "content": "正文" },',
    '  "note": "简短状态"',
    "}",
    `目标字数：${project?.targetWords ?? 3000}`,
    `参考最近章节数：${project?.recentChapterCount ?? 3}`,
    getFocusCharacterPrompt(project),
    "续写上下文如下：",
    JSON.stringify(buildContinuationContext(project), null, 2).slice(0, 32000),
  ].join("\n")
}

function streamContinuePrompt(
  project: ProjectPayload | undefined,
  prompt: string
) {
  return [
    prompt,
    `目标字数：${project?.targetWords ?? 3000}`,
    `参考最近章节数：${project?.recentChapterCount ?? 3}`,
    getFocusCharacterPrompt(project),
    "请根据续写上下文中的最近章节、角色、大纲、风格、时间线、伏笔金手指、世界观和约束续写下一章。",
    "输出格式：第一行章节标题，空一行后输出正文。不要输出 JSON，不要解释。",
    "续写上下文如下：",
    JSON.stringify(buildContinuationContext(project), null, 2).slice(0, 32000),
  ].join("\n")
}

function buildContinuationContext(project: ProjectPayload | undefined) {
  const memory = project?.memory ?? fallbackMemory
  const activeCharacters = memory.characters.filter(
    (character) => !character.disabled
  )
  const focusedCharacters = getFocusedCharacters(project, activeCharacters)

  return {
    项目名: project?.name ?? "当前小说",
    目标字数: project?.targetWords ?? 3000,
    参考最近章节数: project?.recentChapterCount ?? 3,
    最近章节: project?.recentChapters ?? [],
    当前新章: project?.currentDraft ?? null,
    摘要: memory.summary,
    角色: activeCharacters,
    出场倾向角色: focusedCharacters.map((character, index) => ({
      顺序: index + 1,
      角色: character.name,
      提示: "提高出场率，但不要强制只让该角色出场。",
    })),
    大纲: formatPromptMemoryItems(memory.outline),
    风格: formatPromptMemoryItems(memory.style),
    时间线: formatPromptMemoryItems(memory.timeline),
    伏笔: formatPromptMemoryItems(memory.unresolved),
    金手指: formatPromptMemoryItems(memory.goldenFinger),
    世界观: formatPromptMemoryItems(memory.worldbuilding),
    约束: formatPromptMemoryItems(memory.constraints),
  }
}

function formatPromptMemoryItems(items: z.infer<typeof memoryItemSchema>[]) {
  return items.map((item) => {
    const normalized = createReturnedMemoryItem(item)
    return {
      内容: normalized.text,
      首次: normalized.firstSeen || "待补充",
      最近: normalized.lastSeen || "待补充",
      状态: normalized.status ?? "active",
      重要度: normalized.importance ?? 3,
    }
  })
}

function getFocusedCharacters(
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

function getFocusCharacterPrompt(project: ProjectPayload | undefined) {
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

function normalizeReturnedMemory(memory: z.infer<typeof memorySchema>): Memory {
  return {
    summary: memory.summary,
    outline: normalizeReturnedMemoryItems(memory.outline),
    characters: memory.characters.map((character) => ({
      id: character.id || createId(character.name),
      name: character.name,
      aliases: character.aliases ?? [],
      role: character.role ?? "角色",
      disabled: character.disabled ?? false,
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

function normalizeReturnedMemoryItems(
  items: z.infer<typeof memoryItemSchema>[]
): MemoryItem[] {
  return items
    .map((item) => createReturnedMemoryItem(item))
    .filter((item) => item.text)
}

function createReturnedMemoryItem(
  item: z.infer<typeof memoryItemSchema>,
  chapterTitle = ""
): MemoryItem {
  if (typeof item === "string") {
    const text = item.trim()
    return {
      id: createId(text),
      text,
      firstSeen: chapterTitle,
      lastSeen: chapterTitle,
      status: "active",
      importance: 3,
    }
  }

  const text = item.text.trim()
  return {
    id: item.id || createId(text),
    text,
    firstSeen: item.firstSeen ?? chapterTitle,
    lastSeen: item.lastSeen ?? item.firstSeen ?? chapterTitle,
    status: item.status ?? "active",
    importance: item.importance ?? 3,
  }
}

function createId(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/[^\u4e00-\u9fa5a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || `角色${Date.now()}`
  )
}

function parseStreamDraft(fallbackTitle: string, raw: string): Draft {
  const trimmed = raw.trim()
  const [firstLine = fallbackTitle, ...rest] = trimmed.split("\n")
  const title = firstLine.replace(/^#+\s*/, "").trim() || fallbackTitle
  const content = rest.join("\n").trim() || trimmed

  return { title, content }
}

function toNdjson(items: unknown[]) {
  return `${items.map((item) => JSON.stringify(item)).join("\n")}\n`
}
