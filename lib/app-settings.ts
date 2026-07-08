import path from "node:path"

import fs from "fs-extra"

export type AiProvider = {
  id: string
  name: string
  apiKey: string
  baseUrl: string
  model: string
}

export type SceneKey =
  | "chapterAnalyze"
  | "plotAnalyze"
  | "characterAnalyze"
  | "settingStyleAnalyze"
  | "memoryCompact"
  | "continue"

export type AppSettings = {
  providers: AiProvider[]
  sceneProviderIds: Record<SceneKey, string>
  prompts: Record<SceneKey, string>
  recentChapterCount: number
  targetWords: number
  continueChapterCount: number
  analyzeChapterBatchCount: number
  memoryCompactChapterInterval: number
  analyzeRetryDelaySeconds: number
}

export type WorkspaceSettings = {
  prompts: Record<SceneKey, string>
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
}

export type UploadSettings = {
  url: string
  apiKey: string
}

const settingsFileName = "settings.json"

export const sceneKeys: SceneKey[] = [
  "chapterAnalyze",
  "plotAnalyze",
  "characterAnalyze",
  "settingStyleAnalyze",
  "memoryCompact",
  "continue",
]

export const defaultPrompts: Record<SceneKey, string> = {
  chapterAnalyze:
    "逐章分析当前章节，只保留能长期影响续写的核心信息。基于当前记忆结构提取增量，不臆造未出现事实。输出 JSON，不要解释。",
  plotAnalyze:
    "只分析剧情推进、大纲变化和时间线节点。保留长期影响续写的信息，忽略角色外貌、文风和设定细节。",
  characterAnalyze:
    "只分析角色身份、别名、关系、动机、能力和状态变化。优先复用已有角色，不确定时在 notes 中说明。",
  settingStyleAnalyze:
    "只分析设定、文本风格、伏笔、金手指、世界观和续写约束。风格只能描述当前项目文本特征，不提任何现实作者。",
  memoryCompact:
    "梳理当前项目记忆，去重、合并近义条目、压缩过长内容。不要新增章节事实，角色 id 尽量保持稳定。",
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
      plotAnalyze: "默认模型",
      characterAnalyze: "默认模型",
      settingStyleAnalyze: "默认模型",
      memoryCompact: "默认模型",
      continue: "默认模型",
    },
    prompts: defaultPrompts,
    recentChapterCount: 3,
    targetWords: 3000,
    continueChapterCount: 1,
    analyzeChapterBatchCount: 1,
    memoryCompactChapterInterval: 5,
    analyzeRetryDelaySeconds: 10,
  }
}

export function normalizeWorkspaceSettings(
  settings: Partial<WorkspaceSettings>,
  fallback: AppSettings
): WorkspaceSettings {
  return {
    prompts: normalizePrompts(settings.prompts, fallback.prompts),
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
  }
}

function normalizeSceneProviderIds(
  sceneProviderIds: Partial<Record<SceneKey, string>> | undefined,
  fallbackId: string
) {
  return sceneKeys.reduce(
    (result, scene) => ({
      ...result,
      [scene]: sceneProviderIds?.[scene] || fallbackId,
    }),
    {} as Record<SceneKey, string>
  )
}

function normalizePrompts(
  prompts: Partial<Record<SceneKey, string>> | undefined,
  fallback: Record<SceneKey, string>
) {
  return sceneKeys.reduce(
    (result, scene) => ({
      ...result,
      [scene]: prompts?.[scene] || fallback[scene] || defaultPrompts[scene],
    }),
    {} as Record<SceneKey, string>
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
