import path from "node:path"

import fs from "fs-extra"

import type { SceneKey } from "@/lib/constants/prompts"
import {
  defaultPrompts,
  defaultTemperatures,
  sceneKeys,
} from "@/lib/constants/prompts"

export type { SceneKey }
export { sceneKeys, defaultPrompts, defaultTemperatures }

export type AiProvider = {
  id: string
  name: string
  apiKey: string
  baseUrl: string
  model: string
  enabled: boolean
}

export type WebDAVConfig = {
  enabled: boolean
  url: string
  username: string
  password: string
}

export type WebDAVSyncState = {
  lastSyncTime: number
  lastSyncStatus: "idle" | "syncing" | "success" | "error"
  lastSyncMessage: string
}

export type AppSettings = {
  providers: AiProvider[]
  sceneProviderIds: Record<SceneKey, string>
  prompts: Record<SceneKey, string>
  recentChapterCount: number
  targetWords: number
  continueChapterCount: number
  autoAnalyzeRecentChapters: boolean
  analyzeChapterBatchCount: number
  memoryCompactChapterInterval: number
  analyzeRetryDelaySeconds: number
  webdav: WebDAVConfig
  webdavSync: WebDAVSyncState
}

/** 工作区设置 */
export type WorkspaceSettings = {
  prompts: Record<SceneKey, string>
  temperatures: Record<SceneKey, number>
  recentChapterCount: number
  targetWords: number
  continueChapterCount: number
  analyzeChapterBatchCount: number
  memoryCompactChapterInterval: number
  analyzeRetryDelaySeconds: number
  focusCharacterIds: string[]
  upload: UploadSettings
  ui: WorkspaceUiSettings
}

export type WorkspaceUiSettings = {
  panelVisibility: {
    chapters: boolean
    editor: boolean
    memory: boolean
  }
  mainNavExpanded: boolean
  chapterOrder: "asc" | "desc"
  showChapterTitle: boolean
  activeChapterId: string
}

type UploadSettings = {
  url: string
  apiKey: string
}

const settingsFileName = "settings.json"

export async function getAppSettings(): Promise<AppSettings> {
  const settingsPath = await getSettingsPath()
  if (!(await fs.pathExists(settingsPath))) {
    return defaultSettings()
  }

  try {
    const settings = (await fs.readJson(settingsPath)) as Partial<AppSettings>
    return normalizeSettings(settings)
  } catch {
    return defaultSettings()
  }
}

export async function saveAppSettings(settings: Partial<AppSettings>) {
  const normalized = normalizeSettings(settings)
  const settingsPath = await getSettingsPath()
  const overrides = getAppSettingsOverrides(normalized)

  if (Object.keys(overrides).length === 0) {
    await fs.remove(settingsPath)
    return normalized
  }

  await fs.ensureDir(await getConfigDir())
  await fs.writeJson(settingsPath, overrides, { spaces: 2 })

  return normalized
}

export async function getProviderForScene(scene: SceneKey) {
  const settings = await getAppSettings()
  const providerId = settings.sceneProviderIds[scene]

  return settings.providers.find((provider) => provider.id === providerId)
}

function normalizeSettings(settings: Partial<AppSettings>): AppSettings {
  const fallback = defaultSettings()
  const providers =
    settings.providers && settings.providers.length > 0
      ? settings.providers.map((provider) => ({
          id: provider.id || `模型${Date.now()}`,
          name: provider.name || "默认模型",
          apiKey: provider.apiKey || "",
          baseUrl: provider.baseUrl || "https://api.openai.com/v1",
          model: provider.model || "gpt-4o-mini",
          enabled: provider.enabled ?? true,
        }))
      : fallback.providers
  const firstId = providers[0]?.id ?? fallback.providers[0].id

  return {
    providers,
    sceneProviderIds: normalizeSceneProviderIds(
      settings.sceneProviderIds,
      firstId
    ),
    prompts: normalizePrompts(settings.prompts, defaultPrompts),
    recentChapterCount:
      settings.recentChapterCount && settings.recentChapterCount > 0
        ? settings.recentChapterCount
        : fallback.recentChapterCount,
    targetWords:
      settings.targetWords && settings.targetWords > 0
        ? settings.targetWords
        : fallback.targetWords,
    continueChapterCount:
      settings.continueChapterCount && settings.continueChapterCount > 0
        ? settings.continueChapterCount
        : fallback.continueChapterCount,
    autoAnalyzeRecentChapters:
      settings.autoAnalyzeRecentChapters ?? fallback.autoAnalyzeRecentChapters,
    analyzeChapterBatchCount:
      settings.analyzeChapterBatchCount && settings.analyzeChapterBatchCount > 0
        ? settings.analyzeChapterBatchCount
        : fallback.analyzeChapterBatchCount,
    memoryCompactChapterInterval:
      settings.memoryCompactChapterInterval &&
      settings.memoryCompactChapterInterval > 0
        ? settings.memoryCompactChapterInterval
        : fallback.memoryCompactChapterInterval,
    analyzeRetryDelaySeconds:
      settings.analyzeRetryDelaySeconds && settings.analyzeRetryDelaySeconds > 0
        ? settings.analyzeRetryDelaySeconds
        : fallback.analyzeRetryDelaySeconds,
    webdav: {
      enabled: settings.webdav?.enabled ?? fallback.webdav.enabled,
      url: settings.webdav?.url ?? fallback.webdav.url,
      username: settings.webdav?.username ?? fallback.webdav.username,
      password: settings.webdav?.password ?? fallback.webdav.password,
    },
    webdavSync: {
      lastSyncTime:
        settings.webdavSync?.lastSyncTime ?? fallback.webdavSync.lastSyncTime,
      lastSyncStatus:
        settings.webdavSync?.lastSyncStatus ??
        fallback.webdavSync.lastSyncStatus,
      lastSyncMessage:
        settings.webdavSync?.lastSyncMessage ??
        fallback.webdavSync.lastSyncMessage,
    },
  }
}

function defaultSettings(): AppSettings {
  return {
    providers: [
      {
        id: "默认模型",
        name: "默认 OpenAI",
        apiKey: process.env.OPENAI_API_KEY ?? process.env.AI_API_KEY ?? "",
        baseUrl: process.env.AI_BASE_URL ?? "https://api.openai.com/v1",
        model: process.env.AI_MODEL ?? "gpt-4o-mini",
        enabled: true,
      },
    ],
    sceneProviderIds: {
      factExtract: "默认模型",
      plotAnalyze: "默认模型",
      timelineAnalyze: "默认模型",
      characterAnalyze: "默认模型",
      settingAnalyze: "默认模型",
      styleAnalyze: "默认模型",
      memoryCompact: "默认模型",
      continuePlan: "默认模型",
      continueDraft: "默认模型",
      continueReview: "默认模型",
      continueRevise: "默认模型",
      formatCleanup: "默认模型",
    },
    prompts: defaultPrompts,
    recentChapterCount: 3,
    targetWords: 3000,
    continueChapterCount: 1,
    autoAnalyzeRecentChapters: true,
    analyzeChapterBatchCount: 10,
    memoryCompactChapterInterval: 10,
    analyzeRetryDelaySeconds: 10,
    webdav: {
      enabled: true,
      url: "",
      username: "",
      password: "",
    },
    webdavSync: {
      lastSyncTime: 0,
      lastSyncStatus: "idle",
      lastSyncMessage: "",
    },
  }
}

export function normalizeWorkspaceSettings(
  settings: Partial<WorkspaceSettings>,
  fallback: AppSettings
): WorkspaceSettings {
  return {
    prompts: normalizePrompts(settings.prompts, fallback.prompts),
    temperatures: normalizeTemperatures(settings.temperatures),
    recentChapterCount:
      settings.recentChapterCount && settings.recentChapterCount > 0
        ? settings.recentChapterCount
        : fallback.recentChapterCount,
    targetWords:
      settings.targetWords && settings.targetWords > 0
        ? settings.targetWords
        : fallback.targetWords,
    continueChapterCount:
      settings.continueChapterCount && settings.continueChapterCount > 0
        ? settings.continueChapterCount
        : fallback.continueChapterCount,
    analyzeChapterBatchCount:
      settings.analyzeChapterBatchCount && settings.analyzeChapterBatchCount > 0
        ? settings.analyzeChapterBatchCount
        : fallback.analyzeChapterBatchCount,
    memoryCompactChapterInterval:
      settings.memoryCompactChapterInterval &&
      settings.memoryCompactChapterInterval > 0
        ? settings.memoryCompactChapterInterval
        : fallback.memoryCompactChapterInterval,
    analyzeRetryDelaySeconds:
      settings.analyzeRetryDelaySeconds && settings.analyzeRetryDelaySeconds > 0
        ? settings.analyzeRetryDelaySeconds
        : fallback.analyzeRetryDelaySeconds,
    focusCharacterIds: settings.focusCharacterIds ?? [],
    upload: {
      url: settings.upload?.url || "",
      apiKey: settings.upload?.apiKey || "",
    },
    ui: normalizeWorkspaceUi(settings.ui),
  }
}

export function getWorkspaceSettingsOverrides(
  settings: WorkspaceSettings,
  fallback: AppSettings
) {
  const overrides: Record<string, unknown> = {}
  const prompts = getChangedSceneValues(settings.prompts, fallback.prompts)
  const defaultUi = normalizeWorkspaceUi(undefined)

  if (Object.keys(prompts).length > 0) {
    overrides.prompts = prompts
  }
  if (settings.recentChapterCount !== fallback.recentChapterCount) {
    overrides.recentChapterCount = settings.recentChapterCount
  }
  if (settings.targetWords !== fallback.targetWords) {
    overrides.targetWords = settings.targetWords
  }
  if (settings.continueChapterCount !== fallback.continueChapterCount) {
    overrides.continueChapterCount = settings.continueChapterCount
  }
  if (settings.analyzeChapterBatchCount !== fallback.analyzeChapterBatchCount) {
    overrides.analyzeChapterBatchCount = settings.analyzeChapterBatchCount
  }
  if (
    settings.memoryCompactChapterInterval !==
    fallback.memoryCompactChapterInterval
  ) {
    overrides.memoryCompactChapterInterval =
      settings.memoryCompactChapterInterval
  }
  if (settings.analyzeRetryDelaySeconds !== fallback.analyzeRetryDelaySeconds) {
    overrides.analyzeRetryDelaySeconds = settings.analyzeRetryDelaySeconds
  }
  if (settings.focusCharacterIds.length > 0) {
    overrides.focusCharacterIds = settings.focusCharacterIds
  }
  if (settings.upload.url || settings.upload.apiKey) {
    overrides.upload = settings.upload
  }
  if (!isSameJson(settings.ui, defaultUi)) {
    overrides.ui = settings.ui
  }

  return overrides
}

function getAppSettingsOverrides(settings: AppSettings) {
  const fallback = defaultSettings()
  const fallbackProviderId =
    settings.providers[0]?.id ?? fallback.providers[0].id
  const sceneProviderIds = getChangedSceneValues(
    settings.sceneProviderIds,
    normalizeSceneProviderIds(undefined, fallbackProviderId)
  )
  const prompts = getChangedSceneValues(settings.prompts, defaultPrompts)
  const overrides: Record<string, unknown> = {}

  if (!isSameJson(settings.providers, fallback.providers)) {
    overrides.providers = settings.providers
  }
  if (Object.keys(sceneProviderIds).length > 0) {
    overrides.sceneProviderIds = sceneProviderIds
  }
  if (Object.keys(prompts).length > 0) {
    overrides.prompts = prompts
  }
  if (settings.recentChapterCount !== fallback.recentChapterCount) {
    overrides.recentChapterCount = settings.recentChapterCount
  }
  if (settings.targetWords !== fallback.targetWords) {
    overrides.targetWords = settings.targetWords
  }
  if (settings.continueChapterCount !== fallback.continueChapterCount) {
    overrides.continueChapterCount = settings.continueChapterCount
  }
  if (
    settings.autoAnalyzeRecentChapters !== fallback.autoAnalyzeRecentChapters
  ) {
    overrides.autoAnalyzeRecentChapters = settings.autoAnalyzeRecentChapters
  }
  if (settings.analyzeChapterBatchCount !== fallback.analyzeChapterBatchCount) {
    overrides.analyzeChapterBatchCount = settings.analyzeChapterBatchCount
  }
  if (
    settings.memoryCompactChapterInterval !==
    fallback.memoryCompactChapterInterval
  ) {
    overrides.memoryCompactChapterInterval =
      settings.memoryCompactChapterInterval
  }
  if (settings.analyzeRetryDelaySeconds !== fallback.analyzeRetryDelaySeconds) {
    overrides.analyzeRetryDelaySeconds = settings.analyzeRetryDelaySeconds
  }
  if (!isSameJson(settings.webdav, fallback.webdav)) {
    overrides.webdav = settings.webdav
  }
  if (!isSameJson(settings.webdavSync, fallback.webdavSync)) {
    overrides.webdavSync = settings.webdavSync
  }

  return overrides
}

function getChangedSceneValues(
  settings: Record<SceneKey, string>,
  fallback: Record<SceneKey, string>
) {
  return sceneKeys.reduce(
    (result, scene) => {
      if (settings[scene] !== fallback[scene]) {
        result[scene] = settings[scene]
      }

      return result
    },
    {} as Partial<Record<SceneKey, string>>
  )
}

function isSameJson(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right)
}

function normalizeWorkspaceUi(
  ui: Partial<WorkspaceUiSettings> | undefined
): WorkspaceUiSettings {
  const panelVisibility = ui?.panelVisibility
  const chapters = panelVisibility?.chapters ?? true
  const editor = panelVisibility?.editor ?? true
  const memory = panelVisibility?.memory ?? true
  const hasVisiblePanel = chapters || editor || memory

  return {
    panelVisibility: {
      chapters: hasVisiblePanel ? chapters : true,
      editor: hasVisiblePanel ? editor : true,
      memory: hasVisiblePanel ? memory : true,
    },
    mainNavExpanded: ui?.mainNavExpanded ?? true,
    chapterOrder: ui?.chapterOrder ?? "asc",
    showChapterTitle: ui?.showChapterTitle ?? true,
    activeChapterId: ui?.activeChapterId ?? "",
  }
}

function normalizeSceneProviderIds(
  sceneProviderIds: Partial<Record<SceneKey, string>> | undefined,
  fallbackId: string
) {
  const legacySceneProviderIds = sceneProviderIds as
    Partial<Record<SceneKey | "settingStyleAnalyze", string>> | undefined

  return sceneKeys.reduce(
    (result, scene) => ({
      ...result,
      [scene]:
        sceneProviderIds?.[scene] ||
        (scene === "settingAnalyze" || scene === "styleAnalyze"
          ? legacySceneProviderIds?.settingStyleAnalyze
          : undefined) ||
        fallbackId,
    }),
    {} as Record<SceneKey, string>
  )
}

function normalizePrompts(
  prompts: Partial<Record<SceneKey, string>> | undefined,
  fallback: Record<SceneKey, string>
) {
  const legacyPrompts = prompts as
    Partial<Record<SceneKey | "settingStyleAnalyze", string>> | undefined

  return sceneKeys.reduce(
    (result, scene) => ({
      ...result,
      [scene]:
        prompts?.[scene] ||
        (scene === "settingAnalyze" || scene === "styleAnalyze"
          ? legacyPrompts?.settingStyleAnalyze
          : undefined) ||
        fallback[scene] ||
        defaultPrompts[scene],
    }),
    {} as Record<SceneKey, string>
  )
}

function normalizeTemperatures(
  temperatures: Partial<Record<SceneKey, number>> | undefined
): Record<SceneKey, number> {
  return sceneKeys.reduce(
    (result, scene) => ({
      ...result,
      [scene]:
        temperatures?.[scene] !== undefined
          ? Math.max(0, Math.min(2, temperatures[scene] as number))
          : defaultTemperatures[scene],
    }),
    {} as Record<SceneKey, number>
  )
}

function getConfigDir() {
  return (
    process.env.NOVEL_CONFIG_DIR ??
    path.join(/*turbopackIgnore: true*/ process.cwd(), ".handy-novel")
  )
}

function getSettingsPath() {
  return path.join(getConfigDir(), settingsFileName)
}
