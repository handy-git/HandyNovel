import type { ChatCompletionCreateParamsStreaming } from "openai/resources/chat/completions"

import {
  createClient,
  defaultThinking,
  getChatCompletionDelta,
  getProviderById,
  isProviderReady,
  toNdjson,
} from "@/lib/ai/shared"
import { getProviderForScene } from "@/lib/app-settings"
import { getWorkspaceSettings } from "@/lib/workspace-settings"

export type FormatCleanupChapter = {
  id: string
  title: string
  content: string
}

export async function streamFormatCleanup(
  chapter: FormatCleanupChapter,
  providerOverrideId?: string
) {
  const settings = await getWorkspaceSettings()
  const provider = providerOverrideId
    ? await getProviderById(providerOverrideId)
    : await getProviderForScene("formatCleanup")

  if (!isProviderReady(provider)) {
    throw new Error("未配置格式整理模型，请先检查场景绑定")
  }

  const client = await createClient("formatCleanup", provider)
  const encoder = new TextEncoder()
  const prompt = settings.prompts.formatCleanup

  const stream = new ReadableStream({
    async start(controller) {
      const emitAgentStart = () => {
        controller.enqueue(
          encoder.encode(
            toNdjson([
              {
                type: "agentStart",
                agent: "formatCleanup",
                label: "格式整理",
                description: "整理章节格式",
              },
            ])
          )
        )
      }

      const emitAgentDone = (startedAt: number) => {
        controller.enqueue(
          encoder.encode(
            toNdjson([
              {
                type: "agentDone",
                agent: "formatCleanup",
                label: "格式整理",
                elapsedMs: Date.now() - startedAt,
              },
            ])
          )
        )
      }

      const emitAgentError = (error: unknown) => {
        controller.enqueue(
          encoder.encode(
            toNdjson([
              {
                type: "agentError",
                agent: "formatCleanup",
                label: "格式整理",
                error:
                  error instanceof Error
                    ? error.message
                    : "格式整理执行失败",
              },
            ])
          )
        )
      }

      try {
        emitAgentStart()
        const startedAt = Date.now()

        const body = {
          ...defaultThinking,
          model: provider.model,
          temperature: settings.temperatures?.formatCleanup ?? 0.3,
          stream: true,
          messages: [
            {
              role: "system",
              content: prompt,
            },
            {
              role: "user",
              content: formatCleanupPrompt(chapter),
            },
          ],
        } satisfies ChatCompletionCreateParamsStreaming

        const completion = await client.chat.completions.create(body)
        let content = ""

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

        emitAgentDone(startedAt)

        controller.enqueue(
          encoder.encode(
            toNdjson([
              {
                type: "done",
                content,
              },
            ])
          )
        )
      } catch (error) {
        emitAgentError(error)
        controller.enqueue(
          encoder.encode(
            toNdjson([
              {
                type: "error",
                error:
                  error instanceof Error
                    ? error.message
                    : "格式整理调用失败",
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

function formatCleanupPrompt(chapter: FormatCleanupChapter) {
  return [
    `章节标题：${chapter.title}`,
    "",
    "以下是需要整理格式的章节内容：",
    "",
    chapter.content,
    "",
    "请按照系统提示中的规则整理格式，只输出整理后的完整正文（包含章节标题），不要解释。",
  ].join("\n")
}
