"use client"

import { useCallback, useState } from "react"
import { toast } from "sonner"

import {
  isSavedFactData,
  type SavedFactData,
} from "@/components/novel-workbench/chapter-analysis-utils"
import type { NovelProject } from "@/lib/novel"

export function useFactsAnalysis({
  project,
  busy,
  analyzeFacts,
}: {
  project: NovelProject | null
  busy: boolean
  analyzeFacts: (
    chapterIds: string[],
    chapterFact: SavedFactData
  ) => Promise<void>
}) {
  const [isLoadingFactsAnalysis, setIsLoadingFactsAnalysis] = useState(false)
  const analyzeAllFacts = useCallback(async () => {
    if (!project) {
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
      await analyzeFacts(chapterIds, { ...data.data, chapterIds })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "事实分析失败")
    } finally {
      setIsLoadingFactsAnalysis(false)
    }
  }, [analyzeFacts, busy, project])

  return { isLoadingFactsAnalysis, analyzeAllFacts }
}
