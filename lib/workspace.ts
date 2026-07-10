import path from "node:path"

import fs from "fs-extra"

import { getWorkspaceState } from "@/lib/desktop-settings"
import {
  buildExportText,
  normalizeProject,
  type Memory,
  type NovelProject,
  type NovelProjectInput,
} from "@/lib/novel"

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

  await fs.ensureDir(logDir)
  await Promise.all(
    logChapters.map((chapter) =>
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

function getAgentLogName(value: string) {
  return value.replace(/\s*Agent\s*$/i, "").trim()
}

function summarizeAnalyzeLog(response: unknown) {
  const data = response as {
    note?: string
    memory?: Partial<Memory>
    agents?: Array<{ id?: string; label?: string; elapsedMs?: number }>
  }
  const memory = data.memory

  return {
    note: data.note,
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
