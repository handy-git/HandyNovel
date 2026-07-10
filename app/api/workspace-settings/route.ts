import { z } from "zod"
import { NextResponse } from "next/server"

import { sceneKeys } from "@/lib/app-settings"
import {
  getWorkspaceSettings,
  saveWorkspaceSettings,
} from "@/lib/workspace-settings"

const workspaceSettingsSchema = z.object({
  prompts: sceneRecordSchema(),
  temperatures: sceneTemperatureRecordSchema().optional(),
  recentChapterCount: z.number(),
  targetWords: z.number(),
  continueChapterCount: z.number(),
  analyzeChapterBatchCount: z.number().optional(),
  memoryCompactChapterInterval: z.number().optional(),
  analyzeRetryDelaySeconds: z.number().optional(),
  focusCharacterIds: z.array(z.string()).optional(),
  upload: z.object({
    url: z.string(),
    apiKey: z.string(),
  }),
  ui: z
    .object({
      panelVisibility: z.object({
        chapters: z.boolean(),
        editor: z.boolean(),
        memory: z.boolean(),
      }),
      mainNavExpanded: z.boolean(),
      chapterOrder: z.enum(["asc", "desc"]).default("asc"),
      showChapterTitle: z.boolean().default(true),
      activeChapterId: z.string().default(""),
    })
    .optional(),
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

function sceneRecordSchema() {
  return z.object(
    Object.fromEntries(sceneKeys.map((scene) => [scene, z.string()]))
  )
}

function sceneTemperatureRecordSchema() {
  return z.object(
    Object.fromEntries(sceneKeys.map((scene) => [scene, z.number().min(0).max(2)]))
  )
}
