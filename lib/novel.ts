/** 章节数据结构 */
type Chapter = {
  id: string
  index: number
  title: string
  content: string
  wordCount: number
  uploadedAt?: string
}

/** 系统支持的角色类型 */
export const characterRoles = [
  "主角",
  "女配",
  "男配",
  "反派",
  "伙伴",
  "工具人",
  "龙套",
] as const

type CharacterRole = (typeof characterRoles)[number]

/** 角色档案 */
export type CharacterProfile = {
  id: string
  name: string
  aliases: string[]
  role: CharacterRole
  disabled?: boolean
  appearanceCount: number
  summary: string
  appearance: string
  personality: string
  motivation: string
  relationships: string[]
  abilities: string[]
  status: string
  firstSeen: string
  lastSeen: string
  notes: string[]
}

/** 记忆条目状态 */
export type MemoryItemStatus = "进行中" | "已解决" | "已废弃"

/** 记忆条目 */
export type MemoryItem = {
  id: string
  text: string
  firstSeen: string
  lastSeen: string
  status: MemoryItemStatus
  importance: number
}

type MemoryItemInput =
  string | (Partial<Omit<MemoryItem, "text">> & { text: string })

/** 项目记忆结构 - 存储事实分析后的结构化信息 */
export type Memory = {
  summary: string
  outline: MemoryItem[]
  characters: CharacterProfile[]
  style: MemoryItem[]
  timeline: MemoryItem[]
  unresolved: MemoryItem[]
  goldenFinger: MemoryItem[]
  worldbuilding: MemoryItem[]
  constraints: MemoryItem[]
  analyzedChapterIds: string[]
}

const chapterAnalysisAgentKeys = [
  "plot",
  "timeline",
  "characters",
  "setting",
  "style",
] as const

/** 未完成的章节记忆生成检查点 */
export type ChapterAnalysisCheckpoint = {
  sourceHash: string
  agentResults: Partial<
    Record<(typeof chapterAnalysisAgentKeys)[number], unknown>
  >
}

type MemoryInput = Partial<
  Omit<
    Memory,
    | "outline"
    | "style"
    | "timeline"
    | "unresolved"
    | "goldenFinger"
    | "worldbuilding"
    | "constraints"
  >
> & {
  outline?: MemoryItemInput[]
  style?: MemoryItemInput[]
  timeline?: MemoryItemInput[]
  unresolved?: MemoryItemInput[]
  goldenFinger?: MemoryItemInput[]
  worldbuilding?: MemoryItemInput[]
  constraints?: MemoryItemInput[]
}

/** 草稿数据 */
export type Draft = {
  title: string
  content: string
}

/** 小说项目完整数据结构 */
export type NovelProject = {
  id: string
  name: string
  sourceName: string
  workspacePath?: string
  importedAt: string
  updatedAt: string
  chapters: Chapter[]
  sourceChapterCount?: number
  activeChapterId: string
  memory: Memory
  chapterAnalysisCheckpoint?: ChapterAnalysisCheckpoint
  draft: Draft
}

export type NovelProjectInput = Omit<NovelProject, "memory"> & {
  memory: MemoryInput
}

/** 章节标题匹配模式 - 支持中文章节编号 */
const titlePattern =
  /^\s*(?:第\s*[零〇一二两三四五六七八九十百千万\d]+\s*[章节回卷集部篇][^\r\n]{0,40}|(?:序章|楔子|尾声|番外|终章|后记|引子)[^\r\n]{0,30})\s*$/

/**
 * 将TXT文本按章节标题分割
 * 如果没有识别到章节标题，则按5000字分割
 */
function splitNovel(text: string): Chapter[] {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim()
  if (!normalized) {
    return []
  }

  const lines = normalized.split("\n")
  const titleLines = lines
    .map((line, index) => ({ line: line.trim(), index }))
    .filter(({ line }) => titlePattern.test(line))

  if (titleLines.length < 2) {
    return splitByLength(normalized)
  }

  return titleLines.map((titleLine, index) => {
    const nextTitle = titleLines[index + 1]
    const body = lines
      .slice(titleLine.index + 1, nextTitle?.index)
      .join("\n")
      .trim()

    return {
      id: createChapterId(index + 1),
      index: index + 1,
      title: titleLine.line,
      content: body,
      wordCount: countWords(body),
    }
  })
}

/**
 * 创建新的小说项目
 * @param fileName 文件名
 * @param text TXT文本内容
 */
export function createProject(fileName: string, text: string): NovelProject {
  const chapters = splitNovel(text)
  const now = new Date().toISOString()

  return {
    id: createProjectId(fileName),
    name: fileName.replace(/\.[^.]+$/, ""),
    sourceName: fileName,
    importedAt: now,
    updatedAt: now,
    chapters,
    sourceChapterCount: chapters.length,
    activeChapterId: "",
    memory: createEmptyMemory(),
    draft: {
      title: getNextChapterTitle(chapters),
      content: "",
    },
  }
}

/** 创建空的记忆结构 */
export function createEmptyMemory(): Memory {
  return {
    summary: "",
    outline: [],
    characters: [],
    style: [],
    timeline: [],
    unresolved: [],
    goldenFinger: [],
    worldbuilding: [],
    constraints: [],
    analyzedChapterIds: [],
  }
}

/**
 * 标准化项目数据
 * 确保 memory 结构完整，sourceChapterCount 有默认值
 */
export function normalizeProject(project: NovelProjectInput): NovelProject {
  const chapters = normalizeChapters(project.chapters)
  const activeChapterId = chapters.some(
    (chapter) => chapter.id === project.activeChapterId
  )
    ? project.activeChapterId
    : ""

  return {
    ...project,
    chapters,
    activeChapterId,
    memory: normalizeMemory(project.memory),
    chapterAnalysisCheckpoint: normalizeChapterAnalysisCheckpoint(
      project.chapterAnalysisCheckpoint
    ),
    sourceChapterCount: Math.min(
      project.sourceChapterCount ?? chapters.length,
      chapters.length
    ),
  }
}

function normalizeChapterAnalysisCheckpoint(
  checkpoint: ChapterAnalysisCheckpoint | undefined
) {
  if (!checkpoint?.sourceHash || !checkpoint.agentResults) {
    return undefined
  }

  const agentResults = Object.fromEntries(
    chapterAnalysisAgentKeys
      .filter((agent) => checkpoint.agentResults[agent] !== undefined)
      .map((agent) => [agent, checkpoint.agentResults[agent]])
  ) as ChapterAnalysisCheckpoint["agentResults"]

  return Object.keys(agentResults).length > 0
    ? { sourceHash: checkpoint.sourceHash, agentResults }
    : undefined
}

function normalizeChapters(chapters: Chapter[]) {
  const seenIds = new Set<string>()
  const seenIndexes = new Set<number>()

  return [...chapters]
    .sort((a, b) => a.index - b.index)
    .filter((chapter) => {
      if (seenIds.has(chapter.id) || seenIndexes.has(chapter.index)) {
        return false
      }

      seenIds.add(chapter.id)
      seenIndexes.add(chapter.index)
      return true
    })
}

/**
 * 构建续写草稿
 * 如果没有生成内容，使用默认的续写模板
 */
export function buildContinuation(
  project: NovelProject,
  generated?: string
): Draft {
  const title = project.draft.title || getNextChapterTitle(project.chapters)
  const content =
    generated?.trim() ||
    [
      "夜色沉下来时，旧事像被风翻动的书页，在每个人心里发出细微声响。",
      "",
      "他没有立刻回答，只把方才发生的一切重新在脑中排了一遍。那些看似无关的线索终于连成一条隐约的路，而路的尽头，正是众人一直回避的答案。",
      "",
      "接下来要写的，不只是新的遭遇，还有此前选择带来的后果。",
    ].join("\n")

  return { title, content }
}

/**
 * 合并记忆数据
 * 用于将AI搜刮或整理结果合并到现有记忆中，已有内容不会被移除
 */
export function mergeMemory(
  base: Memory,
  incoming: MemoryInput,
  options: {
    countCharacterAppearances?: boolean
    allowNewItems?: boolean
  } = {}
): Memory {
  const normalizedBase = normalizeMemory(base)
  const normalizedIncoming = normalizeMemory(incoming)
  const allowNewItems = options.allowNewItems ?? true

  return {
    summary: incoming.summary?.trim() || normalizedBase.summary,
    outline: mergeMemoryItems(
      normalizedBase.outline,
      normalizedIncoming.outline,
      allowNewItems
    ),
    characters: mergeCharacters(
      normalizedBase.characters,
      normalizedIncoming.characters,
      options.countCharacterAppearances ?? false,
      allowNewItems
    ),
    style: mergeMemoryItems(
      normalizedBase.style,
      normalizedIncoming.style,
      allowNewItems
    ),
    timeline: mergeMemoryItems(
      normalizedBase.timeline,
      normalizedIncoming.timeline,
      allowNewItems
    ),
    unresolved: mergeMemoryItems(
      normalizedBase.unresolved,
      normalizedIncoming.unresolved,
      allowNewItems
    ),
    goldenFinger: mergeMemoryItems(
      normalizedBase.goldenFinger,
      normalizedIncoming.goldenFinger,
      allowNewItems
    ),
    worldbuilding: mergeMemoryItems(
      normalizedBase.worldbuilding,
      normalizedIncoming.worldbuilding,
      allowNewItems
    ),
    constraints: mergeMemoryItems(
      normalizedBase.constraints,
      normalizedIncoming.constraints,
      allowNewItems
    ),
    analyzedChapterIds: mergeList(
      normalizedBase.analyzedChapterIds,
      normalizedIncoming.analyzedChapterIds
    ),
  }
}

export function appendEmptyChapter(
  project: NovelProject,
  title = getNextChapterTitle(project.chapters)
): NovelProject {
  const index = project.chapters.length + 1
  const chapter: Chapter = {
    id: createChapterId(index),
    index,
    title,
    content: "",
    wordCount: 0,
  }

  return {
    ...project,
    chapters: [...project.chapters, chapter],
    activeChapterId: chapter.id,
    draft: {
      title: getNextChapterTitle([...project.chapters, chapter]),
      content: "",
    },
  }
}

export function updateChapterContent(
  project: NovelProject,
  chapterId: string,
  patch: Partial<Pick<Chapter, "title" | "content">>
): NovelProject {
  const chapters = project.chapters.map((chapter) => {
    if (chapter.id !== chapterId) {
      return chapter
    }
    const content = patch.content ?? chapter.content

    return {
      ...chapter,
      ...patch,
      wordCount: countWords(content),
    }
  })

  return { ...project, chapters }
}

export function buildExportText(project: NovelProject) {
  const sourceChapterCount =
    project.sourceChapterCount ?? project.chapters.length
  const continued = project.chapters
    .slice(sourceChapterCount)
    .map((chapter) => `${chapter.title}\n\n${chapter.content}`.trim())
    .join("\n\n")
  const draft = project.draft.content
    ? `${continued ? "\n\n" : ""}${project.draft.title}\n\n${project.draft.content}`
    : ""

  return `${continued}${draft}`
}

function splitByLength(text: string): Chapter[] {
  const chunkSize = 5000
  const chapters: Chapter[] = []

  for (let start = 0; start < text.length; start += chunkSize) {
    const index = chapters.length + 1
    const content = text.slice(start, start + chunkSize).trim()
    chapters.push({
      id: createChapterId(index),
      index,
      title: createChapterId(index),
      content,
      wordCount: countWords(content),
    })
  }

  return chapters
}

function normalizeMemory(memory: MemoryInput): Memory {
  return {
    summary: memory.summary ?? "",
    outline: normalizeMemoryItems(memory.outline),
    characters: (memory.characters ?? []).map((character) =>
      createCharacterProfile(character)
    ),
    style: normalizeMemoryItems(memory.style),
    timeline: normalizeMemoryItems(memory.timeline),
    unresolved: normalizeMemoryItems(memory.unresolved),
    goldenFinger: normalizeMemoryItems(memory.goldenFinger),
    worldbuilding: normalizeMemoryItems(memory.worldbuilding),
    constraints: normalizeMemoryItems(memory.constraints),
    analyzedChapterIds: memory.analyzedChapterIds ?? [],
  }
}

function createCharacterProfile(
  character: Partial<CharacterProfile> & { name: string; importance?: number }
): CharacterProfile {
  const name = character.name.trim() || "未命名"
  const role = characterRoles.includes(character.role as CharacterRole)
    ? (character.role as CharacterRole)
    : "龙套"

  return {
    id: character.id || createStableId(name),
    name,
    aliases: character.aliases ?? [],
    role,
    disabled: character.disabled ?? false,
    appearanceCount: Math.max(
      1,
      character.appearanceCount ?? character.importance ?? 1
    ),
    summary: character.summary ?? "",
    appearance: character.appearance ?? "",
    personality: character.personality ?? "",
    motivation: character.motivation ?? "",
    relationships: character.relationships ?? [],
    abilities: character.abilities ?? [],
    status: character.status ?? "",
    firstSeen: character.firstSeen ?? "",
    lastSeen: character.lastSeen ?? "",
    notes: character.notes ?? [],
  }
}

function mergeCharacters(
  base: CharacterProfile[],
  incoming: CharacterProfile[],
  countAppearances: boolean,
  allowNewItems: boolean
) {
  const map = new Map<string, CharacterProfile>()
  const identityMap = new Map<string, string>()

  for (const [index, character] of base.entries()) {
    const current = createCharacterProfile(character)
    let key = current.id || `角色-${index}`
    while (map.has(key)) {
      key = `${key}-${index}`
    }
    map.set(key, current)
    for (const identity of [current.id, current.name, ...current.aliases]) {
      const normalizedIdentity = identity.trim().toLowerCase()
      if (!identityMap.has(normalizedIdentity)) {
        identityMap.set(normalizedIdentity, key)
      }
    }
  }
  for (const character of incoming) {
    const next = createCharacterProfile(character)
    const matchedKey = [next.id, next.name, ...next.aliases]
      .map((identity) => identityMap.get(identity.trim().toLowerCase()))
      .find(Boolean)
    const current = matchedKey ? map.get(matchedKey) : undefined
    if (!current && !allowNewItems) {
      continue
    }
    const appearanceIncrement = countAppearances
      ? Math.max(1, next.appearanceCount)
      : 0
    const merged = current
      ? {
          ...current,
          ...next,
          id: current.id,
          disabled: current.disabled ?? false,
          appearanceCount: countAppearances
            ? current.appearanceCount + appearanceIncrement
            : current.appearanceCount,
          summary: next.summary || current.summary,
          appearance: next.appearance || current.appearance,
          personality: next.personality || current.personality,
          motivation: next.motivation || current.motivation,
          status: next.status || current.status,
          firstSeen: current.firstSeen || next.firstSeen,
          lastSeen: next.lastSeen || current.lastSeen,
          aliases: mergeList(current.aliases, next.aliases),
          relationships: mergeList(current.relationships, next.relationships),
          abilities: mergeList(current.abilities, next.abilities),
          notes: mergeList(current.notes, next.notes),
        }
      : {
          ...next,
          appearanceCount: countAppearances
            ? appearanceIncrement
            : next.appearanceCount,
        }

    let key = matchedKey || merged.id
    while (!matchedKey && map.has(key)) {
      key = `${key}-${map.size}`
    }
    map.set(key, merged)
    for (const identity of [merged.id, merged.name, ...merged.aliases]) {
      const normalizedIdentity = identity.trim().toLowerCase()
      if (!identityMap.has(normalizedIdentity)) {
        identityMap.set(normalizedIdentity, key)
      }
    }
  }

  return [...map.values()].sort((a, b) => b.appearanceCount - a.appearanceCount)
}

function mergeList(base: string[], incoming: string[]) {
  const list = [...base]
  const seen = new Set(base.map((item) => item?.trim()).filter(Boolean))

  for (const item of incoming) {
    const value = item?.trim()
    if (!value || seen.has(value)) {
      continue
    }
    seen.add(value)
    list.push(value)
  }

  return list
}

function normalizeMemoryItems(items?: MemoryItemInput[]) {
  return (items ?? [])
    .map((item) =>
      typeof item === "string"
        ? createMemoryItem(item, "", "")
        : createMemoryItem(item)
    )
    .filter((item) => item.text)
}

function createMemoryItem(item: Exclude<MemoryItemInput, string>): MemoryItem
function createMemoryItem(
  text: string,
  firstSeen?: string,
  lastSeen?: string
): MemoryItem
function createMemoryItem(
  item: MemoryItemInput,
  firstSeen = "",
  lastSeen = ""
): MemoryItem {
  if (typeof item === "string") {
    const text = item.trim()
    return {
      id: createStableId(text) || `记忆${Date.now()}`,
      text,
      firstSeen,
      lastSeen,
      status: "进行中",
      importance: 3,
    }
  }

  const text = item.text.trim()
  return {
    id: item.id || createStableId(text) || `记忆${Date.now()}`,
    text,
    firstSeen: item.firstSeen ?? "",
    lastSeen: item.lastSeen ?? item.firstSeen ?? "",
    status: item.status ?? "进行中",
    importance: item.importance ?? 3,
  }
}

function mergeMemoryItems(
  base: MemoryItem[],
  incoming: MemoryItem[],
  allowNewItems: boolean
) {
  const map = new Map<string, MemoryItem>()
  const textMap = new Map<string, string>()

  const idMap = new Map<string, string>()

  for (const [index, item] of base.entries()) {
    const current = createMemoryItem(item)
    let key = current.id || `记忆-${index}`
    while (map.has(key)) {
      key = `${key}-${index}`
    }
    map.set(key, current)
    if (!idMap.has(current.id)) {
      idMap.set(current.id, key)
    }
    if (!textMap.has(current.text)) {
      textMap.set(current.text, key)
    }
  }
  for (const item of incoming) {
    const next = createMemoryItem(item)
    const currentKey = idMap.get(next.id) ?? textMap.get(next.text)
    const current = currentKey ? map.get(currentKey) : undefined
    if (current) {
      map.set(currentKey!, { ...current, status: next.status })
      continue
    }
    if (!allowNewItems) {
      continue
    }

    let key = next.id
    while (map.has(key)) {
      key = `${key}-${map.size}`
    }
    map.set(key, next)
    idMap.set(next.id, key)
    textMap.set(next.text, key)
  }

  return [...map.values()]
}

function createStableId(value: string) {
  return value
    .toLowerCase()
    .replace(/[^\u4e00-\u9fa5a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

function countWords(text: string) {
  return text.replace(/\s/g, "").length
}

function getNextChapterTitle(chapters: Chapter[]) {
  const next = (chapters.at(-1)?.index ?? 0) + 1

  return `${createChapterId(next)} 续写`
}

function createChapterId(index: number) {
  return `第${toChineseNumber(index)}章`
}

function toChineseNumber(value: number) {
  if (value <= 0) {
    return String(value)
  }
  if (value <= 9999) {
    return toChineseBelowTenThousand(value)
  }

  const high = Math.floor(value / 10000)
  const low = value % 10000

  return `${toChineseBelowTenThousand(high)}万${low ? toChineseBelowTenThousand(low).replace(/^零/, "") : ""}`
}

function toChineseBelowTenThousand(value: number) {
  const digits = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"]
  const units = ["", "十", "百", "千"]
  const chars = String(value).split("").map(Number).reverse()
  let result = ""
  let zeroPending = false

  for (let index = chars.length - 1; index >= 0; index -= 1) {
    const digit = chars[index]
    if (digit === 0) {
      zeroPending = result.length > 0
      continue
    }
    if (zeroPending) {
      result += "零"
      zeroPending = false
    }
    result += `${digits[digit]}${units[index]}`
  }

  return result.replace(/^一十/, "十")
}

function createProjectId(fileName: string) {
  const base = fileName
    .replace(/\.[^.]+$/, "")
    .replace(/[^\u4e00-\u9fa5a-zA-Z0-9_-]+/g, "")
    .slice(0, 60)

  return base || "小说"
}
