import type {
  AnalysisChapterAttempt,
  AnalysisRunStats,
} from "@/components/novel-workbench/analysis-types"
import type { AiProvider } from "@/lib/app-settings"

export function formatDuration(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`
}

export function formatElapsed(startedAt: number, now: number) {
  return startedAt ? formatDuration(now - startedAt) : "--"
}

export function estimateTokens(value: unknown) {
  const text = typeof value === "string" ? value : JSON.stringify(value)
  return Math.max(0, Math.ceil((text?.length ?? 0) / 1.8))
}

export function addRunStat(
  stats: AnalysisRunStats,
  tokens: number,
  elapsedMs: number
): AnalysisRunStats {
  return {
    count: stats.count + 1,
    totalTokens: stats.totalTokens + tokens,
    totalMs: stats.totalMs + elapsedMs,
    maxTokens: Math.max(stats.maxTokens, tokens),
    maxMs: Math.max(stats.maxMs, elapsedMs),
  }
}

export function formatPercent(value: number) {
  return `${Math.max(0, Math.min(100, Math.round(value)))}%`
}

export function getProviderName(provider: AiProvider) {
  return provider.name || provider.model || provider.id
}

export function getAttemptStatusLabel(
  status: AnalysisChapterAttempt["status"]
) {
  if (status === "running") {
    return "运行中"
  }
  if (status === "done") {
    return "成功"
  }
  return "失败"
}
