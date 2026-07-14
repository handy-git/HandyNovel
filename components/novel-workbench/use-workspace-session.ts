"use client"

import { useEffect, useState } from "react"
import { toast } from "sonner"

import { getWorkspaceName } from "@/components/novel-workbench/workspace-utils"
import type { WorkspaceCard } from "@/components/novel-workbench/workspace-panels"
import type { NovelProject } from "@/lib/novel"
import type { ProjectSummary } from "@/lib/workspace"

type WorkspaceState = {
  workspacePath: string
  knownWorkspacePaths: string[]
  knownWorkspaces?: WorkspaceCard[]
  locked: boolean
  source: "env" | "config" | "default"
}

type SessionDependencies = {
  resetProject: () => void
  setProjectSummaries: (projects: ProjectSummary[]) => void
  loadProjectSummaries: () => Promise<ProjectSummary[]>
  loadProject: (id: string, showToast?: boolean) => Promise<void>
  loadSettings: () => Promise<void>
  loadModelStats: () => Promise<void>
  loadWorkspaceSettings: () => Promise<void>
}

export function useWorkspaceSession(dependencies: SessionDependencies) {
  const [desktopApi, setDesktopApi] = useState<Window["novelDesktop"]>()
  const [workspaceState, setWorkspaceState] = useState<WorkspaceState | null>(
    null
  )
  const [hasEnteredWorkspace, setHasEnteredWorkspace] = useState(false)
  const [isChoosingWorkspace, setIsChoosingWorkspace] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => setDesktopApi(window.novelDesktop), 0)
    void fetch("/api/workspace")
      .then((response) => response.json())
      .then((data: WorkspaceState) => setWorkspaceState(data))
    return () => window.clearTimeout(timer)
  }, [])

  async function refreshWorkspace() {
    dependencies.resetProject()
    const projects = await dependencies.loadProjectSummaries()
    await Promise.all([
      dependencies.loadSettings(),
      dependencies.loadModelStats(),
      dependencies.loadWorkspaceSettings(),
    ])
    if (projects[0]) {
      await dependencies.loadProject(projects[0].id, false)
    }
    setHasEnteredWorkspace(true)
    return projects
  }

  async function enterWorkspace(workspacePath: string) {
    if (isChoosingWorkspace) {
      return
    }
    setIsChoosingWorkspace(true)
    try {
      if (workspaceState?.locked) {
        await refreshWorkspace()
        return
      }
      const response = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspacePath }),
      })
      if (!response.ok) {
        throw new Error("workspace update failed")
      }
      setWorkspaceState((await response.json()) as WorkspaceState)
      const projects = await refreshWorkspace()
      toast.success(projects[0] ? "项目已加载" : "工作目录已切换")
    } catch {
      toast.error("工作目录切换失败")
    } finally {
      setIsChoosingWorkspace(false)
    }
  }

  async function chooseWorkspace() {
    if (!desktopApi || workspaceState?.locked || isChoosingWorkspace) {
      return
    }
    setIsChoosingWorkspace(true)
    try {
      const workspacePath = await desktopApi.selectWorkspaceDir()
      if (workspacePath) {
        await enterWorkspace(workspacePath)
      }
    } finally {
      setIsChoosingWorkspace(false)
    }
  }

  async function removeWorkspaceCard(workspacePath: string) {
    if (isChoosingWorkspace) {
      return
    }
    setIsChoosingWorkspace(true)
    try {
      const response = await fetch("/api/workspace", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspacePath }),
      })
      if (!response.ok) {
        throw new Error("workspace remove failed")
      }
      setWorkspaceState((await response.json()) as WorkspaceState)
      if (workspaceState?.workspacePath === workspacePath) {
        setHasEnteredWorkspace(false)
        dependencies.resetProject()
        dependencies.setProjectSummaries([])
      }
      toast.success("工作区卡片已移除")
    } catch {
      toast.error("工作区移除失败")
    } finally {
      setIsChoosingWorkspace(false)
    }
  }

  function leaveWorkspace() {
    setHasEnteredWorkspace(false)
  }

  const workspaceReady =
    hasEnteredWorkspace &&
    Boolean(workspaceState) &&
    workspaceState?.source !== "default"
  const knownWorkspaces =
    workspaceState?.knownWorkspaces ??
    workspaceState?.knownWorkspacePaths.map((workspacePath) => ({
      workspacePath,
      title: getWorkspaceName(workspacePath),
    })) ??
    []

  return {
    desktopApi,
    workspaceState,
    workspaceReady,
    knownWorkspaces,
    isChoosingWorkspace,
    chooseWorkspace,
    enterWorkspace,
    removeWorkspaceCard,
    leaveWorkspace,
  }
}

export function useTxtImport({
  projectSummaries,
  desktopApi,
  workspacePath,
  workspaceReady,
  setProject,
  loadProjectSummaries,
  onImported,
}: {
  projectSummaries: ProjectSummary[]
  desktopApi?: Window["novelDesktop"]
  workspacePath?: string
  workspaceReady: boolean
  setProject: (project: NovelProject | null) => void
  loadProjectSummaries: () => Promise<ProjectSummary[]>
  onImported: () => void
}) {
  return async function importTxtFromWorkspace() {
    if (projectSummaries.length > 0) {
      toast("当前工作区已绑定 TXT")
      return
    }
    if (!desktopApi) {
      toast.error("请在桌面 App 中选择工作目录和 TXT")
      return
    }
    if (!workspaceReady || !workspacePath) {
      toast.error("请先选择工作目录")
      return
    }
    const txtPath = await desktopApi.selectTxtFile(workspacePath)
    if (!txtPath) {
      return
    }

    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ txtPath }),
      })
      if (!response.ok) {
        throw new Error("import failed")
      }
      const data = (await response.json()) as { project: NovelProject }
      setProject(data.project)
      onImported()
      await loadProjectSummaries()
      toast.success("TXT 已导入当前工作目录")
    } catch {
      toast.error("请选择当前工作目录内的 TXT")
    }
  }
}
