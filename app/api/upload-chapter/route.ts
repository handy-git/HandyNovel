import { NextResponse } from "next/server"
import { z } from "zod"

const uploadSchema = z.object({
  url: z.string().min(1),
  apiKey: z.string().min(1),
  title: z.string().min(1),
  content: z.string(),
})

const uploadResponseSchema = z.object({
  code: z.union([z.string(), z.number()]),
  msg: z.string().optional(),
})

export async function POST(request: Request) {
  const json = await readJson(request)
  const parsed = uploadSchema.safeParse(json)

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid upload payload" },
      { status: 400 }
    )
  }

  let uploadUrl: URL
  try {
    uploadUrl = new URL(parsed.data.url)
  } catch {
    return NextResponse.json({ error: "Invalid upload url" }, { status: 400 })
  }

  if (!["http:", "https:"].includes(uploadUrl.protocol)) {
    return NextResponse.json(
      { error: "Unsupported upload url" },
      { status: 400 }
    )
  }

  try {
    const response = await fetch(uploadUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Api-Key": parsed.data.apiKey,
      },
      body: JSON.stringify({
        title: parsed.data.title,
        content: parsed.data.content,
      }),
    })

    const text = await response.text()
    const result = parseUploadResponse(text)

    if (!response.ok || result?.code !== "200") {
      return NextResponse.json(
        {
          error: result?.msg || "Upload failed",
          code: result?.code,
          status: response.status,
          detail: text.slice(0, 300),
        },
        { status: 502 }
      )
    }

    return NextResponse.json({ ok: true, code: result.code, msg: result.msg })
  } catch {
    return NextResponse.json(
      { error: "Upload request failed" },
      { status: 502 }
    )
  }
}

function parseUploadResponse(text: string) {
  try {
    const parsed = uploadResponseSchema.safeParse(JSON.parse(text))
    if (!parsed.success) {
      return null
    }

    return {
      code: String(parsed.data.code),
      msg: parsed.data.msg ?? "",
    }
  } catch {
    return null
  }
}

async function readJson(request: Request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}
