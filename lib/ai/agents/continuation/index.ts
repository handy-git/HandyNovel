import OpenAI from "openai"
import { z } from "zod"

import { getProviderForScene } from "@/lib/app-settings"
import { getWorkspaceSettings } from "@/lib/workspace-settings"
import type { Draft } from "@/lib/novel"
import {
  continueResponseSchema,
  createClient,
  defaultThinking,
  fallbackMemory,
  formatPromptMemoryItems,
  getFocusedCharacters,
  getFocusCharacterPrompt,
  isProviderReady,
  mockContinue,
  parseAiJson,
  parseStreamDraft,
  toNdjson,
  type AiResponse,
  type ProjectPayload,
} from "@/lib/ai/shared"

const chapterPlanSchema = z.object({
  titleHint: z.string(),
  goal: z.string(),
  opening: z.string(),
  keyBeats: z.array(z.string()),
  characterMoves: z.array(z.string()),
  continuityNotes: z.array(z.string()),
  foreshadows: z.array(z.string()),
  avoid: z.array(z.string()),
})

const draftReviewSchema = z.object({
  pass: z.boolean(),
  severity: z.enum(["low", "medium", "high"]),
  issues: z.array(z.string()),
  revisionAdvice: z.string(),
})

type ChapterPlan = z.infer<typeof chapterPlanSchema>
type DraftReview = z.infer<typeof draftReviewSchema>
type ContinuationContext = ReturnType<typeof buildContinuationContext>

export async function callContinuation(project: ProjectPayload | undefined) {
  const settings = await getWorkspaceSettings()
  const provider = await getProviderForScene("continue")

  if (!isProviderReady(provider)) {
    return mockContinue(project)
  }

  const client = await createClient("continue")
  const prompt = project?.continuePrompt || settings.prompts.continue
  const context = buildContinuationContext(project)
  const plan = await planContinuation(
    client,
    provider.model,
    project,
    prompt,
    context
  )
  const draft = await draftContinuation(
    client,
    provider.model,
    project,
    prompt,
    context,
    plan
  )
  const review = await reviewContinuation(
    client,
    provider.model,
    project,
    prompt,
    context,
    plan,
    draft
  )
  const finalDraft = shouldReviseDraft(review)
    ? await reviseContinuation(
        client,
        provider.model,
        project,
        prompt,
        context,
        plan,
        draft,
        review
      )
    : draft

  return {
    mode: "continue",
    draft: finalDraft,
    note: buildContinueNote(review, finalDraft !== draft),
  } satisfies AiResponse
}

export async function streamContinuation(project: ProjectPayload | undefined) {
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
        const prompt = project?.continuePrompt || settings.prompts.continue
        const context = buildContinuationContext(project)
        const plan = await planContinuation(
          client,
          provider.model,
          project,
          prompt,
          context
        )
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
              content: streamContinuePrompt(project, prompt, context, plan),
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
        const finalDraft = await finalizeStreamDraft(
          client,
          provider.model,
          project,
          prompt,
          context,
          plan,
          parsed
        )
        controller.enqueue(
          encoder.encode(
            toNdjson([
              { type: "done", draft: finalDraft.draft, note: finalDraft.note },
            ])
          )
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

async function planContinuation(
  client: OpenAI,
  model: string,
  project: ProjectPayload | undefined,
  prompt: string,
  context: ContinuationContext
) {
  const completion = await client.chat.completions.create({
    ...defaultThinking,
    model,
    temperature: 0.35,
    messages: [
      {
        role: "system",
        content:
          "你是小说章节规划助手，只规划下一章关键节拍，不写正文。不要声称模仿任何现实作者。只输出 JSON。",
      },
      {
        role: "user",
        content: planContinuationPrompt(project, prompt, context),
      },
    ],
  })
  const content = completion.choices[0]?.message?.content

  if (!content) {
    throw new Error("章节规划返回为空，请稍后重试")
  }

  return chapterPlanSchema.parse(parseAiJson(content, "章节规划"))
}

async function draftContinuation(
  client: OpenAI,
  model: string,
  project: ProjectPayload | undefined,
  prompt: string,
  context: ContinuationContext,
  plan: ChapterPlan
) {
  const completion = await client.chat.completions.create({
    ...defaultThinking,
    model,
    temperature: 0.75,
    messages: [
      {
        role: "system",
        content:
          "你是小说续写助手，只延续当前项目文本特征和已沉淀设定。不要声称模仿任何现实作者。只输出 JSON。",
      },
      {
        role: "user",
        content: draftContinuationPrompt(project, prompt, context, plan),
      },
    ],
  })
  const content = completion.choices[0]?.message?.content

  if (!content) {
    throw new Error("正文续写返回为空，请稍后重试")
  }

  return continueResponseSchema.parse(parseAiJson(content, "续写")).draft
}

async function reviewContinuation(
  client: OpenAI,
  model: string,
  project: ProjectPayload | undefined,
  prompt: string,
  context: ContinuationContext,
  plan: ChapterPlan,
  draft: Draft
) {
  const completion = await client.chat.completions.create({
    ...defaultThinking,
    model,
    temperature: 0.2,
    messages: [
      {
        role: "system",
        content:
          "你是小说续写质检助手，只检查下一章是否承接上下文和章节计划。不要润色正文。只输出 JSON。",
      },
      {
        role: "user",
        content: reviewContinuationPrompt(
          project,
          prompt,
          context,
          plan,
          draft
        ),
      },
    ],
  })
  const content = completion.choices[0]?.message?.content

  if (!content) {
    throw new Error("续写自检返回为空，请稍后重试")
  }

  return draftReviewSchema.parse(parseAiJson(content, "续写自检"))
}

async function reviseContinuation(
  client: OpenAI,
  model: string,
  project: ProjectPayload | undefined,
  prompt: string,
  context: ContinuationContext,
  plan: ChapterPlan,
  draft: Draft,
  review: DraftReview
) {
  const completion = await client.chat.completions.create({
    ...defaultThinking,
    model,
    temperature: 0.55,
    messages: [
      {
        role: "system",
        content:
          "你是小说修订助手，只根据质检意见修订下一章。不要声称模仿任何现实作者。只输出 JSON。",
      },
      {
        role: "user",
        content: reviseContinuationPrompt(
          project,
          prompt,
          context,
          plan,
          draft,
          review
        ),
      },
    ],
  })
  const content = completion.choices[0]?.message?.content

  if (!content) {
    throw new Error("续写修订返回为空，请稍后重试")
  }

  return continueResponseSchema.parse(parseAiJson(content, "续写修订")).draft
}

async function finalizeStreamDraft(
  client: OpenAI,
  model: string,
  project: ProjectPayload | undefined,
  prompt: string,
  context: ContinuationContext,
  plan: ChapterPlan,
  draft: Draft
) {
  try {
    const review = await reviewContinuation(
      client,
      model,
      project,
      prompt,
      context,
      plan,
      draft
    )
    const finalDraft = shouldReviseDraft(review)
      ? await reviseContinuation(
          client,
          model,
          project,
          prompt,
          context,
          plan,
          draft,
          review
        )
      : draft

    return {
      draft: finalDraft,
      note: buildContinueNote(review, finalDraft !== draft),
    }
  } catch (error) {
    return {
      draft,
      note:
        error instanceof Error
          ? `续写已完成，自检跳过：${error.message}`
          : "续写已完成，自检跳过",
    }
  }
}

function planContinuationPrompt(
  project: ProjectPayload | undefined,
  prompt: string,
  context: ContinuationContext
) {
  return [
    prompt,
    "任务：先规划下一章，不要写正文。计划只保留关键节拍，给正文留下发挥空间。",
    "规划必须承接最近章节，遵守角色状态、时间线、伏笔、金手指、世界观和约束。",
    "不要突然引入未铺垫的新设定，不要用总结替代场景推进。",
    "请只输出以下 JSON 结构：",
    "{",
    '  "titleHint": "章节标题建议",',
    '  "goal": "本章核心目标",',
    '  "opening": "开场承接点",',
    '  "keyBeats": ["关键剧情节拍"],',
    '  "characterMoves": ["角色行动或关系推进"],',
    '  "continuityNotes": ["必须承接的上下文"],',
    '  "foreshadows": ["要回收或继续埋下的伏笔"],',
    '  "avoid": ["本章禁止事项"]',
    "}",
    `目标字数：${project?.targetWords ?? 3000}`,
    `参考最近章节数：${project?.recentChapterCount ?? 3}`,
    getFocusCharacterPrompt(project),
    "续写上下文如下：",
    JSON.stringify(context, null, 2).slice(0, 32000),
  ].join("\n")
}

function draftContinuationPrompt(
  project: ProjectPayload | undefined,
  prompt: string,
  context: ContinuationContext,
  plan: ChapterPlan
) {
  return [
    prompt,
    "请根据章节计划和续写上下文写下一章正文。",
    "要求：正文必须是具体场景推进，有动作、对话、心理和信息变化；不要写成大纲、总结或说明文。",
    "要求：严格承接上一章结尾，遵守角色状态、时间线、伏笔、金手指、世界观和约束。",
    "要求：允许自然扩写计划，但不得违背计划中的 avoid。",
    "请只输出以下 JSON 结构：",
    "{",
    '  "mode": "continue",',
    '  "draft": { "title": "章节标题", "content": "正文" },',
    '  "note": "简短状态"',
    "}",
    `目标字数：${project?.targetWords ?? 3000}`,
    `参考最近章节数：${project?.recentChapterCount ?? 3}`,
    getFocusCharacterPrompt(project),
    "章节计划：",
    JSON.stringify(plan, null, 2),
    "续写上下文如下：",
    JSON.stringify(context, null, 2).slice(0, 32000),
  ].join("\n")
}

function reviewContinuationPrompt(
  project: ProjectPayload | undefined,
  prompt: string,
  context: ContinuationContext,
  plan: ChapterPlan,
  draft: Draft
) {
  return [
    prompt,
    "任务：检查下一章草稿是否满足续写要求。不要重写正文。",
    "重点检查：是否承接上一章；是否违背角色状态；是否引入未铺垫设定；是否偏离章节计划；是否像总结而不是正文；是否明显不足目标字数。",
    "只有出现严重断层、严重跑偏、严重设定冲突或明显不是正文时，severity 才能为 high。",
    "请只输出以下 JSON 结构：",
    "{",
    '  "pass": true,',
    '  "severity": "low",',
    '  "issues": ["问题列表，没有问题则为空数组"],',
    '  "revisionAdvice": "如需修订，给出明确修订方向；否则写无需修订"',
    "}",
    `目标字数：${project?.targetWords ?? 3000}`,
    "章节计划：",
    JSON.stringify(plan, null, 2),
    "续写上下文摘要：",
    JSON.stringify(context, null, 2).slice(0, 18000),
    "草稿：",
    JSON.stringify(draft, null, 2).slice(0, 36000),
  ].join("\n")
}

function reviseContinuationPrompt(
  project: ProjectPayload | undefined,
  prompt: string,
  context: ContinuationContext,
  plan: ChapterPlan,
  draft: Draft,
  review: DraftReview
) {
  return [
    prompt,
    "请根据自检意见修订下一章。保留原草稿中可用的场景和表达，只修严重问题。",
    "修订必须继续遵守章节计划、最近章节、角色状态、时间线、伏笔、金手指、世界观和约束。",
    "请只输出以下 JSON 结构：",
    "{",
    '  "mode": "continue",',
    '  "draft": { "title": "章节标题", "content": "修订后的正文" },',
    '  "note": "简短状态"',
    "}",
    `目标字数：${project?.targetWords ?? 3000}`,
    "章节计划：",
    JSON.stringify(plan, null, 2),
    "自检意见：",
    JSON.stringify(review, null, 2),
    "续写上下文摘要：",
    JSON.stringify(context, null, 2).slice(0, 18000),
    "原草稿：",
    JSON.stringify(draft, null, 2).slice(0, 36000),
  ].join("\n")
}

function streamContinuePrompt(
  project: ProjectPayload | undefined,
  prompt: string,
  context: ContinuationContext,
  plan: ChapterPlan
) {
  return [
    prompt,
    `目标字数：${project?.targetWords ?? 3000}`,
    `参考最近章节数：${project?.recentChapterCount ?? 3}`,
    getFocusCharacterPrompt(project),
    "请根据章节计划和续写上下文写下一章正文。",
    "要求：正文必须是具体场景推进，有动作、对话、心理和信息变化；不要写成大纲、总结或说明文。",
    "要求：严格承接上一章结尾，遵守角色状态、时间线、伏笔、金手指、世界观和约束。",
    "输出格式：第一行章节标题，空一行后输出正文。不要输出 JSON，不要解释。",
    "章节计划：",
    JSON.stringify(plan, null, 2),
    "续写上下文如下：",
    JSON.stringify(context, null, 2).slice(0, 32000),
  ].join("\n")
}

function shouldReviseDraft(review: DraftReview) {
  return !review.pass && review.severity === "high" && review.issues.length > 0
}

function buildContinueNote(review: DraftReview, revised: boolean) {
  if (revised) {
    return `已规划、续写并根据自检修订：${review.revisionAdvice}`
  }

  if (review.issues.length > 0) {
    return `已规划、续写并完成自检：${review.issues.join("；")}`
  }

  return "已规划、续写并完成自检"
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
