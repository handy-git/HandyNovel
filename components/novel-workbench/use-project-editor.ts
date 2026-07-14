"use client"

import type { CharacterProfile, MemoryItem, NovelProject } from "@/lib/novel"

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
}: {
  project: NovelProject | null
  updateProject: (patch: Partial<NovelProject>) => void
  queueSave: (project: NovelProject) => void
}) {
  function updateAndQueueSave(patch: Partial<NovelProject>) {
    if (!project) {
      return
    }
    const next = { ...project, ...patch, updatedAt: new Date().toISOString() }
    updateProject(patch)
    queueSave(next)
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
    removeMemoryItem,
    updateMemoryItem,
    patchMemoryItem,
    updateCharacter,
  }
}
