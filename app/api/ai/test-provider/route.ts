import { NextResponse } from "next/server"
import OpenAI from "openai"
import { z } from "zod"

const providerSchema = z.object({
  name: z.string(),
  apiKey: z.string(),
  baseUrl: z.string(),
  model: z.string(),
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

  const provider = {
    ...parsed.data,
    baseUrl: parsed.data.baseUrl.trim(),
    model: parsed.data.model.trim(),
    apiKey: parsed.data.apiKey.trim(),
  }

  if (!provider.model) {
    return NextResponse.json(
      { success: false, message: "请先填写模型名称" },
      { status: 400 }
    )
  }
  if (!provider.apiKey && !isOllamaUrl(provider.baseUrl)) {
    return NextResponse.json(
      { success: false, message: "请先填写 API Key" },
      { status: 400 }
    )
  }

  try {
    const client = new OpenAI({
      apiKey: provider.apiKey || "ollama",
      baseURL: normalizeBaseUrl(provider.baseUrl),
      timeout: 15000,
    })
    const startedAt = Date.now()
    const completion = await client.chat.completions.create({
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
    })
    const content = completion.choices[0]?.message?.content?.trim()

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
      },
      { status: 500 }
    )
  }
}

async function readJson(request: Request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}

function normalizeBaseUrl(baseUrl: string) {
  if (!baseUrl) {
    return "https://api.openai.com/v1"
  }

  return baseUrl.replace(/\/chat\/completions\/?$/, "").replace(/\/$/, "")
}

function isOllamaUrl(baseUrl: string) {
  try {
    const url = new URL(baseUrl)

    return url.hostname === "localhost" || url.hostname === "127.0.0.1"
  } catch {
    return false
  }
}
