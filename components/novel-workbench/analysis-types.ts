export type AnalysisActivity = {
  status: "idle" | "running" | "stopping" | "done"
  currentTitle: string
  currentChapterIndex: number
  startedAt: number
  chapterStartedAt: number
  inputTokens: number
  outputTokens: number
  runStats: AnalysisRunStats
  agents: AnalysisAgentStatus[]
  chapters: AnalysisChapterRun[]
  compactions: AnalysisCompactRun[]
  lastHighlights: string[]
  logName: string
}

export type AnalysisChapterRun = {
  id: string
  index: number
  title: string
  status: "pending" | "running" | "done" | "error" | "skipped"
  attempts: AnalysisChapterAttempt[]
}

export type AnalysisChapterAttempt = {
  id: string
  providerIds: string[]
  providerLabel: string
  status: "running" | "done" | "error"
  startedAt: number
  finishedAt: number
  elapsedMs: number
  message: string
}

export type AnalysisCompactRun = {
  id: string
  source: "auto" | "manual"
  afterChapterIndex: number
  afterChapterTitle: string
  analyzedCount: number
  status: "running" | "done" | "error"
  startedAt: number
  finishedAt: number
  elapsedMs: number
  message: string
}

export type AnalysisAgentStatus = {
  id: string
  label: string
  description: string
  status: "idle" | "running" | "done" | "error"
  startedAt: number
  finishedAt: number
  elapsedMs: number
  detail: string
  request?: unknown
  result?: unknown
  providerId?: string
  providerText?: string
  retryNextAt?: number
  retryProviderId?: string
  retryProviderName?: string
  retryAttempt?: number
  retryMax?: number
}

export type ChapterAgentKey =
  "plot" | "timeline" | "characters" | "setting" | "style"

export type ContinuationAgentKey =
  "continuePlan" | "continueDraft" | "continueReview" | "continueRevise"

export type RetryableAgentKey =
  ChapterAgentKey | ContinuationAgentKey | "memoryCompact" | "formatCleanup"

export type AnalysisRunStats = {
  count: number
  totalTokens: number
  totalMs: number
  maxTokens: number
  maxMs: number
}

export type AnalysisError = {
  chapterLabel: string
  message: string
  retryCount: number
  maxRetries: number
  nextRetryAt: number
  skipped: boolean
  autoRetryProviderName?: string
}
