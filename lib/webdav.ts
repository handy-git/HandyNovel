import { createClient, type WebDAVClient } from "webdav"
import type { WebDAVConfig } from "./app-settings"

export type SyncResult = {
  success: boolean
  message: string
  uploadedCount: number
  timestamp: number
}

const ROOT_DIR = "/HandyNovel"

export function createWebDAVClient(config: WebDAVConfig): WebDAVClient {
  return createClient(config.url, {
    username: config.username,
    password: config.password,
  })
}

export async function testConnection(config: WebDAVConfig): Promise<boolean> {
  try {
    const client = createWebDAVClient(config)
    await client.getDirectoryContents("/")
    return true
  } catch {
    return false
  }
}

export async function ensureDirectory(
  client: WebDAVClient,
  path: string
): Promise<void> {
  const exists = await client.exists(path)
  if (!exists) {
    await client.createDirectory(path, { recursive: true })
  }
}

export async function removeRemoteDir(
  client: WebDAVClient,
  path: string
): Promise<void> {
  const exists = await client.exists(path)
  if (exists) {
    await client.deleteFile(path)
  }
}

export async function uploadDirectory(
  client: WebDAVClient,
  localDir: string,
  remoteDir: string,
  onProgress?: (file: string) => void
): Promise<number> {
  const fs = await import("fs-extra")
  const path = await import("path")

  let count = 0

  async function uploadRecursive(currentLocal: string, currentRemote: string) {
    await ensureDirectory(client, currentRemote)

    const entries = await fs.readdir(currentLocal, { withFileTypes: true })

    for (const entry of entries) {
      const localPath = path.join(currentLocal, entry.name)
      const remotePath = `${currentRemote}/${entry.name}`

      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === ".git") continue
        await uploadRecursive(localPath, remotePath)
      } else {
        const content = await fs.readFile(localPath)
        await client.putFileContents(remotePath, content, { overwrite: true })
        count++
        onProgress?.(entry.name)
      }
    }
  }

  await uploadRecursive(localDir, remoteDir)
  return count
}

export async function syncWorkspace(
  config: WebDAVConfig,
  workspacePath: string,
  workspaceName: string,
  onProgress?: (file: string) => void
): Promise<SyncResult> {
  const timestamp = Date.now()

  try {
    const client = createWebDAVClient(config)
    const fs = await import("fs-extra")

    await ensureDirectory(client, ROOT_DIR)

    const workspaceRemote = `${ROOT_DIR}/${workspaceName}`
    await removeRemoteDir(client, workspaceRemote)

    let count = await uploadDirectory(
      client,
      workspacePath,
      workspaceRemote,
      onProgress
    )

    const settingsPath = `${process.env.NOVEL_CONFIG_DIR ?? ".handy-novel"}/settings.json`
    if (await fs.pathExists(settingsPath)) {
      const settingsRemote = `${ROOT_DIR}/settings`
      await ensureDirectory(client, settingsRemote)
      const content = await fs.readFile(settingsPath)
      await client.putFileContents(`${settingsRemote}/settings.json`, content, {
        overwrite: true,
      })
      count++
    }

    const modelStatsPath = `${process.env.NOVEL_CONFIG_DIR ?? ".handy-novel"}/modelStats.json`
    if (await fs.pathExists(modelStatsPath)) {
      const settingsRemote = `${ROOT_DIR}/settings`
      await ensureDirectory(client, settingsRemote)
      const content = await fs.readFile(modelStatsPath)
      await client.putFileContents(
        `${settingsRemote}/modelStats.json`,
        content,
        {
          overwrite: true,
        }
      )
      count++
    }

    return {
      success: true,
      message: `同步成功，上传 ${count} 个文件`,
      uploadedCount: count,
      timestamp,
    }
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "同步失败",
      uploadedCount: 0,
      timestamp,
    }
  }
}
