import OpenAI from "openai"
import { z } from "zod"
import type {
  ChatCompletionCreateParamsNonStreaming,
  ChatCompletionCreateParamsStreaming,
} from "openai/resources/chat/completions"

import { getProviderForScene, type SceneKey } from "@/lib/app-settings"
import { getWorkspaceSettings } from "@/lib/workspace-settings"
import type { Draft } from "@/lib/novel"
import { appendAgentLog } from "@/lib/workspace"
import {
  continueResponseSchema,
  createClient,
  createLoggedChatCompletionText,
  defaultThinking,
  fallbackMemory,
  formatActiveMemoryItems,
  getChatCompletionDelta,
  getFocusedCharacters,
  getFocusCharacterPrompt,
  getProviderById,
  isProviderReady,
  parseAiJson,
  parseStreamDraft,
  toNdjson,
  type AiResponse,
  type ProjectPayload,
} from "@/lib/ai/shared"

const continuationAgentConfigs = {
  continuePlan: {
    label: "章节规划 Agent",
    description: "规划下一章关键节拍",
    scene: "continuePlan",
  },
  continueDraft: {
    label: "正文续写 Agent",
    description: "根据规划和上下文生成正文",
    scene: "continueDraft",
  },
  continueReview: {
    label: "续写自检 Agent",
    description: "检查正文承接、设定和计划一致性",
    scene: "continueReview",
  },
  continueRevise: {
    label: "续写修订 Agent",
    description: "仅在自检发现严重问题时修订正文",
    scene: "continueRevise",
  },
} as const

type ContinuationAgentKey = keyof typeof continuationAgentConfigs
type ContinuationPromptKey =
  | "continuePlan"
  | "continueDraft"
  | "continueReview"
  | "continueRevise"
type ContinuationPrompts = Record<ContinuationPromptKey, string>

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

const webNovelFormatRules = [
  "格式要求：正文必须使用标准网文小说分段格式，不要把正文连成一大段。",
  "格式要求：自然段之间用空行分隔；对白、动作、心理、场景转换需要分别起段。",
  "格式要求：每段不宜过长，避免连续超过约300字不换段；不要用项目符号或小标题拆正文。",
] as const

type ChapterPlan = z.infer<typeof chapterPlanSchema>
type DraftReview = z.infer<typeof draftReviewSchema>
type ContinuationContext = ReturnType<typeof buildContinuationContext>

async function createContinuationRunner(
  agent: ContinuationAgentKey,
  providerOverrideId?: string
) {
  const scene = continuationAgentConfigs[agent].scene
  const provider = providerOverrideId
    ? await getProviderById(providerOverrideId)
    : await getProviderForScene(scene)

  if (!isProviderReady(provider)) {
    throw new Error(
      `未配置${continuationAgentConfigs[agent].label}模型，请先检查场景绑定`
    )
  }

  return {
    client: await createClient(scene, provider),
    model: provider.model,
  }
}

function getContinuationPrompts(
  project: ProjectPayload | undefined,
  settingsPrompts: Record<SceneKey, string>
): ContinuationPrompts {
  return {
    continuePlan:
      project?.continuePrompts?.continuePlan || settingsPrompts.continuePlan,
    continueDraft:
      project?.continuePrompts?.continueDraft || settingsPrompts.continueDraft,
    continueReview:
      project?.continuePrompts?.continueReview ||
      settingsPrompts.continueReview,
    continueRevise:
      project?.continuePrompts?.continueRevise ||
      settingsPrompts.continueRevise,
  }
}

export async function callContinuation(
  project: ProjectPayload | undefined,
  providerOverrideId?: string
) {
  const settings = await getWorkspaceSettings()
  const prompts = getContinuationPrompts(project, settings.prompts)
  const context = buildContinuationContext(project)
  const planRunner = await createContinuationRunner(
    "continuePlan",
    providerOverrideId
  )
  const plan = await planContinuation(
    planRunner.client,
    planRunner.model,
    project,
    prompts,
    context,
    settings.temperatures?.continuePlan
  )
  const draftRunner = await createContinuationRunner(
    "continueDraft",
    providerOverrideId
  )
  const draft = await draftContinuation(
    draftRunner.client,
    draftRunner.model,
    project,
    prompts,
    context,
    plan,
    settings.temperatures?.continueDraft
  )
  const reviewRunner = await createContinuationRunner(
    "continueReview",
    providerOverrideId
  )
  const review = await reviewContinuation(
    reviewRunner.client,
    reviewRunner.model,
    project,
    prompts,
    context,
    plan,
    draft,
    settings.temperatures?.continueReview
  )
  let finalDraft = draft
  if (shouldReviseDraft(review)) {
    const reviseRunner = await createContinuationRunner(
      "continueRevise",
      providerOverrideId
    )
    finalDraft = await reviseContinuation(
      reviseRunner.client,
      reviseRunner.model,
      project,
      prompts,
      context,
      plan,
      draft,
      review,
      settings.temperatures?.continueRevise
    )
  }

  return {
    mode: "continue",
    draft: finalDraft,
    note: buildContinueNote(review, finalDraft !== draft),
  } satisfies AiResponse
}

export async function streamContinuation(
  project: ProjectPayload | undefined,
  providerOverrideId?: string,
  existingResults?: {
    plan?: ChapterPlan
    draft?: Draft
    review?: DraftReview
  }
) {
  const settings = await getWorkspaceSettings()
  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      let title = project?.currentDraft?.title || "续写"
      let content = ""

      const emitAgentStart = (agent: ContinuationAgentKey) => {
        const config = continuationAgentConfigs[agent]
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
      }
      const emitAgentDone = (
        agent: ContinuationAgentKey,
        startedAt: number,
        result: unknown,
        request?: unknown
      ) => {
        const config = continuationAgentConfigs[agent]
        controller.enqueue(
          encoder.encode(
            toNdjson([
              {
                type: "agentDone",
                agent,
                label: config.label,
                elapsedMs: Date.now() - startedAt,
                result,
                request,
              },
            ])
          )
        )
      }
      const emitAgentSkipped = (agent: ContinuationAgentKey, result: unknown) => {
        const config = continuationAgentConfigs[agent]
        controller.enqueue(
          encoder.encode(
            toNdjson([
              {
                type: "agentSkipped",
                agent,
                label: config.label,
                result,
              },
            ])
          )
        )
      }
      const emitAgentError = (agent: ContinuationAgentKey, error: unknown) => {
        const config = continuationAgentConfigs[agent]
        controller.enqueue(
          encoder.encode(
            toNdjson([
              {
                type: "agentError",
                agent,
                label: config.label,
                error:
                  error instanceof Error
                    ? error.message
                    : `${config.label} 执行失败`,
              },
            ])
          )
        )
      }
      const emitRevisionDelta = (content: string) => {
        controller.enqueue(
          encoder.encode(toNdjson([{ type: "revisionDelta", content }]))
        )
      }

      let draftStarted = false
      let draftCompleted = false

      try {
        const prompts = getContinuationPrompts(project, settings.prompts)
        const context = buildContinuationContext(project)

        // Plan: skip if already exists
        let plan: ChapterPlan
        if (existingResults?.plan) {
          plan = existingResults.plan
          emitAgentSkipped("continuePlan", plan)
        } else {
          emitAgentStart("continuePlan")
          const planStartedAt = Date.now()
          try {
            const planRunner = await createContinuationRunner(
              "continuePlan",
              providerOverrideId
            )
            const planBody = {
              ...defaultThinking,
              model: planRunner.model,
              temperature: settings.temperatures?.continuePlan ?? 0.35,
              messages: [
                {
                  role: "system",
                  content:
                    "你是小说章节规划助手，只规划下一章关键节拍，不写正文。不要声称模仿任何现实作者。只输出 JSON。",
                },
                {
                  role: "user",
                  content: planContinuationPrompt(project, prompts, context),
                },
              ],
            }
            plan = await planContinuation(
              planRunner.client,
              planRunner.model,
              project,
              prompts,
              context,
              settings.temperatures?.continuePlan
            )
            emitAgentDone("continuePlan", planStartedAt, plan, planBody)
          } catch (error) {
            emitAgentError("continuePlan", error)
            throw error
          }
        }

        // Draft: skip if already exists
        let draft: Draft
        if (existingResults?.draft) {
          draft = existingResults.draft
          title = draft.title
          content = draft.content
          emitAgentSkipped("continueDraft", summarizeDraft(draft))
        } else {
          emitAgentStart("continueDraft")
          draftStarted = true
          const draftStartedAt = Date.now()
          const draftLogStartedAt = new Date().toISOString()
          const draftRunner = await createContinuationRunner(
            "continueDraft",
            providerOverrideId
          )
          const draftBody = {
            ...defaultThinking,
            model: draftRunner.model,
            temperature: settings.temperatures?.continueDraft ?? 0.75,
            stream: true,
            messages: [
              {
                role: "system",
                content:
                  "你是小说续写助手，只输出下一章正文。第一行是章节标题，其后是正文。不要解释写作方法。",
              },
              {
                role: "user",
                content: streamContinuePrompt(project, prompts, context, plan),
              },
            ],
          } satisfies ChatCompletionCreateParamsStreaming

          try {
            const completion = await draftRunner.client.chat.completions.create(
              draftBody
            )

            for await (const chunk of completion) {
              const delta = getChatCompletionDelta(chunk)
              if (!delta) {
                continue
              }
              content += delta
              controller.enqueue(
                encoder.encode(toNdjson([{ type: "delta", content: delta }]))
              )
            }

            const parsed = parseStreamDraft(title, content)
            assertDraftSuccess(parsed, "正文续写", project)
            await appendAgentLog({
              ...getContinuationLog(project, "continueDraft"),
              status: "success",
              request: draftBody,
              response: {
                content,
                draft: parsed,
              },
              startedAt: draftLogStartedAt,
              endedAt: new Date().toISOString(),
            })
            title = parsed.title
            emitAgentDone("continueDraft", draftStartedAt, summarizeDraft(parsed), draftBody)
            draftCompleted = true
            draft = parsed
          } catch (error) {
            await appendAgentLog({
              ...getContinuationLog(project, "continueDraft"),
              status: "error",
              request: draftBody,
              response: {
                content,
              },
              error,
              startedAt: draftLogStartedAt,
              endedAt: new Date().toISOString(),
            })
            throw error
          }
        }

        const finalDraft = await finalizeStreamDraft(
          project,
          prompts,
          context,
          plan,
          draft,
          providerOverrideId,
          settings.temperatures,
          {
            emitAgentStart,
            emitAgentDone,
            emitAgentSkipped,
            emitAgentError,
            emitRevisionDelta,
          },
          existingResults?.review
        )
        controller.enqueue(
          encoder.encode(
            toNdjson([
              {
                type: "done",
                draft: finalDraft.draft,
                note: finalDraft.note,
                plan,
              },
            ])
          )
        )
      } catch (error) {
        if (draftStarted && !draftCompleted) {
          emitAgentError("continueDraft", error)
        }
        controller.enqueue(
          encoder.encode(
            toNdjson([
              {
                type: "error",
                error:
                  error instanceof Error ? error.message : "AI 续写调用失败",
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
  prompts: ContinuationPrompts,
  context: ContinuationContext,
  temperature?: number
) {
  const body = {
    ...defaultThinking,
    model,
    temperature: temperature ?? 0.35,
    messages: [
      {
        role: "system",
        content:
          "你是小说章节规划助手，只规划下一章关键节拍，不写正文。不要声称模仿任何现实作者。只输出 JSON。",
      },
      {
        role: "user",
        content: planContinuationPrompt(project, prompts, context),
      },
    ],
  } satisfies ChatCompletionCreateParamsNonStreaming
  return createLoggedChatCompletionText(
    client,
    body,
    "章节规划",
    getContinuationLog(project, "continuePlan"),
    (content) => {
      const plan = chapterPlanSchema.parse(parseAiJson(content, "章节规划"))
      assertPlanSuccess(plan)

      return plan
    }
  )
}

async function draftContinuation(
  client: OpenAI,
  model: string,
  project: ProjectPayload | undefined,
  prompts: ContinuationPrompts,
  context: ContinuationContext,
  plan: ChapterPlan,
  temperature?: number
) {
  const body = {
    ...defaultThinking,
    model,
    temperature: temperature ?? 0.75,
    messages: [
      {
        role: "system",
        content:
          "你是小说续写助手，只延续当前项目文本特征和已沉淀设定。不要声称模仿任何现实作者。只输出 JSON。",
      },
      {
        role: "user",
        content: draftContinuationPrompt(project, prompts, context, plan),
      },
    ],
  } satisfies ChatCompletionCreateParamsNonStreaming
  return createLoggedChatCompletionText(
    client,
    body,
    "续写",
    getContinuationLog(project, "continueDraft"),
    (content) => {
      const draft = continueResponseSchema.parse(
        parseAiJson(content, "续写")
      ).draft
      assertDraftSuccess(draft, "续写", project)

      return draft
    }
  )
}

async function reviewContinuation(
  client: OpenAI,
  model: string,
  project: ProjectPayload | undefined,
  prompts: ContinuationPrompts,
  context: ContinuationContext,
  plan: ChapterPlan,
  draft: Draft,
  temperature?: number
) {
  const body = {
    ...defaultThinking,
    model,
    temperature: temperature ?? 0.2,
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
          prompts,
          context,
          plan,
          draft
        ),
      },
    ],
  } satisfies ChatCompletionCreateParamsNonStreaming
  return createLoggedChatCompletionText(
    client,
    body,
    "续写自检",
    getContinuationLog(project, "continueReview"),
    (content) => {
      const review = draftReviewSchema.parse(parseAiJson(content, "续写自检"))
      assertReviewSuccess(review)

      return review
    }
  )
}

async function reviseContinuation(
  client: OpenAI,
  model: string,
  project: ProjectPayload | undefined,
  prompts: ContinuationPrompts,
  context: ContinuationContext,
  plan: ChapterPlan,
  draft: Draft,
  review: DraftReview,
  temperature?: number
) {
  const body = {
    ...defaultThinking,
    model,
    temperature: temperature ?? 0.55,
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
          prompts,
          context,
          plan,
          draft,
          review
        ),
      },
    ],
  } satisfies ChatCompletionCreateParamsNonStreaming
  return createLoggedChatCompletionText(
    client,
    body,
    "续写修订",
    getContinuationLog(project, "continueRevise"),
    (content) => {
      const revisedDraft = continueResponseSchema.parse(
        parseAiJson(content, "续写修订")
      ).draft
      assertDraftSuccess(revisedDraft, "续写修订", project)

      return revisedDraft
    }
  )
}

async function finalizeStreamDraft(
  project: ProjectPayload | undefined,
  prompts: ContinuationPrompts,
  context: ContinuationContext,
  plan: ChapterPlan,
  draft: Draft,
  providerOverrideId?: string,
  temperatures?: Record<SceneKey, number>,
  emit?: {
    emitAgentStart: (agent: ContinuationAgentKey) => void
    emitAgentDone: (
      agent: ContinuationAgentKey,
      startedAt: number,
      result: unknown,
      request?: unknown
    ) => void
    emitAgentSkipped: (agent: ContinuationAgentKey, result: unknown) => void
    emitAgentError: (agent: ContinuationAgentKey, error: unknown) => void
    emitRevisionDelta: (content: string) => void
  },
  existingReview?: DraftReview
) {
  // Review: skip if already exists
  let review: DraftReview
  if (existingReview) {
    review = existingReview
    emit?.emitAgentSkipped("continueReview", review)
  } else {
    emit?.emitAgentStart("continueReview")
    const reviewStartedAt = Date.now()
    try {
      const reviewRunner = await createContinuationRunner(
        "continueReview",
        providerOverrideId
      )
      const reviewBody = {
        ...defaultThinking,
        model: reviewRunner.model,
        temperature: temperatures?.continueReview ?? 0.2,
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
              prompts,
              context,
              plan,
              draft
            ),
          },
        ],
      }
      review = await reviewContinuation(
        reviewRunner.client,
        reviewRunner.model,
        project,
        prompts,
        context,
        plan,
        draft,
        temperatures?.continueReview
      )
      emit?.emitAgentDone("continueReview", reviewStartedAt, review, reviewBody)
    } catch (error) {
      emit?.emitAgentError("continueReview", error)
      throw error
    }
  }

  let finalDraft = draft
  if (shouldReviseDraft(review)) {
    emit?.emitAgentStart("continueRevise")
    const reviseStartedAt = Date.now()
    try {
      const reviseRunner = await createContinuationRunner(
        "continueRevise",
        providerOverrideId
      )
      const reviseBody = {
        ...defaultThinking,
        model: reviseRunner.model,
        temperature: temperatures?.continueRevise ?? 0.55,
        stream: true,
        messages: [
          {
            role: "system",
            content:
              "你是小说修订助手，只输出修订后的下一章。第一行是章节标题，其后是正文。不要解释修订过程。",
          },
          {
            role: "user",
            content: streamRevisePrompt(
              project,
              prompts,
              context,
              plan,
              draft,
              review
            ),
          },
        ],
      } satisfies ChatCompletionCreateParamsStreaming
      const reviseLogStartedAt = new Date().toISOString()
      let revisedContent = ""

      try {
        const completion = await reviseRunner.client.chat.completions.create(
          reviseBody
        )
        for await (const chunk of completion) {
          const delta = getChatCompletionDelta(chunk)
          if (!delta) {
            continue
          }
          revisedContent += delta
          emit?.emitRevisionDelta(delta)
        }

        finalDraft = parseStreamDraft(draft.title, revisedContent)
        assertDraftSuccess(finalDraft, "续写修订", project)
        await appendAgentLog({
          ...getContinuationLog(project, "continueRevise"),
          status: "success",
          request: reviseBody,
          response: { content: revisedContent, draft: finalDraft },
          startedAt: reviseLogStartedAt,
          endedAt: new Date().toISOString(),
        })
      } catch (error) {
        await appendAgentLog({
          ...getContinuationLog(project, "continueRevise"),
          status: "error",
          request: reviseBody,
          response: { content: revisedContent },
          error,
          startedAt: reviseLogStartedAt,
          endedAt: new Date().toISOString(),
        })
        throw error
      }
      emit?.emitAgentDone(
        "continueRevise",
        reviseStartedAt,
        summarizeDraft(finalDraft),
        reviseBody
      )
    } catch (error) {
      emit?.emitAgentError("continueRevise", error)
      throw error
    }
  }

  return {
    draft: finalDraft,
    note: buildContinueNote(review, finalDraft !== draft),
  }
}

function planContinuationPrompt(
  project: ProjectPayload | undefined,
  prompts: ContinuationPrompts,
  context: ContinuationContext
) {
  return [
    prompts.continuePlan,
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
  prompts: ContinuationPrompts,
  context: ContinuationContext,
  plan: ChapterPlan
) {
  return [
    prompts.continueDraft,
    "请根据章节计划和续写上下文写下一章正文。",
    "要求：正文必须是具体场景推进，有动作、对话、心理和信息变化；不要写成大纲、总结或说明文。",
    "要求：严格承接上一章结尾，遵守角色状态、时间线、伏笔、金手指、世界观和约束。",
    "要求：允许自然扩写计划，但不得违背计划中的 avoid。",
    ...webNovelFormatRules,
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
  prompts: ContinuationPrompts,
  context: ContinuationContext,
  plan: ChapterPlan,
  draft: Draft
) {
  return [
    prompts.continueReview,
    "任务：检查下一章草稿是否满足续写要求。不要重写正文。",
    "重点检查：是否承接上一章；是否违背角色状态；是否引入未铺垫设定；是否偏离章节计划；是否像总结而不是正文；是否明显不足目标字数；是否缺少标准网文分段。",
    "只有出现严重断层、严重跑偏、严重设定冲突、明显不是正文，或正文连成一大段缺少段落换行时，severity 才能为 high。",
    ...webNovelFormatRules,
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
  prompts: ContinuationPrompts,
  context: ContinuationContext,
  plan: ChapterPlan,
  draft: Draft,
  review: DraftReview
) {
  return [
    prompts.continueRevise,
    "请根据自检意见修订下一章。保留原草稿中可用的场景和表达，只修严重问题。",
    "修订必须继续遵守章节计划、最近章节、角色状态、时间线、伏笔、金手指、世界观和约束。",
    ...webNovelFormatRules,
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
  prompts: ContinuationPrompts,
  context: ContinuationContext,
  plan: ChapterPlan
) {
  return [
    prompts.continueDraft,
    `目标字数：${project?.targetWords ?? 3000}`,
    `参考最近章节数：${project?.recentChapterCount ?? 3}`,
    getFocusCharacterPrompt(project),
    "请根据章节计划和续写上下文写下一章正文。",
    "要求：正文必须是具体场景推进，有动作、对话、心理和信息变化；不要写成大纲、总结或说明文。",
    "要求：严格承接上一章结尾，遵守角色状态、时间线、伏笔、金手指、世界观和约束。",
    ...webNovelFormatRules,
    "输出格式：第一行章节标题，空一行后输出正文；正文段落之间继续用空行分隔。不要输出 JSON，不要解释。",
    "章节计划：",
    JSON.stringify(plan, null, 2),
    "续写上下文如下：",
    JSON.stringify(context, null, 2).slice(0, 32000),
  ].join("\n")
}

function streamRevisePrompt(
  project: ProjectPayload | undefined,
  prompts: ContinuationPrompts,
  context: ContinuationContext,
  plan: ChapterPlan,
  draft: Draft,
  review: DraftReview
) {
  return [
    prompts.continueRevise,
    "请根据自检意见修订下一章。保留原草稿中可用的场景和表达，只修严重问题。",
    "修订必须继续遵守章节计划、最近章节、角色状态、时间线、伏笔、金手指、世界观和约束。",
    ...webNovelFormatRules,
    "输出格式：第一行章节标题，空一行后输出修订后的正文；正文段落之间继续用空行分隔。不要输出 JSON，不要解释。",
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

function summarizeDraft(draft: Draft) {
  return {
    title: draft.title,
    wordCount: draft.content.length,
    preview: draft.content.slice(0, 500),
  }
}

function getContinuationLog(
  project: ProjectPayload | undefined,
  agent: ContinuationAgentKey
) {
  const config = continuationAgentConfigs[agent]
  const chapters = project?.recentChapters ?? []

  return {
    group: "continuation" as const,
    agentId: agent,
    agentLabel: config.label,
    projectId: project?.id,
    chapterId: chapters.map((chapter) => chapter.id).join(","),
    chapterTitle:
      project?.currentDraft?.title || chapters.at(-1)?.title || "续写",
  }
}

function assertPlanSuccess(plan: ChapterPlan) {
  if (!plan.goal.trim() || !plan.opening.trim() || plan.keyBeats.length === 0) {
    throw new Error("章节规划结果不完整")
  }
  if (
    (plan.titleHint.trim() && looksLikeErrorResponse(plan.titleHint)) ||
    looksLikeErrorResponse(plan.goal) ||
    looksLikeErrorResponse(plan.opening)
  ) {
    throw new Error("章节规划返回了错误内容")
  }
}

function assertDraftSuccess(
  draft: Draft,
  label: string,
  project: ProjectPayload | undefined
) {
  const title = draft.title.trim()
  const content = draft.content.trim()

  if (!title || !content) {
    throw new Error(`${label}结果为空`)
  }
  if (content.length < getMinimumDraftLength(project)) {
    throw new Error(`${label}正文过短，疑似生成失败`)
  }
  if (looksLikeErrorResponse(`${title}\n${content}`)) {
    throw new Error(`${label}返回了错误内容`)
  }
}

function assertReviewSuccess(review: DraftReview) {
  if (
    looksLikeErrorResponse(review.revisionAdvice) &&
    review.issues.length === 0
  ) {
    throw new Error("续写自检返回了错误内容")
  }
}

function getMinimumDraftLength(project: ProjectPayload | undefined) {
  const targetWords = project?.targetWords ?? 3000

  return Math.min(300, Math.max(80, Math.floor(targetWords * 0.08)))
}

function looksLikeErrorResponse(value: string) {
  const text = value.trim().replace(/\s+/g, " ")

  if (!text) {
    return true
  }

  return (
    /^(\[?error\]?|failed|exception|错误|失败|异常|抱歉|对不起|无法|不能)/i.test(
      text
    ) ||
    (text.length <= 300 &&
      /(错误|失败|异常|error|failed|exception|api key|rate limit|quota|unauthorized|timeout|模型调用|请求失败)/i.test(
        text
      ))
  )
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
    大纲: formatActiveMemoryItems(memory.outline),
    风格: formatActiveMemoryItems(memory.style),
    时间线: formatActiveMemoryItems(memory.timeline),
    伏笔: formatActiveMemoryItems(memory.unresolved),
    金手指: formatActiveMemoryItems(memory.goldenFinger),
    世界观: formatActiveMemoryItems(memory.worldbuilding),
    约束: formatActiveMemoryItems(memory.constraints),
  }
}
