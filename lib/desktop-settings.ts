import path from "node:path"

import fs from "fs-extra"

export type WorkspaceState = {
  workspacePath: string
  knownWorkspacePaths: string[]
  knownWorkspaces: WorkspaceCard[]
  locked: boolean
  source: "env" | "config" | "default"
}

export type WorkspaceCard = {
  workspacePath: string
  title: string
  sourceName?: string
}

type DesktopConfig = {
  workspacePath?: string
  workspacePaths?: string[]
}

const configFileName = "workspace.json"

export async function getWorkspaceState(): Promise<WorkspaceState> {
  if (process.env.NOVEL_WORKSPACE_DIR) {
    const workspacePath = path.resolve(process.env.NOVEL_WORKSPACE_DIR)
    return {
      workspacePath,
      knownWorkspacePaths: [workspacePath],
      knownWorkspaces: await buildWorkspaceCards([workspacePath]),
      locked: true,
      source: "env",
    }
  }

  const config = await readDesktopConfig()
  const knownWorkspacePaths = normalizeWorkspacePaths(config)
  if (config.workspacePath) {
    const workspacePath = path.resolve(config.workspacePath)
    return {
      workspacePath,
      knownWorkspacePaths,
      knownWorkspaces: await buildWorkspaceCards(knownWorkspacePaths),
      locked: false,
      source: "config",
    }
  }

  return {
    workspacePath: "",
    knownWorkspacePaths,
    knownWorkspaces: await buildWorkspaceCards(knownWorkspacePaths),
    locked: false,
    source: "default",
  }
}

export async function setWorkspacePath(workspacePath: string) {
  if (process.env.NOVEL_WORKSPACE_DIR) {
    throw new Error("NOVEL_WORKSPACE_DIR is locked by environment")
  }

  const resolvedPath = path.resolve(workspacePath)
  const config = await readDesktopConfig()
  const workspacePaths = [
    resolvedPath,
    ...normalizeWorkspacePaths(config).filter((item) => item !== resolvedPath),
  ]

  await fs.ensureDir(resolvedPath)
  await fs.ensureDir(getConfigDir())
  await fs.writeJson(
    getConfigPath(),
    { workspacePath: resolvedPath, workspacePaths } satisfies DesktopConfig,
    { spaces: 2 }
  )

  return getWorkspaceState()
}

export async function removeWorkspacePath(workspacePath: string) {
  if (process.env.NOVEL_WORKSPACE_DIR) {
    throw new Error("NOVEL_WORKSPACE_DIR is locked by environment")
  }

  const resolvedPath = path.resolve(workspacePath)
  const config = await readDesktopConfig()
  const workspacePaths = normalizeWorkspacePaths(config).filter(
    (item) => item !== resolvedPath
  )
  const nextWorkspacePath =
    config.workspacePath && path.resolve(config.workspacePath) !== resolvedPath
      ? path.resolve(config.workspacePath)
      : workspacePaths[0]

  await fs.ensureDir(getConfigDir())
  await fs.writeJson(
    getConfigPath(),
    { workspacePath: nextWorkspacePath, workspacePaths } satisfies DesktopConfig,
    { spaces: 2 }
  )

  return getWorkspaceState()
}

function normalizeWorkspacePaths(config: DesktopConfig) {
  return Array.from(
    new Set(
      [config.workspacePath, ...(config.workspacePaths ?? [])]
        .filter((item): item is string => Boolean(item))
        .map((item) => path.resolve(item))
    )
  )
}

async function buildWorkspaceCards(
  workspacePaths: string[]
): Promise<WorkspaceCard[]> {
  return Promise.all(
    workspacePaths.map(async (workspacePath) => {
      const projectPath = path.join(
        workspacePath,
        "HandyNovel",
        "项目",
        "项目.json"
      )
      if (!(await fs.pathExists(projectPath))) {
        return {
          workspacePath,
          title: getWorkspaceName(workspacePath),
        }
      }

      try {
        const project = (await fs.readJson(projectPath)) as {
          name?: string
          sourceName?: string
        }
        const sourceName = project.sourceName || ""
        return {
          workspacePath,
          title: sourceName
            ? sourceName.replace(/\.[^.]+$/, "")
            : project.name || getWorkspaceName(workspacePath),
          sourceName: sourceName || undefined,
        }
      } catch {
        return {
          workspacePath,
          title: getWorkspaceName(workspacePath),
        }
      }
    })
  )
}

function getWorkspaceName(workspacePath: string) {
  return path.basename(workspacePath) || workspacePath
}

function getConfigDir() {
  return (
    process.env.NOVEL_CONFIG_DIR ??
    path.join(/*turbopackIgnore: true*/ process.cwd(), ".handy-novel")
  )
}

function getConfigPath() {
  return path.join(getConfigDir(), configFileName)
}

async function readDesktopConfig(): Promise<DesktopConfig> {
  const configPath = getConfigPath()
  if (!(await fs.pathExists(configPath))) {
    return {}
  }

  try {
    return (await fs.readJson(configPath)) as DesktopConfig
  } catch {
    return {}
  }
}
