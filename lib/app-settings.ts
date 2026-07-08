import path from "node:path"

import fs from "fs-extra"

export type AiProvider = {
  id: string
  name: string
  apiKey: string
  baseUrl: string
  model: string
}

export type SceneKey = "chapterAnalyze" | "continue"

export type AppSettings = {
  providers: AiProvider[]
  sceneProviderIds: Record<SceneKey, string>
  prompts: Record<SceneKey, string>
  recentChapterCount: number
  targetWords: number
  continueChapterCount: number
}

export type WorkspaceSettings = {
  prompts: Record<SceneKey, string>
  recentChapterCount: number
  targetWords: number
  continueChapterCount: number
  focusCharacterIds: string[]
  upload: UploadSettings
}

export type UploadSettings = {
  url: string
  apiKey: string
}

const settingsFileName = "settings.json"

export const defaultPrompts: Record<SceneKey, string> = {
  chapterAnalyze:
    "逐章分析当前章节，只保留能长期影响续写的核心信息。更新大纲、角色、金手指、伏笔、世界观、限制条件。输出 JSON，不要解释。",
  continue:
    "根据项目沉淀设定和最近章节续写下一章。保持当前项目风格，承接伏笔与角色状态，不突然引入未铺垫设定。输出章节标题和正文。",
}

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
  await fs.ensureDir(await getConfigDir())
  await fs.writeJson(await getSettingsPath(), normalized, { spaces: 2 })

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
        }))
      : fallback.providers
  const firstId = providers[0]?.id ?? fallback.providers[0].id

  return {
    providers,
    sceneProviderIds: {
      chapterAnalyze: settings.sceneProviderIds?.chapterAnalyze || firstId,
      continue: settings.sceneProviderIds?.continue || firstId,
    },
    prompts: {
      chapterAnalyze:
        settings.prompts?.chapterAnalyze || defaultPrompts.chapterAnalyze,
      continue: settings.prompts?.continue || defaultPrompts.continue,
    },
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
      },
    ],
    sceneProviderIds: {
      chapterAnalyze: "默认模型",
      continue: "默认模型",
    },
    prompts: defaultPrompts,
    recentChapterCount: 3,
    targetWords: 3000,
    continueChapterCount: 1,
  }
}

export function normalizeWorkspaceSettings(
  settings: Partial<WorkspaceSettings>,
  fallback: AppSettings
): WorkspaceSettings {
  return {
    prompts: {
      chapterAnalyze:
        settings.prompts?.chapterAnalyze || fallback.prompts.chapterAnalyze,
      continue: settings.prompts?.continue || fallback.prompts.continue,
    },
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
    focusCharacterIds: settings.focusCharacterIds ?? [],
    upload: {
      url: settings.upload?.url || "",
      apiKey: settings.upload?.apiKey || "",
    },
  }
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
