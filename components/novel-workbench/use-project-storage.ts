"use client"

import { useState } from "react"
import { toast } from "sonner"

import { useNovelStore } from "@/lib/novel-store"
import type { NovelProject } from "@/lib/novel"
import type { ProjectSummary } from "@/lib/workspace"

export function useProjectStorage({
  setProject,
  onProjectOpened,
}: {
  setProject: (project: NovelProject | null) => void
  onProjectOpened: () => void
}) {
  const [projectSummaries, setProjectSummaries] = useState<ProjectSummary[]>([])

  async function loadProjectSummaries() {
    const response = await fetch("/api/projects")
    const data = (await response.json()) as { projects?: ProjectSummary[] }
    const projects = data.projects ?? []
    setProjectSummaries(projects)
    return projects
  }

  async function loadProject(id: string, showToast = true) {
    const response = await fetch(`/api/projects/${id}`)
    if (!response.ok) {
      toast.error("项目加载失败")
      return
    }
    const data = (await response.json()) as { project: NovelProject }
    setProject(data.project)
    onProjectOpened()
    if (showToast) {
      toast.success("项目已加载")
    }
  }

  async function saveProject(
    next: NovelProject,
    showToast = true,
    throwOnError = false
  ) {
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      })
      if (!response.ok) {
        throw new Error("save failed")
      }
      const data = (await response.json()) as { project: NovelProject }
      const currentProject = useNovelStore.getState().project
      const activeChapterId =
        currentProject?.id === data.project.id &&
        data.project.chapters.some(
          (chapter) => chapter.id === currentProject.activeChapterId
        )
          ? currentProject.activeChapterId
          : data.project.activeChapterId
      const savedProject = { ...data.project, activeChapterId }
      setProject(savedProject)
      await loadProjectSummaries()
      if (showToast) {
        toast.success("已沉淀到工作区")
      }
      return savedProject
    } catch (error) {
      toast.error("保存到工作区失败")
      if (throwOnError) {
        throw error
      }
      return next
    }
  }

  return {
    projectSummaries,
    setProjectSummaries,
    loadProjectSummaries,
    loadProject,
    saveProject,
  }
}
