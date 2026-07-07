import { z } from "zod"
import { NextResponse } from "next/server"

import { getAppSettings, saveAppSettings } from "@/lib/app-settings"

const providerSchema = z.object({
  id: z.string(),
  name: z.string(),
  apiKey: z.string(),
  baseUrl: z.string(),
  model: z.string(),
})

const settingsSchema = z.object({
  providers: z.array(providerSchema),
  sceneProviderIds: z.object({
    chapterAnalyze: z.string(),
    continue: z.string(),
  }),
  prompts: z.object({
    chapterAnalyze: z.string(),
    continue: z.string(),
  }),
  recentChapterCount: z.number(),
  targetWords: z.number(),
  continueChapterCount: z.number(),
})

export async function GET() {
  return NextResponse.json(await getAppSettings())
}

export async function POST(request: Request) {
  const json = await readJson(request)
  const parsed = settingsSchema.safeParse(json)

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid settings" }, { status: 400 })
  }

  return NextResponse.json(await saveAppSettings(parsed.data))
}

async function readJson(request: Request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}
