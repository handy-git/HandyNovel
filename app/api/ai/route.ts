import OpenAI from "openai"
import { NextResponse } from "next/server"
import { z } from "zod"

import {
  buildContinuation,
  mergeMemory,
  type CharacterProfile,
  type Draft,
  type Memory,
} from "@/lib/novel"
import {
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
  outline: z.array(z.string()),
  characters: z.array(characterSchema),
  style: z.array(z.string()),
  timeline: z.array(z.string()),
  unresolved: z.array(z.string()),
  goldenFinger: z.array(z.string()),
  worldbuilding: z.array(z.string()),
  constraints: z.array(z.string()),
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
  mode: z.enum(["analyze", "chapterAnalyze", "continue"]),
  project: projectPayloadSchema.optional(),
  stream: z.boolean().optional(),
})

const chapterAnalyzeResponseSchema = z.object({
  mode: z.literal("chapterAnalyze"),
  memory: memorySchema,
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
  | z.infer<typeof continueResponseSchema>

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

  let data: AiResponse

  try {
    data =
      mode === "chapterAnalyze"
        ? await callChapterAnalyze(project)
        : await callContinuation(project)
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "AI 调用失败，请检查模型配置"
    if (mode === "chapterAnalyze") {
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

  return NextResponse.json(data)
}

async function readJson(request: Request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}

async function callChapterAnalyze(project: ProjectPayload | undefined) {
  const settings = await getWorkspaceSettings()
  const provider = await getProviderForScene("chapterAnalyze")

  if (!isProviderReady(provider)) {
    throw new Error("未配置逐章搜刮模型，请先检查场景绑定")
  }

  const client = await createClient("chapterAnalyze")
  const completion = await client.chat.completions.create({
    ...defaultThinking,
    model: provider.model,
    temperature: 0.2,
    messages: [
      {
        role: "system",
        content:
          "你是小说项目记忆分析器，只沉淀当前项目内部设定。不要声称模仿任何现实作者。只输出 JSON。",
      },
      {
        role: "user",
        content: chapterAnalyzePrompt(project, settings.prompts.chapterAnalyze),
      },
    ],
  })
  const content = completion.choices[0]?.message?.content

  if (!content) {
    throw new Error("AI 返回为空，请稍后重试")
  }

  const data = chapterAnalyzeResponseSchema.parse(
    parseAiJson(content, "逐章搜刮")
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

async function createClient(scene: SceneKey) {
  const provider = await getProviderForScene(scene)

  if (!provider) {
    throw new Error("未配置当前场景的 AI 模型")
  }

  return new OpenAI({
    apiKey: provider.apiKey || "ollama",
    baseURL: normalizeBaseUrl(provider.baseUrl),
  })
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
        `${chapter?.title ?? "当前章节"}：本章完成一次剧情推进，后续需要承接结果。`,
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
        "保留原文称谓、视角和章节标题格式。",
        "对白用于推进关系，叙述用于补足心理。",
      ],
      timeline: [`${chapter?.title ?? "当前章节"}：最近剧情节点。`],
      unresolved: ["关键线索需要在后续章节再次触碰。"],
      goldenFinger: ["核心能力或特殊资源继续遵守已出现边界。"],
      worldbuilding: ["地点、组织与规则以原文已出现内容为准。"],
      constraints: ["续写不得突然引入未铺垫的新设定。"],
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

function chapterAnalyzePrompt(
  project: ProjectPayload | undefined,
  prompt: string
) {
  const memory = project?.memory ?? fallbackMemory
  const existingJson = {
    大纲: memory.outline,
    风格: memory.style,
    时间线: memory.timeline,
    伏笔: memory.unresolved,
    金手指: memory.goldenFinger,
    世界观: memory.worldbuilding,
    约束: memory.constraints,
    角色: memory.characters.filter((character) => !character.disabled),
  }

  return [
    prompt,
    "任务：搜刮当前章节内容，并结合已有 JSON 记忆进行整合更新。不要只总结本章，要把能长期影响续写的信息填充回对应 JSON 字段。",
    "已有 JSON 记忆：",
    JSON.stringify(existingJson, null, 2),
    "当前章节：",
    JSON.stringify(project?.chapter ?? null, null, 2),
    "请只输出以下 JSON 结构：",
    "{",
    '  "mode": "chapterAnalyze",',
    '  "memory": {',
    '    "summary": "全局状态，120字内",',
    '    "outline": ["长期有效的大纲节点"],',
    '    "characters": [{',
    '      "id": "稳定短标识",',
    '      "name": "角色名",',
    '      "aliases": ["别名"],',
    '      "role": "定位",',
    '      "summary": "人物设定摘要",',
    '      "appearance": "外貌",',
    '      "personality": "性格",',
    '      "motivation": "动机",',
    '      "relationships": ["关系"],',
    '      "abilities": ["能力/资源"],',
    '      "status": "当前状态",',
    '      "firstSeen": "首次出现章节",',
    '      "lastSeen": "最近出现章节",',
    '      "notes": ["备注"]',
    "    }],",
    '    "style": ["文本特征，不提现实作者"],',
    '    "timeline": ["时间线节点"],',
    '    "unresolved": ["伏笔/悬念"],',
    '    "goldenFinger": ["金手指/系统/特殊能力"],',
    '    "worldbuilding": ["世界观/势力/规则"],',
    '    "constraints": ["续写约束"],',
    '    "analyzedChapterIds": ["当前章节 id"]',
    "  },",
    '  "note": "简短状态"',
    "}",
  ].join("\n")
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
    大纲: memory.outline,
    风格: memory.style,
    时间线: memory.timeline,
    伏笔: memory.unresolved,
    金手指: memory.goldenFinger,
    世界观: memory.worldbuilding,
    约束: memory.constraints,
  }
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
    outline: memory.outline,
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
    style: memory.style,
    timeline: memory.timeline,
    unresolved: memory.unresolved,
    goldenFinger: memory.goldenFinger,
    worldbuilding: memory.worldbuilding,
    constraints: memory.constraints,
    analyzedChapterIds: memory.analyzedChapterIds ?? [],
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
