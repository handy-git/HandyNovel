"use client"

import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import {
  updateChapterContent,
  type CharacterProfile,
  type MemoryItem,
  type NovelProject,
} from "@/lib/novel"
import { useNovelStore } from "@/lib/novel-store"

export type MemoryItemKey =
  | "outline"
  | "style"
  | "timeline"
  | "unresolved"
  | "goldenFinger"
  | "worldbuilding"
  | "constraints"

export function useProjectEditor({
  project,
  updateProject,
  queueSave,
  saveProject,
  cancelQueuedSave,
}: {
  project: NovelProject | null
  updateProject: (patch: Partial<NovelProject>) => void
  queueSave: (project: NovelProject) => void
  saveProject: (project: NovelProject) => Promise<NovelProject>
  cancelQueuedSave: () => void
}) {
  const [chapterDrafts, setChapterDrafts] = useState<Record<string, string>>({})
  const [isSavingDrafts, setIsSavingDrafts] = useState(false)
  const draftsRef = useRef(chapterDrafts)
  const hasUnsavedDrafts = Object.keys(chapterDrafts).length > 0

  useEffect(() => {
    if (!hasUnsavedDrafts) {
      return
    }
    const preventUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", preventUnload)
    return () => window.removeEventListener("beforeunload", preventUnload)
  }, [hasUnsavedDrafts])

  function updateAndQueueSave(patch: Partial<NovelProject>) {
    if (!project) {
      return
    }
    const next = { ...project, ...patch, updatedAt: new Date().toISOString() }
    updateProject(patch)
    queueSave(next)
  }

  function setChapterDraft(chapterId: string, content: string) {
    const currentProject = useNovelStore.getState().project
    const original = currentProject?.chapters.find(
      (chapter) => chapter.id === chapterId
    )?.content
    const next = { ...draftsRef.current }
    if (content === original) {
      delete next[chapterId]
    } else {
      next[chapterId] = content
    }
    draftsRef.current = next
    setChapterDrafts(next)
  }

  async function saveDrafts(chapterIds?: string[]) {
    const currentProject = useNovelStore.getState().project
    const sourceEntries = Object.entries(draftsRef.current)
    const entries = chapterIds
      ? sourceEntries.filter(([chapterId]) => chapterIds.includes(chapterId))
      : sourceEntries
    if (entries.length === 0) {
      return true
    }
    if (!currentProject) {
      return false
    }

    const chapterIdSet = new Set(currentProject.chapters.map(({ id }) => id))
    const validEntries = entries.filter(([chapterId]) =>
      chapterIdSet.has(chapterId)
    )
    if (validEntries.length === 0) {
      const remaining = { ...draftsRef.current }
      entries.forEach(([chapterId]) => delete remaining[chapterId])
      draftsRef.current = remaining
      setChapterDrafts(remaining)
      return true
    }

    setIsSavingDrafts(true)
    cancelQueuedSave()
    const next = validEntries.reduce(
      (current, [chapterId, content]) =>
        updateChapterContent(current, chapterId, { content }),
      { ...currentProject, updatedAt: new Date().toISOString() }
    )
    try {
      await saveProject(next)
      const remaining = { ...draftsRef.current }
      validEntries.forEach(([chapterId, content]) => {
        if (remaining[chapterId] === content) {
          delete remaining[chapterId]
        }
      })
      draftsRef.current = remaining
      setChapterDrafts(remaining)
      toast.success(validEntries.length === 1 ? "正文已保存" : "正文草稿已保存")
      return true
    } catch {
      queueSave(currentProject)
      return false
    } finally {
      setIsSavingDrafts(false)
    }
  }

  function saveChapterDraft(chapterId: string) {
    return saveDrafts([chapterId])
  }

  function saveAllDrafts() {
    return saveDrafts()
  }

  function removeMemoryItem(key: MemoryItemKey, index: number) {
    if (!project) {
      return
    }
    updateAndQueueSave({
      memory: {
        ...project.memory,
        [key]: project.memory[key].filter(
          (_, itemIndex) => itemIndex !== index
        ),
      },
    })
  }

  function updateMemoryItem(key: MemoryItemKey, index: number, value: string) {
    patchMemoryItem(key, index, { text: value })
  }

  function patchMemoryItem(
    key: MemoryItemKey,
    index: number,
    patch: Partial<MemoryItem>
  ) {
    if (!project) {
      return
    }
    updateAndQueueSave({
      memory: {
        ...project.memory,
        [key]: project.memory[key].map((item, itemIndex) =>
          itemIndex === index ? { ...item, ...patch } : item
        ),
      },
    })
  }

  function updateCharacter(
    characterId: string,
    patch: Partial<CharacterProfile>
  ) {
    if (!project) {
      return
    }
    updateAndQueueSave({
      memory: {
        ...project.memory,
        characters: project.memory.characters.map((character) =>
          character.id === characterId ? { ...character, ...patch } : character
        ),
      },
    })
  }

  return {
    chapterDrafts,
    isSavingDrafts,
    setChapterDraft,
    saveChapterDraft,
    saveAllDrafts,
    removeMemoryItem,
    updateMemoryItem,
    patchMemoryItem,
    updateCharacter,
  }
}
