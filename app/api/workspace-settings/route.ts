import { z } from "zod"
import { NextResponse } from "next/server"

import {
  getWorkspaceSettings,
  saveWorkspaceSettings,
} from "@/lib/workspace-settings"

const workspaceSettingsSchema = z.object({
  prompts: z.object({
    chapterAnalyze: z.string(),
    continue: z.string(),
  }),
  recentChapterCount: z.number(),
  targetWords: z.number(),
  continueChapterCount: z.number(),
  focusCharacterIds: z.array(z.string()).optional(),
  upload: z.object({
    url: z.string(),
    apiKey: z.string(),
  }),
})

export async function GET() {
  return NextResponse.json(await getWorkspaceSettings())
}

export async function POST(request: Request) {
  const json = await readJson(request)
  const parsed = workspaceSettingsSchema.safeParse(json)

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid settings" }, { status: 400 })
  }

  try {
    return NextResponse.json(await saveWorkspaceSettings(parsed.data))
  } catch {
    return NextResponse.json(
      { error: "Workspace not selected" },
      { status: 400 }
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
