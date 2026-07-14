"use client"

import {
  useCallback,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react"
import { toast } from "sonner"

import {
  createEmptyRunStats,
  upsertAgentStatus,
} from "@/components/novel-workbench/analysis-agent-utils"
import type {
  AnalysisActivity,
  AnalysisAgentStatus,
} from "@/components/novel-workbench/analysis-types"
import { updateChapterContent, type NovelProject } from "@/lib/novel"
import { readResponseError, readResponseLines } from "@/lib/response-lines"

type Chapter = NovelProject["chapters"][number]

type FormattingControllerOptions = {
  project: NovelProject | null
  providerId: string
  isAnalyzing: boolean
  isWriting: boolean
  analysisAgentsRef: { current: AnalysisAgentStatus[] }
  setProject: (project: NovelProject | null) => void
  saveProject: (
    project: NovelProject,
    showToast?: boolean
  ) => Promise<NovelProject>
  setAnalysisProgress: Dispatch<SetStateAction<{ done: number; total: number }>>
  setAnalysisActivity: Dispatch<SetStateAction<AnalysisActivity>>
}

export function useFormattingController({
  project,
  providerId,
  isAnalyzing,
  isWriting,
  analysisAgentsRef,
  setProject,
  saveProject,
  setAnalysisProgress,
  setAnalysisActivity,
}: FormattingControllerOptions) {
  const [isFormatting, setIsFormatting] = useState(false)
  const [formatOriginalContents, setFormatOriginalContents] = useState<
    Record<string, string>
  >({})
  const [diffViewChapterId, setDiffViewChapterId] = useState<string | null>(
    null
  )

  const updateFormatAgent = useCallback(
    (agent: AnalysisAgentStatus, chapter?: Chapter) => {
      analysisAgentsRef.current = upsertAgentStatus(
        analysisAgentsRef.current,
        agent
      )
      setAnalysisActivity((activity) => ({
        ...activity,
        status: agent.status === "running" ? "running" : "done",
        agents: [...analysisAgentsRef.current],
        ...(chapter
          ? {
              currentTitle: chapter.title,
              currentChapterIndex: chapter.index,
              chapterStartedAt: Date.now(),
            }
          : {}),
      }))
    },
    [analysisAgentsRef, setAnalysisActivity]
  )

  const formatSingleChapterById = useCallback(
    async (chapterId: string) => {
      if (!project || isFormatting || isAnalyzing || isWriting) {
        return
      }

      const chapter = project.chapters.find((item) => item.id === chapterId)
      if (!chapter) {
        toast.error("未找到章节")
        return
      }

      setIsFormatting(true)
      analysisAgentsRef.current = []
      setAnalysisProgress({ done: 0, total: 1 })
      setAnalysisActivity(createFormatActivity())

      const startedAt = Date.now()
      updateFormatAgent(
        createFormatAgent(chapter.title, "running", startedAt),
        chapter
      )

      try {
        const originalContent = chapter.content
        const { content: formatted, request } = await requestFormattedChapter(
          chapter,
          providerId,
          (content) => {
            setProject(updateChapterContent(project, chapter.id, { content }))
          }
        )

        // 仅在整理成功后保留快照，避免失败的预览内容成为还原来源。
        setFormatOriginalContents((current) => ({
          ...current,
          [chapterId]: originalContent,
        }))
        const saved = await saveProject(
          updateChapterContent(project, chapter.id, { content: formatted }),
          false
        )
        setProject(saved)
        setAnalysisProgress({ done: 1, total: 1 })
        updateFormatAgent(
          createFormatAgent(
            "已完成",
            "done",
            startedAt,
            {
              chapterId,
              chapterTitle: chapter.title,
            },
            request
          )
        )
        toast.success(`已整理"${chapter.title}"格式`)
      } catch (error) {
        const message = error instanceof Error ? error.message : "格式整理失败"
        updateFormatAgent(createFormatAgent(message, "error", startedAt))
        toast.error(message)
      } finally {
        setIsFormatting(false)
      }
    },
    [
      analysisAgentsRef,
      isAnalyzing,
      isFormatting,
      isWriting,
      project,
      providerId,
      saveProject,
      setAnalysisActivity,
      setAnalysisProgress,
      setProject,
      updateFormatAgent,
    ]
  )

  const restoreChapterFormat = useCallback(
    (chapterId: string) => {
      if (!project) {
        return
      }

      const originalContent = formatOriginalContents[chapterId]
      if (!originalContent) {
        toast.error("没有可还原的原始内容")
        return
      }

      const chapter = project.chapters.find((item) => item.id === chapterId)
      if (!chapter) {
        return
      }

      void saveProject(
        updateChapterContent(project, chapterId, { content: originalContent })
      )
      setFormatOriginalContents((current) => {
        const next = { ...current }
        delete next[chapterId]
        return next
      })
      toast.success(`已还原"${chapter.title}"`)
    },
    [formatOriginalContents, project, saveProject]
  )

  return {
    isFormatting,
    formatOriginalContents,
    diffViewChapterId,
    setDiffViewChapterId,
    formatSingleChapterById,
    restoreChapterFormat,
  }
}

function createFormatActivity(): AnalysisActivity {
  const now = Date.now()
  return {
    status: "running",
    currentTitle: "整理格式",
    currentChapterIndex: 0,
    startedAt: now,
    chapterStartedAt: now,
    inputTokens: 0,
    outputTokens: 0,
    runStats: createEmptyRunStats(),
    agents: [],
    chapters: [],
    lastHighlights: [],
    logName: "",
  }
}

function createFormatAgent(
  detail: string,
  status: AnalysisAgentStatus["status"],
  startedAt: number,
  result?: unknown,
  request?: unknown
): AnalysisAgentStatus {
  const finishedAt = status === "running" ? 0 : Date.now()
  return {
    id: "formatCleanup",
    label: "格式整理",
    description: "整理章节格式",
    status,
    startedAt,
    finishedAt,
    elapsedMs: finishedAt ? finishedAt - startedAt : 0,
    detail,
    result,
    request,
  }
}

async function requestFormattedChapter(
  chapter: Chapter,
  providerId: string,
  onDelta: (content: string) => void
) {
  const response = await fetch("/api/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: "formatCleanup",
      chapter: {
        id: chapter.id,
        title: chapter.title,
        content: chapter.content,
      },
      providerOverrideId: providerId,
    }),
  })

  if (!response.ok) {
    throw new Error((await readResponseError(response)) || "格式整理失败")
  }
  if (!response.body) {
    throw new Error("empty stream")
  }

  let content = ""
  let request: unknown
  for await (const line of readResponseLines(response)) {
    let event: {
      type?: string
      content?: string
      error?: string
      request?: unknown
    }
    try {
      event = JSON.parse(line) as typeof event
    } catch {
      continue
    }

    if (event.type === "delta" && event.content) {
      content += event.content
      onDelta(content)
    } else if (event.type === "agentDone") {
      request = event.request
    } else if (event.type === "error") {
      throw new Error(event.error || "格式整理失败")
    }
  }

  if (!content.trim()) {
    throw new Error("格式整理返回空内容")
  }
  return { content, request }
}
