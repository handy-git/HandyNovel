import { z } from "zod"
import { NextResponse } from "next/server"

import {
  getModelStats,
  pruneModelStats,
  recordModelStats,
} from "@/lib/model-stats"

const recordSchema = z.object({
  providerIds: z.array(z.string()),
  providers: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        model: z.string(),
      })
    )
    .optional(),
  status: z.enum(["done", "error"]),
  elapsedMs: z.number(),
  inputTokens: z.number().optional(),
  outputTokens: z.number().optional(),
  message: z.string(),
})

const pruneSchema = z.object({
  providerIds: z.array(z.string()),
})

export async function GET() {
  return NextResponse.json(await getModelStats())
}

export async function POST(request: Request) {
  const json = await readJson(request)
  const parsed = recordSchema.safeParse(json)

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid model stats" }, { status: 400 })
  }

  return NextResponse.json(await recordModelStats(parsed.data))
}

export async function PUT(request: Request) {
  const json = await readJson(request)
  const parsed = pruneSchema.safeParse(json)

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid model stats" }, { status: 400 })
  }

  return NextResponse.json(await pruneModelStats(parsed.data.providerIds))
}

async function readJson(request: Request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}
