import { z } from "zod"
import { NextResponse } from "next/server"

import { getAppSettings, saveAppSettings, sceneKeys } from "@/lib/app-settings"

const providerSchema = z.object({
  id: z.string(),
  name: z.string(),
  apiKey: z.string(),
  baseUrl: z.string(),
  model: z.string(),
  enabled: z.boolean().optional().default(true),
})

const webdavSchema = z.object({
  enabled: z.boolean().optional().default(true),
  url: z.string(),
  username: z.string(),
  password: z.string(),
})

const webdavSyncSchema = z.object({
  lastSyncTime: z.number(),
  lastSyncStatus: z.enum(["idle", "syncing", "success", "error"]),
  lastSyncMessage: z.string(),
})

const settingsSchema = z.object({
  providers: z.array(providerSchema),
  sceneProviderIds: sceneRecordSchema(),
  prompts: sceneRecordSchema(),
  recentChapterCount: z.number(),
  targetWords: z.number(),
  continueChapterCount: z.number(),
  autoAnalyzeRecentChapters: z.boolean().optional(),
  analyzeChapterBatchCount: z.number().optional(),
  memoryCompactChapterInterval: z.number().optional(),
  analyzeRetryDelaySeconds: z.number().optional(),
  webdav: webdavSchema.optional(),
  webdavSync: webdavSyncSchema.optional(),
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

function sceneRecordSchema() {
  return z.object(
    Object.fromEntries(sceneKeys.map((scene) => [scene, z.string()]))
  )
}
