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
const projectsDirName = "项目"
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
  await fs.ensureDir(path.join(projectDir, "技能"))
  await fs.ensureDir(path.join(projectDir, "日志"))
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
  await writeSkillFiles(projectDir, savedProject)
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

  return path.join(state.workspacePath, appDirName, projectsDirName)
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

async function writeSkillFiles(projectDir: string, project: NovelProject) {
  const skillDir = path.join(projectDir, "技能")
  await fs.writeFile(
    path.join(skillDir, "风格技能.md"),
    [
      `# ${project.name} 风格技能`,
      "",
      "续写时遵守以下文本特征：",
      ...project.memory.style.map((item) => `- ${item.text}`),
      "",
      "约束：只延续当前项目风格，不声称模仿现实作者。",
    ].join("\n"),
    "utf8"
  )
  await fs.writeFile(
    path.join(skillDir, "角色技能.md"),
    [
      `# ${project.name} 角色技能`,
      "",
      "续写时保持以下角色状态和关系：",
      ...project.memory.characters.map(
        (item) => `- ${item.name}：${item.summary || item.role}`
      ),
    ].join("\n"),
    "utf8"
  )
  await fs.writeFile(
    path.join(skillDir, "剧情技能.md"),
    [
      `# ${project.name} 剧情技能`,
      "",
      "主线大纲：",
      ...project.memory.outline.map((item) => `- ${item.text}`),
      "",
      "未解伏笔：",
      ...project.memory.unresolved.map((item) => `- ${item.text}`),
      "",
      "金手指与限制：",
      ...project.memory.goldenFinger.map((item) => `- ${item.text}`),
      ...project.memory.constraints.map((item) => `- ${item.text}`),
    ].join("\n"),
    "utf8"
  )
}

export async function appendAnalyzeLog({
  projectId,
  chapterId,
  chapterTitle,
  request,
  response,
}: {
  projectId?: string
  chapterId?: string
  chapterTitle?: string
  request: unknown
  response: unknown
}) {
  const root = projectId
    ? await getWorkspaceRoot()
    : path.join((await getWorkspaceState()).workspacePath, appDirName)
  const logDir = path.join(root, "日志")
  const fileName = `${sanitizeFileName(chapterId || "章节")}.json`

  await fs.ensureDir(logDir)
  await fs.writeJson(
    path.join(logDir, fileName),
    {
      chapterId,
      chapterTitle,
      request,
      response,
      createdAt: new Date().toISOString(),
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
