import type { AnalysisChapterAttempt } from "@/components/novel-workbench/analysis-types"
import type { ChapterAnalysisContext } from "@/components/novel-workbench/chapter-analysis-context"
import { createChapterRun } from "@/components/novel-workbench/chapter-analysis-utils"
import type { NovelProject } from "@/lib/novel"

export function startChapterBatchAttempt(
  context: ChapterAnalysisContext,
  chapters: NovelProject["chapters"],
  providerIds: string[],
  providerLabel: string
) {
  const attemptId = `batch-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}`
  const attempt: AnalysisChapterAttempt = {
    id: attemptId,
    providerIds,
    providerLabel,
    status: "running",
    startedAt: Date.now(),
    finishedAt: 0,
    elapsedMs: 0,
    message: "运行中",
  }
  const chapterIds = new Set(chapters.map((chapter) => chapter.id))

  context.setAnalysisActivity((activity) => {
    const existingIds = new Set(activity.chapters.map((item) => item.id))
    const nextChapters = [
      ...activity.chapters,
      ...chapters
        .filter((chapter) => !existingIds.has(chapter.id))
        .map((chapter) => createChapterRun(chapter)),
    ]
    return {
      ...activity,
      chapters: nextChapters.map((chapter) =>
        chapterIds.has(chapter.id)
          ? {
              ...chapter,
              status: "running",
              attempts: [...chapter.attempts, attempt],
            }
          : chapter
      ),
    }
  })
  return attemptId
}

export function finishChapterBatchAttempt(
  context: ChapterAnalysisContext,
  chapterIds: string[],
  attemptId: string,
  status: "done" | "error",
  message: string
) {
  const finishedAt = Date.now()
  const targetIds = new Set(chapterIds)
  context.setAnalysisActivity((activity) => ({
    ...activity,
    chapters: activity.chapters.map((chapter) =>
      targetIds.has(chapter.id)
        ? {
            ...chapter,
            status,
            attempts: chapter.attempts.map((attempt) =>
              attempt.id === attemptId
                ? {
                    ...attempt,
                    status,
                    finishedAt,
                    elapsedMs: finishedAt - attempt.startedAt,
                    message,
                  }
                : attempt
            ),
          }
        : chapter
    ),
  }))
}

export function markChapterBatchSkipped(
  context: ChapterAnalysisContext,
  chapterIds: string[]
) {
  const targetIds = new Set(chapterIds)
  context.setAnalysisActivity((activity) => ({
    ...activity,
    chapters: activity.chapters.map((chapter) =>
      targetIds.has(chapter.id) ? { ...chapter, status: "skipped" } : chapter
    ),
  }))
}
