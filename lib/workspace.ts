import path from "node:path"

import fs from "fs-extra"

import { createChapterFactHash, factExtractorVersion } from "@/lib/ai/fact-hash"
import { getWorkspaceState } from "@/lib/desktop-settings"
import {
  storedContinuationSessionSchema,
  type StoredContinuationSession,
} from "@/lib/continuation-session"
import {
  buildExportText,
  normalizeProject,
  type Memory,
  type NovelProject,
  type NovelProjectInput,
} from "@/lib/novel"

/** 项目摘要信息 */
export type ProjectSummary = {
  id: string
  name: string
  sourceName: string
  workspacePath: string
  chapterCount: number
  updatedAt: string
}

const appDirName = "HandyNovel"
const projectFileName = "项目.json"
const continuationSessionFileName = "续写任务.json"

/**
 * 列出当前工作区的所有项目
 * 目前每个工作区只支持一个项目
 */
export async function listProjects(): Promise<ProjectSummary[]> {
  const state = await getWorkspaceState()
  if (state.source === "default") {
    return []
  }

  const workspaceRoot = await getWorkspaceRoot()
  await fs.ensureDir(workspaceRoot)
  const projectPath = getProjectPath(workspaceRoot)
  if (!(await fs.pathExists(projectPath))) {
    return []
  }

  const project = normalizeProject(
    (await fs.readJson(projectPath)) as NovelProjectInput
  )

  return [toSummary(project, workspaceRoot)]
}

/**
 * 加载指定ID的项目
 * @param id 项目ID
 * @returns 项目数据或null
 */
export async function loadProject(id: string): Promise<NovelProject | null> {
  const workspaceRoot = await getWorkspaceRoot()
  const projectPath = getProjectPath(workspaceRoot)
  if (!(await fs.pathExists(projectPath))) {
    return null
  }
  const project = normalizeProject(
    (await fs.readJson(projectPath)) as NovelProjectInput
  )

  return project.id === id ? project : null
}

/**
 * 保存项目到工作区
 * 同时生成原文.txt、导出.txt和记忆文件
 */
export async function saveProject(
  project: NovelProjectInput
): Promise<NovelProject> {
  const workspaceRoot = await getWorkspaceRoot()
  const projectDir = workspaceRoot
  const normalizedProject = normalizeProject(project)
  const savedProject: NovelProject = {
    ...normalizedProject,
    workspacePath: projectDir,
    updatedAt: new Date().toISOString(),
  }

  await fs.ensureDir(projectDir)
  await fs.ensureDir(path.join(projectDir, "记忆"))
  await fs.ensureDir(path.join(projectDir, "事实"))
  await fs.ensureDir(path.join(projectDir, "日志"))
  await fs.ensureDir(path.join(projectDir, "日志", "章节"))
  await fs.ensureDir(path.join(projectDir, "日志", "搜刮"))
  await fs.ensureDir(path.join(projectDir, "日志", "续写"))
  await fs.remove(path.join(projectDir, "草稿"))
  await fs.writeJson(getProjectPath(projectDir), savedProject, {
    spaces: 2,
  })
  await fs.writeFile(
    path.join(projectDir, "原文.txt"),
    savedProject.chapters
      .map((chapter) => `${chapter.title}\n\n${chapter.content}`.trim())
      .join("\n\n"),
    "utf8"
  )
  await writeMemoryFiles(projectDir, savedProject.memory)
  await writeAnalysisState(projectDir, savedProject)
  await fs.writeFile(
    path.join(projectDir, "导出.txt"),
    buildExportText(savedProject),
    "utf8"
  )

  return savedProject
}

export async function readContinuationSession() {
  const state = await getWorkspaceState()
  if (state.source === "default") {
    return null
  }
  const filePath = path.join(
    state.workspacePath,
    appDirName,
    continuationSessionFileName
  )
  if (!(await fs.pathExists(filePath))) {
    return null
  }
  return storedContinuationSessionSchema.parse(await fs.readJson(filePath))
}

export async function saveContinuationSession(
  session: StoredContinuationSession
) {
  const root = await getWorkspaceRoot()
  const saved = {
    ...storedContinuationSessionSchema.parse(session),
    updatedAt: new Date().toISOString(),
  }
  await fs.ensureDir(root)
  await fs.writeJson(path.join(root, continuationSessionFileName), saved, {
    spaces: 2,
  })
  return saved
}

export async function removeContinuationSession() {
  const state = await getWorkspaceState()
  if (state.source === "default") {
    return
  }
  await fs.remove(
    path.join(state.workspacePath, appDirName, continuationSessionFileName)
  )
}

async function writeAnalysisState(projectDir: string, project: NovelProject) {
  await fs.writeJson(
    path.join(projectDir, "分析状态.json"),
    {
      analyzedChapterIds: project.memory.analyzedChapterIds,
      sourceChapterCount: project.sourceChapterCount ?? project.chapters.length,
      totalChapters: project.chapters.length,
      updatedAt: project.updatedAt,
    },
    { spaces: 2 }
  )
}

async function getWorkspaceRoot() {
  const state = await getWorkspaceState()
  if (state.source === "default") {
    throw new Error("Workspace not selected")
  }

  return path.join(state.workspacePath, appDirName)
}

function toSummary(
  project: NovelProject,
  workspaceRoot: string
): ProjectSummary {
  return {
    id: project.id,
    name: project.name,
    sourceName: project.sourceName,
    workspacePath: project.workspacePath ?? workspaceRoot,
    chapterCount: project.chapters.length,
    updatedAt: project.updatedAt,
  }
}

async function writeMemoryFiles(projectDir: string, memory: Memory) {
  const memoryDir = path.join(projectDir, "记忆")
  await fs.writeJson(path.join(memoryDir, "摘要.json"), memory.summary, {
    spaces: 2,
  })
  await fs.writeJson(path.join(memoryDir, "大纲.json"), memory.outline, {
    spaces: 2,
  })
  await fs.writeJson(path.join(memoryDir, "风格.json"), memory.style, {
    spaces: 2,
  })
  await fs.writeJson(path.join(memoryDir, "时间线.json"), memory.timeline, {
    spaces: 2,
  })
  await fs.writeJson(path.join(memoryDir, "伏笔.json"), memory.unresolved, {
    spaces: 2,
  })
  await fs.writeJson(path.join(memoryDir, "金手指.json"), memory.goldenFinger, {
    spaces: 2,
  })
  await fs.writeJson(
    path.join(memoryDir, "世界观.json"),
    memory.worldbuilding,
    { spaces: 2 }
  )
  await fs.writeJson(path.join(memoryDir, "约束.json"), memory.constraints, {
    spaces: 2,
  })
  await fs.writeJson(path.join(memoryDir, "角色.json"), memory.characters, {
    spaces: 2,
  })
}

export async function appendAnalyzeLog({
  projectId,
  chapters,
  chapterId,
  chapterTitle,
  response,
}: {
  projectId?: string
  chapters?: Array<{ id?: string; index?: number; title?: string }>
  chapterId?: string
  chapterTitle?: string
  response: unknown
}) {
  const root = projectId
    ? await getWorkspaceRoot()
    : path.join((await getWorkspaceState()).workspacePath, appDirName)
  const logDir = path.join(root, "日志", "章节")
  const logChapters =
    chapters && chapters.length > 0
      ? chapters
      : [{ id: chapterId, title: chapterTitle }]
  const logTargets =
    logChapters.length > 1
      ? [
          {
            id: logChapters.map((chapter) => chapter.id).join(","),
            title: getChapterBatchSummaryLogName(logChapters),
          },
        ]
      : logChapters

  await fs.ensureDir(logDir)
  await Promise.all(
    logTargets.map((chapter) =>
      fs.writeJson(
        path.join(
          logDir,
          `${sanitizeFileName(getChapterSummaryLogName(chapter))}.json`
        ),
        {
          chapterId: chapter.id,
          chapterTitle: chapter.title,
          chapterIndex: chapter.index,
          batch: logChapters.map((item) => ({
            id: item.id,
            title: item.title,
            index: item.index,
          })),
          ...summarizeAnalyzeLog(response),
          updatedAt: new Date().toISOString(),
        },
        { spaces: 2 }
      )
    )
  )
}

export async function findChapterFactByHash(sourceHash: string) {
  const root = await getWorkspaceRoot()
  const factDir = path.join(root, "事实")

  if (!(await fs.pathExists(factDir))) {
    return null
  }

  const files = (await fs.readdir(factDir))
    .filter((file) => file.endsWith(".json"))
    .sort()

  for (const file of files) {
    try {
      const data = (await fs.readJson(path.join(factDir, file))) as {
        sourceHash?: string
      }
      if (data.sourceHash === sourceHash) {
        return data
      }
    } catch {
      // 忽略损坏的事实文件，后续会重新抽取并保存。
    }
  }

  return null
}

export async function saveChapterFactByHash(
  sourceHash: string,
  fact: Record<string, unknown>
) {
  const root = await getWorkspaceRoot()
  const factDir = path.join(root, "事实")
  await fs.ensureDir(factDir)

  const files = (await fs.readdir(factDir))
    .filter((file) => file.endsWith(".json"))
    .sort()
  let fileName = ""

  for (const file of files) {
    try {
      const data = (await fs.readJson(path.join(factDir, file))) as {
        sourceHash?: string
      }
      if (data.sourceHash === sourceHash) {
        fileName = file
        break
      }
    } catch {
      // 损坏文件不复用，避免覆盖用户可排查的历史内容。
    }
  }

  if (!fileName) {
    const chapterRange = fact.chapterRange as
      { startIndex?: number; endIndex?: number } | undefined
    const startIndex = chapterRange?.startIndex ?? 0
    const endIndex = chapterRange?.endIndex ?? 0
    fileName =
      startIndex > 0
        ? startIndex === endIndex
          ? `第 ${startIndex} 章.json`
          : `第 ${startIndex}-${endIndex} 章.json`
        : `事实 ${files.length + 1}.json`
  }

  const data = {
    ...fact,
    sourceHash,
    updatedAt: new Date().toISOString(),
  }

  await fs.writeJson(path.join(factDir, fileName), data, { spaces: 2 })

  return data
}

export async function appendAgentLog({
  group,
  agentId,
  agentLabel,
  projectId,
  chapterId,
  chapterTitle,
  status,
  request,
  response,
  error,
  startedAt,
  endedAt,
}: {
  group: "chapterAnalyze" | "continuation"
  agentId: string
  agentLabel: string
  projectId?: string
  chapterId?: string
  chapterTitle?: string
  status: "success" | "error"
  request: unknown
  response?: unknown
  error?: unknown
  startedAt: string
  endedAt: string
}) {
  const root = projectId
    ? await getWorkspaceRoot()
    : path.join((await getWorkspaceState()).workspacePath, appDirName)
  const groupDir = group === "chapterAnalyze" ? "搜刮" : "续写"
  const logDir = path.join(root, "日志", groupDir)
  const baseName = [
    getChapterLogName(chapterTitle || chapterId || "章节"),
    getAgentLogName(agentLabel),
    status === "error" ? "失败" : "",
  ]
    .filter(Boolean)
    .join(" ")
  const filePath = await getAvailableLogPath(logDir, baseName)

  await fs.ensureDir(logDir)
  await fs.writeJson(
    filePath,
    {
      group,
      agentId,
      agentLabel,
      projectId,
      chapterId,
      chapterTitle,
      status,
      request,
      response,
      error: normalizeLogError(error),
      startedAt,
      endedAt,
      elapsedMs: new Date(endedAt).getTime() - new Date(startedAt).getTime(),
    },
    { spaces: 2 }
  )
}

function getProjectPath(projectDir: string) {
  return path.join(projectDir, projectFileName)
}

function sanitizeFileName(value: string) {
  return value.replace(/[\\/:*?"<>|]/g, "-").slice(0, 60) || "章节"
}

function getChapterLogName(value: string) {
  const text = value.trim()
  const match = text.match(/第\s*[^\s,，、：:]+?\s*章/)

  return match?.[0].replace(/\s+/g, " ") || text || "章节"
}

function getChapterSummaryLogName(chapter: {
  id?: string
  index?: number
  title?: string
}) {
  if (typeof chapter.index === "number" && chapter.index > 0) {
    return `第 ${chapter.index} 章`
  }

  return getChapterLogName(chapter.title || chapter.id || "章节")
}

function getChapterBatchSummaryLogName(
  chapters: Array<{ id?: string; index?: number; title?: string }>
) {
  const first = chapters[0]
  const last = chapters.at(-1)

  if (chapters.length > 1) {
    return `第 ${first?.index ?? "?"}-${last?.index ?? "?"} 章`
  }

  return getChapterSummaryLogName(first ?? {})
}

function getAgentLogName(value: string) {
  return value.replace(/\s*Agent\s*$/i, "").trim()
}

function summarizeAnalyzeLog(response: unknown) {
  const data = response as {
    note?: string
    memory?: Partial<Memory>
    chapterFact?: {
      batchIndex?: number
      chapterRange?: {
        startIndex?: number
        endIndex?: number
        startTitle?: string
        endTitle?: string
      }
      fact?: Record<string, unknown>
    }
    agents?: Array<{ id?: string; label?: string; elapsedMs?: number }>
  }
  const memory = data.memory
  const fact = data.chapterFact?.fact

  return {
    note: data.note,
    chapterFact: data.chapterFact
      ? {
          batchIndex: data.chapterFact.batchIndex,
          chapterRange: data.chapterFact.chapterRange,
          counts: {
            events: Array.isArray(fact?.events) ? fact!.events!.length : 0,
            timeline: Array.isArray(fact?.timeline)
              ? fact!.timeline!.length
              : 0,
            characters: Array.isArray(fact?.characters)
              ? fact!.characters!.length
              : 0,
            settings: Array.isArray(fact?.settings)
              ? fact!.settings!.length
              : 0,
            foreshadows: Array.isArray(fact?.foreshadows)
              ? fact!.foreshadows!.length
              : 0,
            goldenFinger: Array.isArray(fact?.goldenFinger)
              ? fact!.goldenFinger!.length
              : 0,
            worldbuilding: Array.isArray(fact?.worldbuilding)
              ? fact!.worldbuilding!.length
              : 0,
            constraints: Array.isArray(fact?.constraints)
              ? fact!.constraints!.length
              : 0,
            style: Array.isArray(fact?.style) ? fact!.style!.length : 0,
            warnings: Array.isArray(fact?.warnings)
              ? fact!.warnings!.length
              : 0,
          },
        }
      : undefined,
    memory: memory
      ? {
          summary: memory.summary ?? "",
          counts: {
            outline: memory.outline?.length ?? 0,
            characters: memory.characters?.length ?? 0,
            style: memory.style?.length ?? 0,
            timeline: memory.timeline?.length ?? 0,
            unresolved: memory.unresolved?.length ?? 0,
            goldenFinger: memory.goldenFinger?.length ?? 0,
            worldbuilding: memory.worldbuilding?.length ?? 0,
            constraints: memory.constraints?.length ?? 0,
          },
          highlights: {
            outline: memory.outline?.slice(0, 5) ?? [],
            characters: memory.characters?.slice(0, 5) ?? [],
            timeline: memory.timeline?.slice(0, 5) ?? [],
            unresolved: memory.unresolved?.slice(0, 5) ?? [],
            goldenFinger: memory.goldenFinger?.slice(0, 5) ?? [],
            worldbuilding: memory.worldbuilding?.slice(0, 5) ?? [],
            constraints: memory.constraints?.slice(0, 5) ?? [],
          },
          analyzedChapterIds: memory.analyzedChapterIds ?? [],
        }
      : undefined,
    agents: data.agents ?? [],
  }
}

async function getAvailableLogPath(logDir: string, baseName: string) {
  let index = 1
  let filePath = path.join(logDir, `${sanitizeFileName(baseName)}.json`)

  while (await fs.pathExists(filePath)) {
    index += 1
    filePath = path.join(
      logDir,
      `${sanitizeFileName(`${baseName} ${index}`)}.json`
    )
  }

  return filePath
}

function normalizeLogError(error: unknown) {
  if (!error) {
    return undefined
  }

  if (error instanceof Error) {
    const details = Object.fromEntries(
      Object.entries(error as unknown as Record<string, unknown>)
    )

    return {
      ...details,
      name: error.name,
      message: error.message,
      stack: error.stack,
    }
  }

  return error
}

type FileEntry = {
  name: string
  path: string
  isDirectory: boolean
  size?: number
}

export async function listLogFiles(): Promise<FileEntry[]> {
  const root = await getWorkspaceRoot()
  const logDir = path.join(root, "日志")

  if (!(await fs.pathExists(logDir))) {
    return []
  }

  const entries = await fs.readdir(logDir, { withFileTypes: true })
  const result: FileEntry[] = []

  for (const entry of entries) {
    if (entry.isDirectory()) {
      const subDir = path.join(logDir, entry.name)
      const subEntries = await fs.readdir(subDir, { withFileTypes: true })
      const files = await Promise.all(
        subEntries
          .filter(
            (subEntry) => subEntry.isFile() && subEntry.name.endsWith(".json")
          )
          .map(async (subEntry) => {
            const stats = await fs.stat(path.join(subDir, subEntry.name))
            return {
              name: subEntry.name,
              path: path.posix.join(entry.name, subEntry.name),
              isDirectory: false,
              size: stats.size,
            } satisfies FileEntry
          })
      )

      if (files.length > 0) {
        result.push({
          name: entry.name,
          path: entry.name,
          isDirectory: true,
        })
        result.push(...files)
      }
    }
  }

  return result
}

export async function listFactFiles(): Promise<FileEntry[]> {
  const root = await getWorkspaceRoot()
  const factDir = path.join(root, "事实")

  if (!(await fs.pathExists(factDir))) {
    return []
  }

  const entries = await fs.readdir(factDir, { withFileTypes: true })
  const files = await Promise.all(
    entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
      .map(async (entry) => {
        const stats = await fs.stat(path.join(factDir, entry.name))
        return {
          name: entry.name,
          path: entry.name,
          isDirectory: false,
          size: stats.size,
        } satisfies FileEntry
      })
  )

  return files.sort((a, b) => a.name.localeCompare(b.name))
}

type FactChapter = NovelProject["chapters"][number]

type StoredFact = {
  chapterIds?: string[]
  chapterRange?: {
    startIndex?: number
    endIndex?: number
    startTitle?: string
    endTitle?: string
  }
  sourceHash?: string
  extractorVersion?: number
  fact?: Record<string, unknown>
  updatedAt?: string
}

export async function getValidFactChapterIds(chapters: FactChapter[]) {
  const facts = selectValidFacts(chapters, await readStoredFacts())

  return Array.from(new Set(facts.flatMap((fact) => fact.chapterIds ?? [])))
}

export async function readMergedChapterFacts(chapters: FactChapter[]) {
  const validFacts = selectValidFacts(chapters, await readStoredFacts())
  const validIds = new Set(validFacts.flatMap((fact) => fact.chapterIds ?? []))
  if (validIds.size !== chapters.length) {
    throw new Error(
      `还有 ${chapters.length - validIds.size} 章没有有效事实，请先完成事实提取`
    )
  }

  const first = validFacts[0]
  const last = validFacts.at(-1)!
  return {
    chapterIds: chapters.map((chapter) => chapter.id),
    chapterRange: {
      startIndex: first.chapterRange?.startIndex ?? 0,
      endIndex: last.chapterRange?.endIndex ?? 0,
      startTitle: first.chapterRange?.startTitle ?? "",
      endTitle: last.chapterRange?.endTitle ?? "",
    },
    sourceHash: `merged-${validFacts.length}-${first.sourceHash ?? "start"}-${last.sourceHash ?? "end"}`,
    extractorVersion: Math.max(
      ...validFacts.map((item) => item.extractorVersion ?? 1)
    ),
    fact: {
      batches: validFacts.map((item) => ({
        chapterIds: item.chapterIds,
        chapterRange: item.chapterRange,
        fact: item.fact,
      })),
    },
  }
}

function selectValidFacts(chapters: FactChapter[], facts: StoredFact[]) {
  const chapterMap = new Map(chapters.map((chapter) => [chapter.id, chapter]))
  const coveredIds = new Set<string>()
  const selected = facts
    .filter((fact) => {
      const factChapters = (fact.chapterIds ?? []).flatMap((chapterId) => {
        const chapter = chapterMap.get(chapterId)
        return chapter ? [chapter] : []
      })
      return (
        factChapters.length === fact.chapterIds?.length &&
        fact.sourceHash === createChapterFactHash(factChapters) &&
        fact.extractorVersion === factExtractorVersion
      )
    })
    .sort((left, right) =>
      (right.updatedAt ?? "").localeCompare(left.updatedAt ?? "")
    )
    .filter((fact) => {
      const chapterIds = fact.chapterIds ?? []
      if (chapterIds.some((chapterId) => coveredIds.has(chapterId))) {
        return false
      }
      chapterIds.forEach((chapterId) => coveredIds.add(chapterId))
      return true
    })

  return selected.sort(
    (left, right) =>
      (left.chapterRange?.startIndex ?? 0) -
      (right.chapterRange?.startIndex ?? 0)
  )
}

async function readStoredFacts(): Promise<StoredFact[]> {
  const root = await getWorkspaceRoot()
  const factDir = path.join(root, "事实")
  if (!(await fs.pathExists(factDir))) {
    return []
  }

  const files = (await fs.readdir(factDir))
    .filter((file) => file.endsWith(".json"))
    .sort()
  const facts = await Promise.all(
    files.map(async (file) => {
      try {
        return (await fs.readJson(path.join(factDir, file))) as StoredFact
      } catch {
        return null
      }
    })
  )

  return facts.filter((fact): fact is StoredFact =>
    Boolean(fact?.chapterIds?.length && fact.chapterRange && fact.fact)
  )
}

export async function readJsonFile(filePath: string): Promise<unknown> {
  const root = await getWorkspaceRoot()
  const fullPath = path.join(root, filePath)

  if (!(await fs.pathExists(fullPath))) {
    throw new Error("File not found")
  }

  return fs.readJson(fullPath)
}
