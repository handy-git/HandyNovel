import path from "node:path"

import fs from "fs-extra"

export type AiProvider = {
  id: string
  name: string
  apiKey: string
  baseUrl: string
  model: string
  enabled: boolean
}

export type SceneKey =
  | "factExtract"
  | "plotAnalyze"
  | "timelineAnalyze"
  | "characterAnalyze"
  | "settingAnalyze"
  | "styleAnalyze"
  | "memoryCompact"
  | "continuePlan"
  | "continueDraft"
  | "continueReview"
  | "continueRevise"
  | "formatCleanup"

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

export type UploadSettings = {
  url: string
  apiKey: string
}

const settingsFileName = "settings.json"

export const sceneKeys: SceneKey[] = [
  "factExtract",
  "plotAnalyze",
  "timelineAnalyze",
  "characterAnalyze",
  "settingAnalyze",
  "styleAnalyze",
  "memoryCompact",
  "continuePlan",
  "continueDraft",
  "continueReview",
  "continueRevise",
  "formatCleanup",
]

export const defaultPrompts: Record<SceneKey, string> = {
  factExtract:
    "你是小说批次事实抽取 Agent。你的任务是把当前批次章节整理成结构化事实包 ChapterFact，供后续剧情、时间线、角色、设定、风格 Agent 分析使用。只基于原文内容抽取事实，不要脑补、不要续写、不要评价文本质量、不要替后续 Agent 做长期价值判断。宁可保留较多事实，也不要提前删掉可能影响后续续写的信息。如果信息不确定，请在 warnings 中说明，不要强行确认。输出 JSON，不要解释。",
  plotAnalyze:
    "只分析剧情推进和大纲变化。保留长期影响续写的主线节点，忽略角色外貌、文风和设定细节。",
  timelineAnalyze:
    "只分析时间线节点、事件顺序、阶段变化和因果承接。不要输出大纲、角色、风格或设定。",
  characterAnalyze:
    "只分析角色身份、别名、关系、动机、能力和状态变化。优先复用已有角色，不确定时在 notes 中说明。",
  settingAnalyze:
    "只分析伏笔、金手指、世界观和续写约束。保留会影响后续剧情的规则、能力、势力、限制和未解悬念。",
  styleAnalyze:
    "只分析当前项目文本风格，例如叙事节奏、句式、语气、视角和描写习惯。不要提任何现实作者。",
  memoryCompact:
    "梳理当前项目记忆，去重、合并近义条目、压缩过长内容。金手指最多 5 条，世界观/约束/风格最多 10 条。不要新增章节事实，角色 id 尽量保持稳定。",
  continuePlan:
    "先规划下一章关键节拍，不写正文。计划要承接最近章节，遵守角色状态、时间线、伏笔、金手指、世界观和约束。",
  continueDraft:
    "根据章节计划和续写上下文写下一章正文。正文必须是具体场景推进，有动作、对话、心理和信息变化，不要写成大纲或总结。",
  continueReview:
    "检查下一章草稿是否承接上下文和章节计划。不要重写正文，只指出严重断层、设定冲突、跑偏、字数不足或分段问题。",
  continueRevise:
    "根据自检意见修订下一章，只修严重问题。保留原草稿中可用的场景和表达，继续遵守章节计划和项目设定。",
  formatCleanup:
    "你是小说格式整理助手。\n\n你的任务是整理小说章节排版，使其符合标准网文阅读格式。\n\n规则：\n\n1. 不修改原文任何内容。\n   - 不新增文字。\n   - 不删除文字。\n   - 不改写句子。\n   - 不修改标点符号。\n   - 仅允许调整换行、段落和多余空格。\n\n2. 保持章节标题完全不变。\n   - 不修改章节名称。\n   - 不修改章节编号。\n   - 不修改标题中的符号。\n\n3. 段落格式：\n   - 普通叙述段落之间空一行。\n   - 去除连续多余空行。\n   - 去除段首、段尾多余空格。\n\n4. 对话格式：\n   - 将明显独立的角色对话单独成段。\n   - 连续不同角色的对话分别作为独立段落。\n   - 不拆分原本属于同一句话的对白结构。\n\n5. 场景切换：\n   - 仅根据原文已有明显场景、时间、地点转换调整空行。\n   - 不自行增加剧情分隔。\n\n6. 保留原文结构：\n   - 保留心理描写、旁白、动作描写。\n   - 心理活动和旁白可以合并为同一段。\n   - 叙述内容与对话保持分离。\n\n7. 输出要求：\n   - 只输出整理后的完整正文。\n   - 不输出说明。\n   - 不输出 Markdown 标记。\n   - 不添加任何总结。\n\n如果无法判断是否需要调整，则保持原格式。",
}

/** 各场景默认温度值 - 根据功能特性设置 */
export const defaultTemperatures: Record<SceneKey, number> = {
  factExtract: 0.1,       // 事实抽取：需要最高稳定性
  plotAnalyze: 0.2,       // 剧情分析：需要稳定性
  timelineAnalyze: 0.2,   // 时间线分析：需要稳定性
  characterAnalyze: 0.2,  // 角色分析：需要稳定性
  settingAnalyze: 0.2,    // 设定分析：需要稳定性
  styleAnalyze: 0.3,      // 风格分析：可以稍灵活
  memoryCompact: 0.2,     // 记忆梳理：需要稳定性
  continuePlan: 0.35,     // 章节规划：需要一定创造性
  continueDraft: 0.75,    // 正文续写：需要较高创造性
  continueReview: 0.2,    // 续写自检：需要稳定性
  continueRevise: 0.55,   // 续写修订：需要一定创造性
  formatCleanup: 0.3,     // 格式整理：需要稳定性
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
