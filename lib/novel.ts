export type Chapter = {
  id: string
  index: number
  title: string
  content: string
  wordCount: number
  uploadedAt?: string
}

export type CharacterProfile = {
  id: string
  name: string
  aliases: string[]
  role: string
  disabled?: boolean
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

export type MemoryItemStatus = "active" | "resolved" | "deprecated"

export type MemoryItem = {
  id: string
  text: string
  firstSeen: string
  lastSeen: string
  status?: MemoryItemStatus
  importance?: number
}

export type MemoryItemInput =
  | string
  | (Partial<Omit<MemoryItem, "text">> & { text: string })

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

export type MemoryInput = Partial<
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

export type Draft = {
  title: string
  content: string
}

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
  draft: Draft
}

export type NovelProjectInput = Omit<NovelProject, "memory"> & {
  memory: MemoryInput
}

const titlePattern =
  /^\s*((第[零〇一二两三四五六七八九十百千万\d]+[章节回卷集部篇].{0,40})|([序楔尾番外终][章声篇]?.{0,30}))\s*$/

const sentencePattern = /[^。！？!?；;]+[。！？!?；;]?/g

export function splitNovel(text: string): Chapter[] {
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

export function createProject(fileName: string, text: string): NovelProject {
  const chapters = splitNovel(text)
  const activeChapterId = chapters.at(-1)?.id ?? ""
  const now = new Date().toISOString()

  return {
    id: createProjectId(fileName),
    name: fileName.replace(/\.[^.]+$/, ""),
    sourceName: fileName,
    importedAt: now,
    updatedAt: now,
    chapters,
    sourceChapterCount: chapters.length,
    activeChapterId,
    memory: createEmptyMemory(),
    draft: {
      title: getNextChapterTitle(chapters),
      content: "",
    },
  }
}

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

export function touchProject(project: NovelProject): NovelProject {
  return { ...project, updatedAt: new Date().toISOString() }
}

export function normalizeProject(project: NovelProjectInput): NovelProject {
  return {
    ...project,
    memory: normalizeMemory(project.memory),
    sourceChapterCount: project.sourceChapterCount || project.chapters.length,
  }
}

export function analyzeNovel(fileName: string, chapters: Chapter[]): Memory {
  const firstChapter = chapters[0]
  const lastChapter = chapters.at(-1)
  const totalWords = chapters.reduce(
    (sum, chapter) => sum + chapter.wordCount,
    0
  )
  const sample = getSampleText(chapters)
  const sentences = sample.match(sentencePattern)?.slice(0, 8) ?? []
  const names = extractNames(sample)

  return {
    summary:
      chapters.length === 0
        ? "暂无正文。"
        : `${fileName.replace(/\.[^.]+$/, "")} 已导入 ${chapters.length} 章，约 ${totalWords.toLocaleString()} 字。当前阅读范围从「${firstChapter?.title}」推进到「${lastChapter?.title}」。`,
    outline: chapters.slice(0, 8).map((chapter) => {
      const preview =
        chapter.content.match(sentencePattern)?.slice(0, 2).join("") ??
        chapter.content.slice(0, 80)
      return createMemoryItem(
        `${chapter.title}：${preview || "章节内容较短，待补充摘要。"}`,
        chapter.title,
        chapter.title
      )
    }),
    characters:
      names.length > 0
        ? names.slice(0, 10).map((name, index) =>
            createCharacterProfile({
              name,
              role: index === 0 ? "主角候选" : "高频角色",
              summary: "从全文高频姓名中识别，关系与状态待校准。",
              firstSeen: firstChapter?.title ?? "",
              lastSeen: lastChapter?.title ?? "",
            })
          )
        : [
            createCharacterProfile({
              name: "主角",
              role: "主角",
              summary: "从全文高频姓名中未能稳定识别，建议手动补充。",
              firstSeen: firstChapter?.title ?? "",
              lastSeen: lastChapter?.title ?? "",
            }),
          ],
    style: inferStyle(sentences, sample).map((item) =>
      createMemoryItem(
        item,
        firstChapter?.title ?? "",
        lastChapter?.title ?? ""
      )
    ),
    timeline: chapters
      .slice(-6)
      .map((chapter) =>
        createMemoryItem(
          `${chapter.title}：最近剧情节点。`,
          chapter.title,
          chapter.title
        )
      ),
    unresolved: [
      createMemoryItem(
        "主线目标需要在续写前确认。",
        "",
        lastChapter?.title ?? ""
      ),
      createMemoryItem(
        "角色当前状态建议在生成后人工校对。",
        "",
        lastChapter?.title ?? ""
      ),
      createMemoryItem(
        "伏笔与限制条件可在右侧记忆卡中补充。",
        "",
        lastChapter?.title ?? ""
      ),
    ],
    goldenFinger: [
      createMemoryItem(
        "核心能力、系统或特殊资源待分析。",
        "",
        lastChapter?.title ?? ""
      ),
    ],
    worldbuilding: [
      createMemoryItem(
        "世界规则、组织势力、地点结构待分析。",
        "",
        lastChapter?.title ?? ""
      ),
    ],
    constraints: [
      createMemoryItem(
        "续写不得突然引入未铺垫的新设定。",
        "",
        lastChapter?.title ?? ""
      ),
    ],
    analyzedChapterIds: [],
  }
}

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

export function getActiveChapter(project: NovelProject) {
  return project.chapters.find(
    (chapter) => chapter.id === project.activeChapterId
  )
}

export function mergeMemory(base: Memory, incoming: MemoryInput): Memory {
  const normalizedBase = normalizeMemory(base)
  const normalizedIncoming = normalizeMemory({ ...normalizedBase, ...incoming })

  return {
    summary: incoming.summary?.trim() || normalizedBase.summary,
    outline: mergeMemoryItems(
      normalizedBase.outline,
      normalizedIncoming.outline,
      80
    ),
    characters: mergeCharacters(
      normalizedBase.characters,
      normalizedIncoming.characters
    ),
    style: mergeMemoryItems(normalizedBase.style, normalizedIncoming.style, 40),
    timeline: mergeMemoryItems(
      normalizedBase.timeline,
      normalizedIncoming.timeline,
      80
    ),
    unresolved: mergeMemoryItems(
      normalizedBase.unresolved,
      normalizedIncoming.unresolved,
      80
    ),
    goldenFinger: mergeMemoryItems(
      normalizedBase.goldenFinger,
      normalizedIncoming.goldenFinger,
      60
    ),
    worldbuilding: mergeMemoryItems(
      normalizedBase.worldbuilding,
      normalizedIncoming.worldbuilding,
      60
    ),
    constraints: mergeMemoryItems(
      normalizedBase.constraints,
      normalizedIncoming.constraints,
      60
    ),
    analyzedChapterIds: mergeList(
      normalizedBase.analyzedChapterIds,
      normalizedIncoming.analyzedChapterIds,
      10000
    ),
  }
}

export function appendDraftAsChapter(project: NovelProject): NovelProject {
  const content = project.draft.content.trim()
  if (!content) {
    return project
  }

  const index = project.chapters.length + 1
  const chapter: Chapter = {
    id: createChapterId(index),
    index,
    title: project.draft.title.trim() || getNextChapterTitle(project.chapters),
    content,
    wordCount: countWords(content),
  }
  const chapters = [...project.chapters, chapter]

  return {
    ...project,
    chapters,
    activeChapterId: chapter.id,
    draft: {
      title: getNextChapterTitle(chapters),
      content: "",
    },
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
  character: Partial<CharacterProfile> & { name: string }
): CharacterProfile {
  const name = character.name.trim() || "未命名"

  return {
    id: character.id || createStableId(name),
    name,
    aliases: character.aliases ?? [],
    role: character.role ?? "角色",
    disabled: character.disabled ?? false,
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
  incoming: CharacterProfile[]
) {
  const map = new Map<string, CharacterProfile>()

  for (const character of base) {
    map.set(character.name, createCharacterProfile(character))
  }
  for (const character of incoming) {
    const current = map.get(character.name)
    map.set(
      character.name,
      current
        ? {
            ...current,
            ...character,
            disabled: current.disabled ?? character.disabled ?? false,
            aliases: mergeList(current.aliases, character.aliases, 12),
            relationships: mergeList(
              current.relationships,
              character.relationships,
              20
            ),
            abilities: mergeList(current.abilities, character.abilities, 20),
            notes: mergeList(current.notes, character.notes, 30),
          }
        : createCharacterProfile(character)
    )
  }

  return [...map.values()].slice(0, 80)
}

function mergeList(base: string[], incoming: string[], limit: number) {
  const seen = new Set<string>()
  const list: string[] = []

  for (const item of [...base, ...incoming]) {
    const value = item?.trim()
    if (!value || seen.has(value)) {
      continue
    }
    seen.add(value)
    list.push(value)
    if (list.length >= limit) {
      break
    }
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
      status: "active",
      importance: 3,
    }
  }

  const text = item.text.trim()
  return {
    id: item.id || createStableId(text) || `记忆${Date.now()}`,
    text,
    firstSeen: item.firstSeen ?? "",
    lastSeen: item.lastSeen ?? item.firstSeen ?? "",
    status: item.status ?? "active",
    importance: item.importance ?? 3,
  }
}

function mergeMemoryItems(
  base: MemoryItem[],
  incoming: MemoryItem[],
  limit: number
) {
  const map = new Map<string, MemoryItem>()

  for (const item of base) {
    map.set(item.text, createMemoryItem(item))
  }
  for (const item of incoming) {
    const next = createMemoryItem(item)
    const current = map.get(next.text)
    map.set(
      next.text,
      current
        ? {
            ...current,
            ...next,
            firstSeen: current.firstSeen || next.firstSeen,
            lastSeen: next.lastSeen || current.lastSeen,
            importance: Math.max(current.importance ?? 3, next.importance ?? 3),
          }
        : next
    )
  }

  return [...map.values()].slice(0, limit)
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

function getSampleText(chapters: Chapter[]) {
  const picked = [
    ...chapters.slice(0, 2),
    ...chapters.slice(
      Math.max(0, Math.floor(chapters.length / 2) - 1),
      Math.floor(chapters.length / 2) + 1
    ),
    ...chapters.slice(-2),
  ]

  return picked.map((chapter) => chapter.content.slice(0, 2500)).join("\n")
}

function extractNames(text: string) {
  const matches = text.match(/[\u4e00-\u9fa5]{2,4}/g) ?? []
  const stopWords = new Set([
    "他们",
    "我们",
    "自己",
    "一个",
    "没有",
    "什么",
    "这个",
    "那个",
    "时候",
    "已经",
    "只是",
    "不是",
    "因为",
    "所以",
    "如果",
    "但是",
  ])
  const counts = new Map<string, number>()

  for (const match of matches) {
    if (stopWords.has(match) || match.length < 2) {
      continue
    }
    counts.set(match, (counts.get(match) ?? 0) + 1)
  }

  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name)
}

function inferStyle(sentences: string[], sample: string) {
  const averageLength =
    sentences.reduce((sum, sentence) => sum + sentence.length, 0) /
    Math.max(1, sentences.length)
  const dialogueCount = (sample.match(/[“”"]/g) ?? []).length

  return [
    averageLength > 45
      ? "句子偏长，叙述密度较高。"
      : "句子偏短，推进节奏较快。",
    dialogueCount > 20
      ? "对白占比较高，适合用人物互动推动剧情。"
      : "叙述占比较高，适合用心理和场景承接。",
    "续写时保留原文称谓、视角和章节标题格式。",
    "避免突然引入未铺垫的新设定。",
  ]
}

export function getNextChapterTitle(chapters: Chapter[]) {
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
