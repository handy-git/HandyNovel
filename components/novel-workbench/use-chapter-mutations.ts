"use client"

import { useState } from "react"
import { toast } from "sonner"

import type { WorkspaceSettings } from "@/lib/app-settings"
import type { NovelProject } from "@/lib/novel"

export function useChapterMutations({
  project,
  workspaceSettings,
  isWriting,
  isAnalyzing,
  updateProject,
  saveProject,
  onDeleted,
}: {
  project: NovelProject | null
  workspaceSettings: WorkspaceSettings
  isWriting: boolean
  isAnalyzing: boolean
  updateProject: (patch: Partial<NovelProject>) => void
  saveProject: (
    project: NovelProject,
    showToast?: boolean
  ) => Promise<NovelProject>
  onDeleted: (chapterIds: Set<string>) => void
}) {
  const [isUploading, setIsUploading] = useState(false)
  const [isDeletingChapters, setIsDeletingChapters] = useState(false)

  async function uploadChapters(chapterIds: string[]) {
    if (!project || isUploading) {
      return
    }
    const upload = workspaceSettings.upload
    if (!upload.url.trim() || !upload.apiKey.trim()) {
      toast.error("上传失败")
      return
    }
    const selectedIds = new Set(chapterIds)
    const chapters = project.chapters.filter((chapter) =>
      selectedIds.has(chapter.id)
    )
    if (chapters.length === 0) {
      toast.error("上传失败")
      return
    }

    setIsUploading(true)
    let currentProject = project
    let uploadedCount = 0
    try {
      for (const chapter of chapters) {
        const response = await fetch("/api/upload-chapter", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: upload.url.trim(),
            apiKey: upload.apiKey.trim(),
            title: chapter.title,
            content: chapter.content,
          }),
        })
        if (!response.ok) {
          const data = (await response.json().catch(() => null)) as {
            error?: string
          } | null
          throw new Error(data?.error || `${chapter.title} 上传失败`)
        }
        uploadedCount += 1
        currentProject = {
          ...currentProject,
          chapters: currentProject.chapters.map((item) =>
            item.id === chapter.id
              ? { ...item, uploadedAt: new Date().toISOString() }
              : item
          ),
        }
        updateProject({ chapters: currentProject.chapters })
      }
      if (uploadedCount > 0) {
        await saveProject(currentProject, false)
        toast.success("上传成功")
      }
    } catch {
      if (uploadedCount > 0) {
        await saveProject(currentProject, false)
      }
      toast.error("上传失败")
    } finally {
      setIsUploading(false)
    }
  }

  async function deleteChapters(chapterIds: string[]) {
    if (!project || isDeletingChapters || isWriting || isAnalyzing) {
      return
    }
    const deleteIds = new Set(chapterIds)
    const chapters = project.chapters.filter((chapter) =>
      deleteIds.has(chapter.id)
    )
    const remaining = project.chapters.filter(
      (chapter) => !deleteIds.has(chapter.id)
    )
    if (chapters.length === 0) {
      toast.warning("请选择要删除的章节")
      return
    }
    if (remaining.length === 0) {
      toast.error("至少保留一章")
      return
    }
    const confirmed = window.confirm(
      chapters.length === 1
        ? `确定删除「${chapters[0].title}」吗？`
        : `确定删除选中的 ${chapters.length} 章吗？`
    )
    if (!confirmed) {
      return
    }

    const firstDeletedIndex = project.chapters.findIndex((chapter) =>
      deleteIds.has(chapter.id)
    )
    const sourceIds = new Set(
      project.chapters
        .slice(0, project.sourceChapterCount ?? project.chapters.length)
        .map((chapter) => chapter.id)
    )
    const nextProject: NovelProject = {
      ...project,
      chapters: remaining,
      sourceChapterCount: remaining.filter((chapter) =>
        sourceIds.has(chapter.id)
      ).length,
      activeChapterId: deleteIds.has(project.activeChapterId)
        ? remaining[
            Math.min(Math.max(firstDeletedIndex, 0), remaining.length - 1)
          ]?.id || remaining[0].id
        : project.activeChapterId,
      memory: {
        ...project.memory,
        analyzedChapterIds: project.memory.analyzedChapterIds.filter(
          (chapterId) => !deleteIds.has(chapterId)
        ),
      },
      updatedAt: new Date().toISOString(),
    }

    setIsDeletingChapters(true)
    try {
      const saved = await saveProject(nextProject, false)
      if (saved !== nextProject) {
        onDeleted(deleteIds)
        toast.success(`已删除 ${chapters.length} 章`)
      }
    } finally {
      setIsDeletingChapters(false)
    }
  }

  return {
    isUploading,
    isDeletingChapters,
    uploadChapters,
    deleteChapters,
  }
}
