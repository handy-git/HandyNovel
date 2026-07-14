"use client"

import { useCallback, useState } from "react"
import { toast } from "sonner"

import {
  isSavedFactData,
  type SavedFactData,
} from "@/components/novel-workbench/chapter-analysis-utils"
import { isMemoryEmpty } from "@/components/novel-workbench/memory-utils"
import type { NovelProject } from "@/lib/novel"

export function useFactsAnalysis({
  project,
  busy,
  analyzeChapters,
}: {
  project: NovelProject | null
  busy: boolean
  analyzeChapters: (
    chapterIds?: string[],
    chapterFact?: SavedFactData,
    replaceMemory?: boolean
  ) => Promise<void>
}) {
  const [isLoadingFactsAnalysis, setIsLoadingFactsAnalysis] = useState(false)
  const analyzeAllFacts = useCallback(async () => {
    if (!project || !isMemoryEmpty(project.memory)) {
      toast.error("仅无记忆项目可以使用事实分析")
      return
    }
    if (busy) {
      toast.error("请等待当前 AI 任务完成")
      return
    }

    setIsLoadingFactsAnalysis(true)
    try {
      const response = await fetch("/api/facts?merged=1")
      const data = (await response.json()) as {
        data?: unknown
        error?: string
      }
      if (!response.ok || !isSavedFactData(data.data)) {
        throw new Error(data.error || "全部事实合并失败")
      }
      const factIds = new Set(data.data.chapterIds)
      const chapterIds = project.chapters
        .slice(0, project.sourceChapterCount)
        .filter((chapter) => factIds.has(chapter.id))
        .map((chapter) => chapter.id)
      if (chapterIds.length !== factIds.size) {
        throw new Error("部分事实对应的章节已不存在")
      }
      await analyzeChapters(chapterIds, { ...data.data, chapterIds }, true)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "事实分析失败")
    } finally {
      setIsLoadingFactsAnalysis(false)
    }
  }, [analyzeChapters, busy, project])

  return { isLoadingFactsAnalysis, analyzeAllFacts }
}
