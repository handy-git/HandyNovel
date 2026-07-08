import { NextResponse } from "next/server"
import { getAppSettings, saveAppSettings } from "@/lib/app-settings"
import { testConnection, syncWorkspace } from "@/lib/webdav"
import { getWorkspaceState } from "@/lib/desktop-settings"
import fs from "fs-extra"
import path from "path"

export async function POST() {
  const settings = await getAppSettings()

  if (!settings.webdav.url || !settings.webdav.username || !settings.webdav.password) {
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
    webdavSync: {
      ...settings.webdavSync,
      lastSyncStatus: "syncing",
      lastSyncMessage: "正在同步...",
    },
  })

  try {
    const result = await syncWorkspace(
      settings.webdav,
      workspaceState.workspacePath,
      workspaceName
    )

    await saveAppSettings({
      ...settings,
      webdavSync: {
        lastSyncTime: result.timestamp,
        lastSyncStatus: result.success ? "success" : "error",
        lastSyncMessage: result.message,
      },
    })

    return NextResponse.json(result)
  } catch (error) {
    const message = error instanceof Error ? error.message : "同步失败"

    await saveAppSettings({
      ...settings,
      webdavSync: {
        ...settings.webdavSync,
        lastSyncStatus: "error",
        lastSyncMessage: message,
      },
    })

    return NextResponse.json(
      { success: false, message },
      { status: 500 }
    )
  }
}

export async function GET() {
  const settings = await getAppSettings()

  if (!settings.webdav.url) {
    return NextResponse.json({ connected: false, message: "未配置 WebDAV" })
  }

  const connected = await testConnection(settings.webdav)

  return NextResponse.json({
    connected,
    syncState: settings.webdavSync,
  })
}
