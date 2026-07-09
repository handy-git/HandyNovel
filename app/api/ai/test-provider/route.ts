import { NextResponse } from "next/server"
import { z } from "zod"

import {
  AiResponseFormatError,
  createChatCompletionTextWithRaw,
  createProviderClient,
  isProviderReady,
} from "@/lib/ai/shared"
import type { AiProvider } from "@/lib/app-settings"

const providerSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  apiKey: z.string(),
  baseUrl: z.string(),
  model: z.string(),
  enabled: z.boolean().optional(),
})

export async function POST(request: Request) {
  const json = await readJson(request)
  const parsed = providerSchema.safeParse(json?.provider)

  if (!parsed.success) {
    return NextResponse.json(
      { success: false, message: "模型配置格式不正确" },
      { status: 400 }
    )
  }

  const provider: AiProvider = {
    ...parsed.data,
    id: parsed.data.id || "测试模型",
    baseUrl: parsed.data.baseUrl.trim(),
    model: parsed.data.model.trim(),
    apiKey: parsed.data.apiKey.trim(),
    enabled: parsed.data.enabled ?? true,
  }

  if (!provider.model) {
    return NextResponse.json(
      { success: false, message: "请先填写模型名称" },
      { status: 400 }
    )
  }
  if (!isProviderReady(provider)) {
    return NextResponse.json(
      { success: false, message: "请先填写 API Key" },
      { status: 400 }
    )
  }

  try {
    const startedAt = Date.now()
    const client = createProviderClient(provider)
    const { content } = await createChatCompletionTextWithRaw(
      client,
      {
        model: provider.model,
        messages: [
          {
            role: "system",
            content: "You are a connection test. Reply with OK only.",
          },
          { role: "user", content: "请只回复 OK" },
        ],
        max_tokens: 8,
        temperature: 0,
      },
      "模型测试"
    )

    return NextResponse.json({
      success: true,
      message: `模型可用，耗时 ${Date.now() - startedAt}ms`,
      reply: content,
    })
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "模型测试失败",
        rawResponse: getRawResponse(error),
      },
      { status: 500 }
    )
  }
}

function getRawResponse(error: unknown) {
  if (error instanceof AiResponseFormatError) {
    console.error("[HandyNovel] 模型测试原始响应：", error.rawResponse)
    return error.rawResponse
  }

  if (error && typeof error === "object") {
    const apiError = error as { error?: unknown }
    if (apiError.error) {
      const rawResponse = stringifyRaw(apiError.error)
      console.error("[HandyNovel] 模型测试错误响应：", rawResponse)
      return rawResponse
    }
  }

  return ""
}

function stringifyRaw(value: unknown) {
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

async function readJson(request: Request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}
