"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import {
  createRevisionSession,
  getActiveRevision,
  getRevisionDiff,
  type ContinuationCandidate,
  type ContinuationRevisionSession,
} from "@/components/novel-workbench/continuation-revision"
import { requestManualRevision } from "@/components/novel-workbench/continuation-revision-request"
import {
  loadContinuationSession,
  persistContinuationSession,
  removeContinuationSession,
} from "@/components/novel-workbench/continuation-revision-storage"
import type { AppSettings, WorkspaceSettings } from "@/lib/app-settings"
import type { StoredContinuationSession } from "@/lib/continuation-session"
import {
  appendEmptyChapter,
  updateChapterContent,
  type NovelProject,
} from "@/lib/novel"
import { useContinuationPreviewStore } from "@/lib/novel-store"

type RecordModelStats = (
  providerIds: string[],
  status: "done" | "error",
  elapsedMs: number,
  message: string,
  tokens?: { inputTokens?: number; outputTokens?: number }
) => void

type RevisionOptions = {
  project: NovelProject | null
  settings: AppSettings
  workspaceSettings: WorkspaceSettings
  setProject: (project: NovelProject | null) => void
  saveProject: (
    project: NovelProject,
    showToast?: boolean,
    throwOnError?: boolean
  ) => Promise<NovelProject>
  recordModelStats: RecordModelStats
}

export function useContinuationRevision(options: RevisionOptions) {
  const [storedSession, setSession] =
    useState<ContinuationRevisionSession | null>(null)
  const session =
    storedSession?.projectId === options.project?.id ? storedSession : null
  const [diffOpen, setDiffOpen] = useState(false)
  const candidateRef = useRef<NovelProject | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const lastPreviewAtRef = useRef(0)
  const loadedProjectIdRef = useRef("")

  useEffect(() => () => abortRef.current?.abort(), [])
  useEffect(() => {
    const project = options.project
    if (!project) {
      loadedProjectIdRef.current = ""
      candidateRef.current = null
      return
    }
    if (loadedProjectIdRef.current === project.id) return
    loadedProjectIdRef.current = project.id
    let cancelled = false
    void loadContinuationSession()
      .then((stored) => {
        if (cancelled || !stored) return
        const restored = restoreStoredSession(project, stored)
        if (!restored) {
          if (stored.projectId === project.id) {
            toast.warning("检测到过期候选稿，未自动恢复")
          }
          return
        }
        candidateRef.current = restored.project
        setSession(restored.session)
        showRevisionPreview(restored.session)
        toast("已恢复未完成的续写候选稿")
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [options.project])

  const startRevision = useCallback((candidate: ContinuationCandidate) => {
    const next = createRevisionSession(candidate)
    candidateRef.current = candidate.project
    setSession(next)
    showRevisionPreview(next)
    persistSession(next)
  }, [])

  const stopRevision = useCallback(() => {
    abortRef.current?.abort()
  }, [])

  const submitRevision = useCallback(
    async (value: string) => {
      const instruction = value.trim()
      const current = session
      const project = options.project
      if (!instruction || !current || !project || current.status !== "ready") {
        return false
      }
      const active = getActiveRevision(current)
      if (!active) {
        return false
      }

      const controller = new AbortController()
      abortRef.current = controller
      setSession({ ...current, status: "revising", error: "" })
      try {
        const draft = await requestManualRevision({
          project,
          settings: options.settings,
          workspaceSettings: options.workspaceSettings,
          session: current,
          draft: active.chapter,
          instruction,
          signal: controller.signal,
          onProvider: (providerText) => {
            showRevisionPreview(current)
            setSession((value) => (value ? { ...value, providerText } : value))
          },
          onDelta: (raw) =>
            showStreamingPreview(active.chapter, raw, lastPreviewAtRef),
          recordModelStats: options.recordModelStats,
        })
        const next = addRevisionVersion(current, draft, instruction)
        candidateRef.current = updateChapterContent(
          candidateRef.current ?? project,
          current.chapterId,
          draft
        )
        setSession(next)
        showRevisionPreview(next)
        persistSession(next)
        toast.success(`第 ${next.versions.at(-1)?.version ?? 1} 版已生成`)
        return true
      } catch (error) {
        const stopped = controller.signal.aborted
        const message = stopped
          ? "人工修订已停止"
          : error instanceof Error
            ? error.message
            : "人工修订失败"
        setSession({
          ...current,
          status: "ready",
          error: stopped ? "" : message,
        })
        showRevisionPreview(current)
        if (!stopped) toast.error(message)
        return false
      } finally {
        if (abortRef.current === controller) abortRef.current = null
      }
    },
    [options, session]
  )

  const moveRevision = useCallback(
    (offset: number) => {
      if (!session || session.status !== "ready") return
      const activeVersionIndex = Math.min(
        session.versions.length - 1,
        Math.max(0, session.activeVersionIndex + offset)
      )
      if (activeVersionIndex === session.activeVersionIndex) return
      const next = { ...session, activeVersionIndex, error: "" }
      const active = getActiveRevision(next)
      if (active && candidateRef.current) {
        candidateRef.current = updateChapterContent(
          candidateRef.current,
          session.chapterId,
          active.chapter
        )
      }
      setSession(next)
      showRevisionPreview(next)
      persistSession(next)
    },
    [session]
  )

  const saveRevision = useCallback(async () => {
    if (!session || session.status !== "ready" || !candidateRef.current) return
    setSession({ ...session, status: "saving", error: "" })
    try {
      const saved = await options.saveProject(candidateRef.current, false, true)
      options.setProject(saved)
      candidateRef.current = null
      setSession(null)
      setDiffOpen(false)
      useContinuationPreviewStore.getState().setPreview(null)
      void removeContinuationSession().catch(() => undefined)
      toast.success("候选章节已保存")
    } catch {
      setSession({ ...session, status: "ready", error: "保存候选章节失败" })
    }
  }, [options, session])

  const discardRevision = useCallback(() => {
    abortRef.current?.abort()
    candidateRef.current = null
    setSession(null)
    setDiffOpen(false)
    useContinuationPreviewStore.getState().setPreview(null)
    void removeContinuationSession().catch(() => undefined)
    toast("已放弃候选稿")
  }, [])

  return {
    revisionSession: session,
    revisionDiff: session && diffOpen ? getRevisionDiff(session) : null,
    startRevision,
    submitRevision,
    stopRevision,
    restorePreviousRevision: () => moveRevision(-1),
    restoreNextRevision: () => moveRevision(1),
    openRevisionDiff: () => setDiffOpen(true),
    closeRevisionDiff: () => setDiffOpen(false),
    saveRevision,
    discardRevision,
  }
}

function restoreStoredSession(
  project: NovelProject,
  stored: StoredContinuationSession
) {
  if (
    stored.projectId !== project.id ||
    stored.baseUpdatedAt !== project.updatedAt
  ) {
    return null
  }
  const active = stored.versions[stored.activeVersionIndex]
  if (!active) return null
  const candidate = appendEmptyChapter(project, active.chapter.title)
  if (candidate.chapters.at(-1)?.id !== stored.chapterId) return null
  const session: ContinuationRevisionSession = {
    projectId: stored.projectId,
    baseUpdatedAt: stored.baseUpdatedAt,
    chapterId: stored.chapterId,
    plan: stored.plan,
    review: stored.review,
    versions: stored.versions,
    activeVersionIndex: stored.activeVersionIndex,
    status: "ready",
    providerText: "",
    error: "",
  }
  return {
    session,
    project: updateChapterContent(candidate, stored.chapterId, active.chapter),
  }
}

function persistSession(session: ContinuationRevisionSession) {
  void persistContinuationSession(session).catch(() =>
    toast.warning("候选稿暂存失败，关闭应用后可能无法恢复")
  )
}

function addRevisionVersion(
  session: ContinuationRevisionSession,
  draft: { title: string; content: string },
  instruction: string
) {
  const active = getActiveRevision(session)
  if (!active) return session
  const projectChapter = active.chapter
  const versions = session.versions.slice(0, session.activeVersionIndex + 1)
  const nextVersions = [
    ...versions,
    {
      version: (versions.at(-1)?.version ?? 0) + 1,
      instruction,
      chapter: {
        ...projectChapter,
        ...draft,
        wordCount: draft.content.replace(/\s/g, "").length,
      },
      createdAt: new Date().toISOString(),
    },
  ].slice(-10)
  return {
    ...session,
    versions: nextVersions,
    activeVersionIndex: nextVersions.length - 1,
    status: "ready" as const,
    error: "",
  }
}

function showRevisionPreview(session: ContinuationRevisionSession) {
  const active = getActiveRevision(session)
  if (!active) return
  useContinuationPreviewStore.getState().setPreview({
    chapter: active.chapter,
    phase: active.version === 1 ? "candidate" : "manual",
  })
}

function showStreamingPreview(
  chapter: NovelProject["chapters"][number],
  raw: string,
  lastPreviewAtRef: { current: number }
) {
  const now = Date.now()
  if (now - lastPreviewAtRef.current < 50) return
  lastPreviewAtRef.current = now
  const trimmed = raw.trim()
  const [firstLine = chapter.title, ...rest] = trimmed.split("\n")
  const content = rest.join("\n").trim() || trimmed
  useContinuationPreviewStore.getState().setPreview({
    chapter: {
      ...chapter,
      title: firstLine.replace(/^#+\s*/, "").trim() || chapter.title,
      content,
      wordCount: content.replace(/\s/g, "").length,
    },
    phase: "manual",
  })
}
