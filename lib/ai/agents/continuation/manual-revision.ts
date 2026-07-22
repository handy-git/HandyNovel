import type { ChatCompletionCreateParamsStreaming } from "openai/resources/chat/completions"
import type OpenAI from "openai"

import { getProviderForScene } from "@/lib/app-settings"
import { streamManualRevisePrompt } from "@/lib/ai/agents/continuation/prompts"
import {
  createClient,
  defaultThinking,
  fallbackMemory,
  formatActiveMemoryItems,
  getChatCompletionDelta,
  getFocusedCharacters,
  getProviderById,
  isProviderReady,
  parseStreamDraft,
  toNdjson,
  type ProjectPayload,
} from "@/lib/ai/shared"
import type { Draft } from "@/lib/novel"
import { appendAgentLog } from "@/lib/workspace"
import { getWorkspaceSettings } from "@/lib/workspace-settings"

export async function streamManualRevision(
  project: ProjectPayload | undefined,
  draft: Draft,
  instruction: string,
  plan?: unknown,
  review?: unknown,
  providerOverrideId?: string
) {
  const settings = await getWorkspaceSettings()
  const requestController = new AbortController()
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder()
      const emit = (event: Record<string, unknown>) => {
        if (requestController.signal.aborted) return
        controller.enqueue(encoder.encode(toNdjson([event])))
      }

      try {
        const provider = providerOverrideId
          ? await getProviderById(providerOverrideId)
          : await getProviderForScene("continueRevise")
        if (!isProviderReady(provider)) {
          throw new Error("未配置续写修订 Agent 模型，请先检查场景绑定")
        }

        const context = buildManualRevisionContext(project)
        const client = await createClient("continueRevise", provider)
        const body = {
          ...defaultThinking,
          model: provider.model,
          temperature: settings.temperatures?.continueRevise ?? 0.55,
          stream: true,
          messages: [
            {
              role: "system",
              content:
                "你是小说人工修订助手，只按用户意见修改当前候选稿。第一行是章节标题，其后是完整正文。不要解释修订过程。",
            },
            {
              role: "user",
              content: streamManualRevisePrompt(
                project,
                {
                  continuePlan:
                    project?.continuePrompts?.continuePlan ||
                    settings.prompts.continuePlan,
                  continueDraft:
                    project?.continuePrompts?.continueDraft ||
                    settings.prompts.continueDraft,
                  continueReview:
                    project?.continuePrompts?.continueReview ||
                    settings.prompts.continueReview,
                  continueRevise:
                    project?.continuePrompts?.continueRevise ||
                    settings.prompts.continueRevise,
                },
                context,
                draft,
                instruction,
                plan,
                review
              ),
            },
          ],
        } satisfies ChatCompletionCreateParamsStreaming
        const revised = await runManualRevision(
          project,
          draft,
          body,
          client,
          emit,
          requestController.signal
        )
        emit({ type: "done", draft: revised, providerId: provider.id })
      } catch (error) {
        if (!requestController.signal.aborted) {
          emit({
            type: "error",
            error: error instanceof Error ? error.message : "人工修订失败",
          })
        }
      } finally {
        if (!requestController.signal.aborted) controller.close()
      }
    },
    cancel() {
      requestController.abort()
    },
  })

  return new Response(stream, {
    headers: {
      "Cache-Control": "no-cache",
      "Content-Type": "application/x-ndjson; charset=utf-8",
    },
  })
}

async function runManualRevision(
  project: ProjectPayload | undefined,
  draft: Draft,
  body: ChatCompletionCreateParamsStreaming,
  client: OpenAI,
  emit: (event: Record<string, unknown>) => void,
  signal: AbortSignal
) {
  const startedAt = new Date().toISOString()
  let content = ""

  try {
    const completion = await client.chat.completions.create(body, { signal })
    for await (const chunk of completion) {
      const delta = getChatCompletionDelta(chunk)
      if (delta) {
        content += delta
        emit({ type: "delta", content: delta })
      }
    }

    const revised = parseStreamDraft(draft.title, content)
    assertManualRevision(revised, project)
    await appendAgentLog({
      group: "continuation",
      agentId: "manualRevise",
      agentLabel: "人工修订 Agent",
      projectId: project?.id,
      chapterId: project?.recentChapters
        ?.map((chapter) => chapter.id)
        .join(","),
      chapterTitle: draft.title,
      status: "success",
      request: body,
      response: { content, draft: revised },
      startedAt,
      endedAt: new Date().toISOString(),
    })
    return revised
  } catch (error) {
    await appendAgentLog({
      group: "continuation",
      agentId: "manualRevise",
      agentLabel: "人工修订 Agent",
      projectId: project?.id,
      chapterId: project?.recentChapters
        ?.map((chapter) => chapter.id)
        .join(","),
      chapterTitle: draft.title,
      status: "error",
      request: body,
      response: { content },
      error,
      startedAt,
      endedAt: new Date().toISOString(),
    })
    throw error
  }
}

function buildManualRevisionContext(project: ProjectPayload | undefined) {
  const memory = project?.memory ?? fallbackMemory
  const characters = memory.characters.filter(
    (character) => !character.disabled
  )
  return {
    项目名: project?.name ?? "当前小说",
    最近章节: project?.recentChapters ?? [],
    摘要: memory.summary,
    角色: characters,
    出场倾向角色: getFocusedCharacters(project, characters),
    大纲: formatActiveMemoryItems(memory.outline),
    风格: formatActiveMemoryItems(memory.style),
    时间线: formatActiveMemoryItems(memory.timeline),
    伏笔: formatActiveMemoryItems(memory.unresolved),
    金手指: formatActiveMemoryItems(memory.goldenFinger),
    世界观: formatActiveMemoryItems(memory.worldbuilding),
    约束: formatActiveMemoryItems(memory.constraints),
  }
}

function assertManualRevision(
  draft: Draft,
  project: ProjectPayload | undefined
) {
  const content = draft.content.trim()
  const minimum = Math.min(
    300,
    Math.max(80, Math.floor((project?.targetWords ?? 3000) * 0.08))
  )
  if (!draft.title.trim() || content.length < minimum) {
    throw new Error("人工修订结果为空或正文过短")
  }
}
