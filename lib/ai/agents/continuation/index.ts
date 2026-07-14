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
  getProviderById,
  isProviderReady,
  parseAiJson,
  parseStreamDraft,
  toNdjson,
  type AiResponse,
  type ProjectPayload,
} from "@/lib/ai/shared"
import {
  draftContinuationPrompt,
  planContinuationPrompt,
  reviewContinuationPrompt,
  reviseContinuationPrompt,
  streamContinuePrompt,
  streamRevisePrompt,
  type ChapterPlan,
  type ContinuationPrompts,
  type DraftReview,
} from "@/lib/ai/agents/continuation/prompts"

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

type ExistingContinuationResults = {
  plan?: ChapterPlan
  draft?: Draft
  review?: DraftReview
}

type ContinuationEmitter = ReturnType<typeof createContinuationEmitter>

export async function streamContinuation(
  project: ProjectPayload | undefined,
  providerOverrideId?: string,
  existingResults?: ExistingContinuationResults
) {
  const settings = await getWorkspaceSettings()
  const stream = new ReadableStream({
    async start(controller) {
      const emitter = createContinuationEmitter(controller)
      try {
        await runStreamContinuation(
          project,
          providerOverrideId,
          existingResults,
          settings,
          emitter
        )
      } catch (error) {
        emitter.emitError(error)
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

async function runStreamContinuation(
  project: ProjectPayload | undefined,
  providerOverrideId: string | undefined,
  existingResults: ExistingContinuationResults | undefined,
  settings: Awaited<ReturnType<typeof getWorkspaceSettings>>,
  emitter: ContinuationEmitter
) {
  const prompts = getContinuationPrompts(project, settings.prompts)
  const context = buildContinuationContext(project)
  const plan = await resolveStreamPlan(
    project,
    prompts,
    context,
    providerOverrideId,
    settings.temperatures?.continuePlan,
    existingResults?.plan,
    emitter
  )
  const draft = await resolveStreamDraft(
    project,
    prompts,
    context,
    plan,
    providerOverrideId,
    settings.temperatures?.continueDraft,
    existingResults?.draft,
    emitter
  )
  const finalDraft = await finalizeStreamDraft(
    project,
    prompts,
    context,
    plan,
    draft,
    providerOverrideId,
    settings.temperatures,
    emitter,
    existingResults?.review
  )
  emitter.emitDone(finalDraft.draft, finalDraft.note, plan)
}

async function resolveStreamPlan(
  project: ProjectPayload | undefined,
  prompts: ContinuationPrompts,
  context: ContinuationContext,
  providerOverrideId: string | undefined,
  temperature: number | undefined,
  existingPlan: ChapterPlan | undefined,
  emitter: ContinuationEmitter
) {
  if (existingPlan) {
    emitter.emitAgentSkipped("continuePlan", existingPlan)
    return existingPlan
  }

  emitter.emitAgentStart("continuePlan")
  const startedAt = Date.now()
  try {
    const runner = await createContinuationRunner(
      "continuePlan",
      providerOverrideId
    )
    const request = {
      ...defaultThinking,
      model: runner.model,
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
    }
    const plan = await planContinuation(
      runner.client,
      runner.model,
      project,
      prompts,
      context,
      temperature
    )
    emitter.emitAgentDone("continuePlan", startedAt, plan, request)
    return plan
  } catch (error) {
    emitter.emitAgentError("continuePlan", error)
    throw error
  }
}

async function resolveStreamDraft(
  project: ProjectPayload | undefined,
  prompts: ContinuationPrompts,
  context: ContinuationContext,
  plan: ChapterPlan,
  providerOverrideId: string | undefined,
  temperature: number | undefined,
  existingDraft: Draft | undefined,
  emitter: ContinuationEmitter
) {
  if (existingDraft) {
    emitter.emitAgentSkipped("continueDraft", summarizeDraft(existingDraft))
    return existingDraft
  }

  emitter.emitAgentStart("continueDraft")
  const startedAt = Date.now()
  const logStartedAt = new Date().toISOString()
  let request: ChatCompletionCreateParamsStreaming | undefined
  let content = ""

  try {
    const runner = await createContinuationRunner(
      "continueDraft",
      providerOverrideId
    )
    request = {
      ...defaultThinking,
      model: runner.model,
      temperature: temperature ?? 0.75,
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
    }
    const completion = await runner.client.chat.completions.create(request)
    for await (const chunk of completion) {
      const delta = getChatCompletionDelta(chunk)
      if (delta) {
        content += delta
        emitter.emitDelta(delta)
      }
    }

    const draft = parseStreamDraft(
      project?.currentDraft?.title || "续写",
      content
    )
    assertDraftSuccess(draft, "正文续写", project)
    await appendAgentLog({
      ...getContinuationLog(project, "continueDraft"),
      status: "success",
      request,
      response: { content, draft },
      startedAt: logStartedAt,
      endedAt: new Date().toISOString(),
    })
    emitter.emitAgentDone(
      "continueDraft",
      startedAt,
      summarizeDraft(draft),
      request
    )
    return draft
  } catch (error) {
    if (request) {
      await appendAgentLog({
        ...getContinuationLog(project, "continueDraft"),
        status: "error",
        request,
        response: { content },
        error,
        startedAt: logStartedAt,
        endedAt: new Date().toISOString(),
      })
    }
    emitter.emitAgentError("continueDraft", error)
    throw error
  }
}

function createContinuationEmitter(
  controller: ReadableStreamDefaultController<Uint8Array>
) {
  const encoder = new TextEncoder()
  const emit = (event: Record<string, unknown>) => {
    controller.enqueue(encoder.encode(toNdjson([event])))
  }
  const getConfig = (agent: ContinuationAgentKey) =>
    continuationAgentConfigs[agent]

  return {
    emitAgentStart(agent: ContinuationAgentKey) {
      const config = getConfig(agent)
      emit({
        type: "agentStart",
        agent,
        label: config.label,
        description: config.description,
      })
    },
    emitAgentDone(
      agent: ContinuationAgentKey,
      startedAt: number,
      result: unknown,
      request?: unknown
    ) {
      emit({
        type: "agentDone",
        agent,
        label: getConfig(agent).label,
        elapsedMs: Date.now() - startedAt,
        result,
        request,
      })
    },
    emitAgentSkipped(agent: ContinuationAgentKey, result: unknown) {
      emit({
        type: "agentSkipped",
        agent,
        label: getConfig(agent).label,
        result,
      })
    },
    emitAgentError(agent: ContinuationAgentKey, error: unknown) {
      const config = getConfig(agent)
      emit({
        type: "agentError",
        agent,
        label: config.label,
        error:
          error instanceof Error ? error.message : `${config.label} 执行失败`,
      })
    },
    emitRevisionDelta(content: string) {
      emit({ type: "revisionDelta", content })
    },
    emitDelta(content: string) {
      emit({ type: "delta", content })
    },
    emitDone(draft: Draft, note: string, plan: ChapterPlan) {
      emit({ type: "done", draft, note, plan })
    },
    emitError(error: unknown) {
      emit({
        type: "error",
        error: error instanceof Error ? error.message : "AI 续写调用失败",
      })
    },
  }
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
        const completion =
          await reviseRunner.client.chat.completions.create(reviseBody)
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
