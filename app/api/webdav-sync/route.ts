import { NextResponse } from "next/server"
import { z } from "zod"
import { getAppSettings, saveAppSettings } from "@/lib/app-settings"
import { testConnection, syncWorkspace } from "@/lib/webdav"
import { getWorkspaceState } from "@/lib/desktop-settings"
import fs from "fs-extra"
import path from "path"

const webdavSchema = z.object({
  enabled: z.boolean().optional().default(true),
  url: z.string(),
  username: z.string(),
  password: z.string(),
})

function toNdjson(items: unknown[]) {
  return `${items.map((item) => JSON.stringify(item)).join("\n")}\n`
}

export async function POST(request: Request) {
  const settings = await getAppSettings()
  const json = await readJson(request)
  const parsed = webdavSchema.safeParse(json?.webdav)
  const webdav = parsed.success ? normalizeWebDAV(parsed.data) : settings.webdav

  if (!hasWebDAVConfig(webdav)) {
    return NextResponse.json(
      { success: false, message: "请先配置 WebDAV" },
      { status: 400 }
    )
  }

  const workspaceState = await getWorkspaceState()
  if (!workspaceState.workspacePath) {
    return NextResponse.json(
      { success: false, message: "未选择工作目录" },
      { status: 400 }
    )
  }

  const projectJsonPath = path.join(workspaceState.workspacePath, "HandyNovel", "项目.json")
  let workspaceName = path.basename(workspaceState.workspacePath)

  if (await fs.pathExists(projectJsonPath)) {
    try {
      const projectJson = await fs.readJson(projectJsonPath)
      if (projectJson.name) {
        workspaceName = projectJson.name
      }
    } catch {
      // ignore
    }
  }

  await saveAppSettings({
    ...settings,
    webdav,
    webdavSync: {
      ...settings.webdavSync,
      lastSyncStatus: "syncing",
      lastSyncMessage: "正在同步...",
    },
  })

  const encoder = new TextEncoder()
  let fileCount = 0

  const stream = new ReadableStream({
    async start(controller) {
      try {
        const result = await syncWorkspace(
          webdav,
          workspaceState.workspacePath,
          workspaceName,
          (fileName) => {
            fileCount++
            controller.enqueue(
              encoder.encode(
                toNdjson([{ type: "progress", fileName, fileCount }])
              )
            )
          }
        )

        await saveAppSettings({
          ...settings,
          webdav,
          webdavSync: {
            lastSyncTime: result.timestamp,
            lastSyncStatus: result.success ? "success" : "error",
            lastSyncMessage: result.message,
          },
        })

        controller.enqueue(
          encoder.encode(
            toNdjson([{ type: "done", ...result }])
          )
        )
      } catch (error) {
        const message = error instanceof Error ? error.message : "同步失败"

        await saveAppSettings({
          ...settings,
          webdav,
          webdavSync: {
            ...settings.webdavSync,
            lastSyncStatus: "error",
            lastSyncMessage: message,
          },
        })

        controller.enqueue(
          encoder.encode(
            toNdjson([{ type: "error", success: false, message }])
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

export async function GET() {
  const settings = await getAppSettings()

  if (!hasWebDAVConfig(settings.webdav)) {
    return NextResponse.json({ connected: false, message: "未配置 WebDAV" })
  }

  const connected = await testConnection(settings.webdav)

  return NextResponse.json({
    connected,
    syncState: settings.webdavSync,
  })
}

async function readJson(request: Request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}

function normalizeWebDAV(webdav: z.infer<typeof webdavSchema>) {
  return {
    ...webdav,
    url: webdav.url.trim(),
    username: webdav.username.trim(),
  }
}

function hasWebDAVConfig(webdav: z.infer<typeof webdavSchema>) {
  return Boolean(webdav.url.trim() && webdav.username.trim() && webdav.password)
}
