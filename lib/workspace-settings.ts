import path from "node:path"

import fs from "fs-extra"

import { getWorkspaceState } from "@/lib/desktop-settings"
import {
  getAppSettings,
  getWorkspaceSettingsOverrides,
  normalizeWorkspaceSettings,
  type WorkspaceSettings,
} from "@/lib/app-settings"

const appDirName = "HandyNovel"
const settingsFileName = "设置.json"

export async function getWorkspaceSettings(): Promise<WorkspaceSettings> {
  const appSettings = await getAppSettings()
  const settingsPath = await getWorkspaceSettingsPath()

  if (!settingsPath || !(await fs.pathExists(settingsPath))) {
    return normalizeWorkspaceSettings({}, appSettings)
  }

  try {
    const settings = (await fs.readJson(
      settingsPath
    )) as Partial<WorkspaceSettings>
    return normalizeWorkspaceSettings(settings, appSettings)
  } catch {
    return normalizeWorkspaceSettings({}, appSettings)
  }
}

export async function saveWorkspaceSettings(
  settings: Partial<WorkspaceSettings>
) {
  const appSettings = await getAppSettings()
  const settingsPath = await getWorkspaceSettingsPath()

  if (!settingsPath) {
    throw new Error("Workspace not selected")
  }

  const normalized = normalizeWorkspaceSettings(settings, appSettings)
  const overrides = getWorkspaceSettingsOverrides(normalized, appSettings)

  if (Object.keys(overrides).length === 0) {
    await fs.remove(settingsPath)
    return normalized
  }

  await fs.ensureDir(path.dirname(settingsPath))
  await fs.writeJson(settingsPath, overrides, { spaces: 2 })

  return normalized
}

async function getWorkspaceSettingsPath() {
  const state = await getWorkspaceState()
  if (state.source === "default") {
    return ""
  }

  return path.join(state.workspacePath, appDirName, settingsFileName)
}
