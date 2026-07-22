"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"

import { normalizeProject, type Draft, type NovelProject } from "@/lib/novel"

type NovelState = {
  project: NovelProject | null
  activeMemory: string
  setProject: (project: NovelProject | null) => void
  updateProject: (patch: Partial<NovelProject>) => void
  updateDraft: (draft: Draft) => void
  setActiveMemory: (activeMemory: string) => void
  resetProject: () => void
}

type ContinuationPreview = {
  chapter: NovelProject["chapters"][number]
  phase: "draft" | "revise" | "candidate" | "manual"
}

type ContinuationPreviewState = {
  preview: ContinuationPreview | null
  setPreview: (preview: ContinuationPreview | null) => void
}

export const useNovelStore = create<NovelState>()(
  persist(
    (set) => ({
      project: null,
      activeMemory: "outline",
      setProject: (project) =>
        set({ project: project ? normalizeProject(project) : null }),
      updateProject: (patch) =>
        set((state) => ({
          project: state.project
            ? normalizeProject({ ...state.project, ...patch })
            : null,
        })),
      updateDraft: (draft) =>
        set((state) => ({
          project: state.project ? { ...state.project, draft } : null,
        })),
      setActiveMemory: (activeMemory) => set({ activeMemory }),
      resetProject: () => set({ project: null, activeMemory: "outline" }),
    }),
    {
      name: "HandyNovel当前项目",
      partialize: (state) => ({
        project: state.project,
        activeMemory: state.activeMemory,
      }),
    }
  )
)

export const useContinuationPreviewStore = create<ContinuationPreviewState>()(
  (set) => ({
    preview: null,
    setPreview: (preview) => set({ preview }),
  })
)
