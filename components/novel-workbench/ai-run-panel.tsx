"use client"

import { useEffect, useRef, useState } from "react"
import {
  CheckCircle2Icon,
  ChevronDownIcon,
  ChevronRightIcon,
  Loader2Icon,
  PenLineIcon,
} from "lucide-react"

import { AgentProgressList } from "@/components/novel-workbench/agent-progress-list"
import {
  formatDuration,
  formatElapsed,
  getAttemptStatusLabel,
} from "@/components/novel-workbench/analysis-format"
import type {
  AnalysisActivity,
  AnalysisChapterRun,
  AnalysisError,
} from "@/components/novel-workbench/analysis-types"
import { MetricItem } from "@/components/novel-workbench/metric-item"
import { useCloseOnOutsideClick } from "@/components/novel-workbench/use-close-on-outside-click"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { ScrollArea } from "@/components/ui/scroll-area"
import type { AiProvider, SceneKey, WebDAVSyncState } from "@/lib/app-settings"
import type { ModelAnalysisStat } from "@/lib/model-stats"
import { cn } from "@/lib/utils"

type AiRunPanelProps = {
  isAnalyzing: boolean
  isGeneratingContinuation: boolean
  revisionStatus?: "ready" | "revising" | "saving"
  isFormatting: boolean
  progress: { done: number; total: number }
  activity: AnalysisActivity
  error: AnalysisError | null
  modelStats: Record<string, ModelAnalysisStat>
  processedCount: number
  pendingCount: number
  providers: AiProvider[]
  sceneProviderIds: Record<SceneKey, string>
  onRetryAgent: (agentId: string, providerId?: string) => void
  webDAVEnabled: boolean
  syncState?: WebDAVSyncState
  formatOriginalContents?: Record<string, string>
  onRestoreFormat?: (chapterId: string) => void
  onShowDiff?: (chapterId: string) => void
}

export function AiRunPanel({
  isAnalyzing,
  isGeneratingContinuation,
  revisionStatus,
  isFormatting,
  progress,
  activity,
  error,
  modelStats,
  processedCount,
  pendingCount,
  providers,
  sceneProviderIds,
  onRetryAgent,
  webDAVEnabled,
  syncState,
  formatOriginalContents,
  onRestoreFormat,
  onShowDiff,
}: AiRunPanelProps) {
  const [now, setNow] = useState(() => Date.now())
  const active =
    isAnalyzing ||
    isGeneratingContinuation ||
    revisionStatus === "revising" ||
    revisionStatus === "saving" ||
    isFormatting ||
    Boolean(error?.nextRetryAt)
  const percent = progress.total
    ? Math.round((progress.done / progress.total) * 100)
    : 0
  const hasRun =
    activity.status !== "idle" ||
    activity.chapters.length > 0 ||
    activity.agents.length > 0
  const statusLabel =
    revisionStatus === "ready"
      ? "等待确认"
      : revisionStatus === "revising"
        ? "人工修订"
        : revisionStatus === "saving"
          ? "保存中"
          : isFormatting
            ? "整理中"
            : isGeneratingContinuation
              ? "续写中"
              : isAnalyzing
                ? "处理中"
                : activity.status === "paused"
                  ? "已暂停"
                  : activity.status === "done"
                    ? "已完成"
                    : "待命"
  const currentChapterLabel = activity.currentChapterIndex
    ? `第 ${activity.currentChapterIndex} 章`
    : `已提取 ${processedCount} 章事实`
  const chapterActivityKey = JSON.stringify([
    activity.chapters.map((chapter) => [
      chapter.id,
      chapter.status,
      chapter.attempts.length,
      chapter.attempts.at(-1)?.status ?? "",
    ]),
  ])
  const agentActivityKey = JSON.stringify(
    activity.agents.map((agent) => [
      agent.id,
      agent.status,
      agent.startedAt,
      agent.finishedAt,
      agent.elapsedMs,
    ])
  )

  useEffect(() => {
    if (!active) {
      return
    }
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [active])

  return (
    <Card className="overflow-visible">
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-sm">
              {active ? (
                <Loader2Icon
                  className="motion-safe:animate-spin"
                  data-icon="inline-start"
                />
              ) : (
                <PenLineIcon data-icon="inline-start" />
              )}
              AI 运行面板
            </CardTitle>
            <CardDescription className="truncate">
              {currentChapterLabel}
            </CardDescription>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <ChapterRunSummary
              key={chapterActivityKey}
              chapters={activity.chapters}
            />
            <Badge variant={active ? "default" : "secondary"}>
              {statusLabel}
            </Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-4">
          {hasRun ? (
            <>
              <RunProgress
                progress={progress}
                processedCount={processedCount}
                pendingCount={pendingCount}
                percent={percent}
              />
              <RunMetrics activity={activity} now={now} />
              <AgentProgressList
                key={agentActivityKey}
                agents={activity.agents}
                modelStats={modelStats}
                now={now}
                providers={providers}
                sceneProviderIds={sceneProviderIds}
                onRetryAgent={onRetryAgent}
                syncEnabled={webDAVEnabled}
                syncWaiting={
                  webDAVEnabled &&
                  isAnalyzing &&
                  activity.status !== "done" &&
                  syncState?.lastSyncStatus !== "syncing"
                }
                syncState={webDAVEnabled ? syncState : undefined}
                formatOriginalContents={formatOriginalContents}
                onRestoreFormat={onRestoreFormat}
                onShowDiff={onShowDiff}
              />
              <AnalysisErrorPanel error={error} />
            </>
          ) : (
            <IdleHint pendingCount={pendingCount} />
          )}
        </div>
      </CardContent>
    </Card>
  )
}

function IdleHint({ pendingCount }: { pendingCount: number }) {
  return (
    <p className="text-sm leading-6 text-muted-foreground">
      {pendingCount > 0
        ? `还有 ${pendingCount} 章未提取事实。运行后这里会显示进度、耗时和 token 消耗`
        : "事实已全部提取。续写或重新分析时，这里会显示进度、耗时和 token 消耗"}
    </p>
  )
}

function RunProgress({
  progress,
  processedCount,
  pendingCount,
  percent,
}: {
  progress: { done: number; total: number }
  processedCount: number
  pendingCount: number
  percent: number
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span>
          {progress.total
            ? `${progress.done} / ${progress.total} 章`
            : `已提取 ${processedCount} 章`}
        </span>
        <span>
          {progress.total ? `${percent}%` : `待提取 ${pendingCount} 章`}
        </span>
      </div>
      <Progress value={percent} />
    </div>
  )
}

function RunMetrics({
  activity,
  now,
}: {
  activity: AnalysisActivity
  now: number
}) {
  const averageTokens = activity.runStats.count
    ? Math.round(activity.runStats.totalTokens / activity.runStats.count)
    : 0
  const averageMs = activity.runStats.count
    ? Math.round(activity.runStats.totalMs / activity.runStats.count)
    : 0
  const metrics = [
    ["输入 token", activity.inputTokens.toLocaleString()],
    ["输出 token", activity.outputTokens.toLocaleString()],
    ["本章耗时", formatElapsed(activity.chapterStartedAt, now)],
    ["累计耗时", formatElapsed(activity.startedAt, now)],
    ["平均 token", averageTokens ? averageTokens.toLocaleString() : "--"],
    ["平均耗时", averageMs ? formatDuration(averageMs) : "--"],
    [
      "最高 token",
      activity.runStats.maxTokens
        ? activity.runStats.maxTokens.toLocaleString()
        : "--",
    ],
    [
      "最高耗时",
      activity.runStats.maxMs ? formatDuration(activity.runStats.maxMs) : "--",
    ],
  ]

  return (
    <div className="grid grid-cols-4 gap-x-4 gap-y-3 border-t pt-4">
      {metrics.map(([label, value]) => (
        <MetricItem key={label} label={label} value={value} />
      ))}
    </div>
  )
}

function AnalysisErrorPanel({ error }: { error: AnalysisError | null }) {
  if (!error) {
    return null
  }
  return (
    <Alert variant={error.skipped ? "default" : "destructive"}>
      <AlertTitle>
        {error.skipped
          ? "本章已跳过"
          : `分析失败 ${error.retryCount}/${error.maxRetries}`}
      </AlertTitle>
      <AlertDescription className="flex flex-col gap-3">
        <span>
          {error.chapterLabel}：{error.message}
        </span>
      </AlertDescription>
    </Alert>
  )
}

type RunFilter = "all" | "done" | "failed" | "running"

function ChapterRunSummary({ chapters }: { chapters: AnalysisChapterRun[] }) {
  const [open, setOpen] = useState(false)
  const [side, setSide] = useState<"top" | "bottom">("bottom")
  const [openChapterId, setOpenChapterId] = useState("")
  const [filter, setFilter] = useState<RunFilter>("all")
  const rootRef = useRef<HTMLDivElement | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const stats = getChapterRunStats(chapters)

  useCloseOnOutsideClick(open, rootRef, () => setOpen(false))

  function toggleOpen() {
    const rect = buttonRef.current?.getBoundingClientRect()
    if (rect) {
      const spaceBelow = window.innerHeight - rect.bottom
      setSide(spaceBelow < 360 && rect.top > spaceBelow ? "top" : "bottom")
    }
    setOpen((current) => !current)
  }

  if (chapters.length === 0) {
    return null
  }

  return (
    <div ref={rootRef} className="relative">
      <Button ref={buttonRef} variant="outline" size="sm" onClick={toggleOpen}>
        <CheckCircle2Icon />
        成功 {stats.done}/{stats.total}
      </Button>
      {open ? (
        <RunSummaryPopover
          side={side}
          chapters={chapters}
          filter={filter}
          openChapterId={openChapterId}
          onFilterChange={setFilter}
          onChapterToggle={(chapterId) =>
            setOpenChapterId((current) =>
              current === chapterId ? "" : chapterId
            )
          }
        />
      ) : null}
    </div>
  )
}

function RunSummaryPopover({
  side,
  chapters,
  filter,
  openChapterId,
  onFilterChange,
  onChapterToggle,
}: {
  side: "top" | "bottom"
  chapters: AnalysisChapterRun[]
  filter: RunFilter
  openChapterId: string
  onFilterChange: (filter: RunFilter) => void
  onChapterToggle: (chapterId: string) => void
}) {
  const visibleChapters = chapters.filter(
    (chapter) => chapter.status !== "pending"
  )
  const stats = getChapterRunStats(visibleChapters)
  const filteredChapters = [...visibleChapters].reverse().filter((chapter) => {
    if (filter === "all") return true
    if (filter === "done") return chapter.status === "done"
    if (filter === "failed") {
      return chapter.status === "error" || chapter.status === "skipped"
    }
    return filter === "running" && chapter.status === "running"
  })
  const filters: Array<[RunFilter, string, number]> = [
    ["done", "成功", stats.done],
    ["failed", "失败", stats.failed],
    ["running", "运行", stats.running],
    ["all", "总数", stats.total],
  ]

  return (
    <div
      className={cn(
        "absolute right-0 z-50 w-96 max-w-[calc(100vw-2rem)] rounded-md border bg-popover p-3 text-popover-foreground shadow-lg",
        side === "top" ? "bottom-full mb-2" : "top-full mt-2"
      )}
    >
      <div className="mb-3 grid grid-cols-4 gap-1.5">
        {filters.map(([value, label, count]) => (
          <RunFilterButton
            key={value}
            label={label}
            value={String(count)}
            active={filter === value}
            onClick={() => onFilterChange(value)}
          />
        ))}
      </div>
      <ScrollArea className="h-[min(24rem,calc(100vh-12rem))]">
        <div className="flex flex-col gap-2 pr-2">
          {filteredChapters.length === 0 ? (
            <div className="rounded-md border bg-background p-3 text-xs text-muted-foreground">
              暂无对应记录
            </div>
          ) : null}
          {filteredChapters.map((chapter) => (
            <ChapterRunItem
              key={chapter.id}
              chapter={chapter}
              expanded={openChapterId === chapter.id}
              onToggle={() => onChapterToggle(chapter.id)}
            />
          ))}
        </div>
      </ScrollArea>
    </div>
  )
}

function ChapterRunItem({
  chapter,
  expanded,
  onToggle,
}: {
  chapter: AnalysisChapterRun
  expanded: boolean
  onToggle: () => void
}) {
  const expandable =
    chapter.status === "error" ||
    chapter.status === "skipped" ||
    chapter.attempts.length > 1
  const latestAttempt = chapter.attempts.at(-1)

  return (
    <div className="rounded-md border bg-background">
      <button
        type="button"
        disabled={!expandable}
        className="flex w-full items-center gap-2 px-2 py-2 text-left text-xs disabled:cursor-default"
        onClick={() => expandable && onToggle()}
      >
        {expandable ? (
          expanded ? (
            <ChevronDownIcon className="size-3 shrink-0" />
          ) : (
            <ChevronRightIcon className="size-3 shrink-0" />
          )
        ) : (
          <span className="size-3 shrink-0" />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">
            第 {chapter.index} 章
          </span>
          <span className="block truncate text-muted-foreground">
            {latestAttempt?.providerLabel || chapter.title}
          </span>
        </span>
        <Badge
          variant={
            chapter.status === "error" || chapter.status === "skipped"
              ? "destructive"
              : chapter.status === "done"
                ? "secondary"
                : "outline"
          }
        >
          {getChapterRunStatusLabel(chapter.status)}
        </Badge>
      </button>
      {expanded ? (
        <div className="flex flex-col gap-1 border-t px-2 py-2">
          {[...chapter.attempts].reverse().map((attempt) => (
            <div
              key={attempt.id}
              className="rounded-md bg-muted/50 p-2 text-xs leading-5"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-medium">
                  第{" "}
                  {chapter.attempts.findIndex(
                    (item) => item.id === attempt.id
                  ) + 1}{" "}
                  次 · {attempt.providerLabel}
                </span>
                <Badge
                  variant={
                    attempt.status === "error" ? "destructive" : "secondary"
                  }
                >
                  {getAttemptStatusLabel(attempt.status)}
                </Badge>
              </span>
              <span className="mt-1 block text-muted-foreground">
                {attempt.elapsedMs
                  ? formatDuration(attempt.elapsedMs)
                  : "运行中"}{" "}
                · {attempt.message}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function getChapterRunStats(chapters: AnalysisChapterRun[]) {
  return {
    total: chapters.length,
    done: chapters.filter((chapter) => chapter.status === "done").length,
    failed: chapters.filter(
      (chapter) => chapter.status === "error" || chapter.status === "skipped"
    ).length,
    running: chapters.filter((chapter) => chapter.status === "running").length,
  }
}

function getChapterRunStatusLabel(status: AnalysisChapterRun["status"]) {
  if (status === "pending") return "待处理"
  if (status === "running") return "运行中"
  if (status === "done") return "成功"
  if (status === "skipped") return "已跳过"
  return "失败"
}

function RunFilterButton({
  label,
  value,
  active,
  onClick,
}: {
  label: string
  value: string
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className={cn(
        "min-w-0 rounded-md border p-2 text-left transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
        active ? "border-primary/50 bg-primary/10" : "bg-background"
      )}
      onClick={onClick}
    >
      <span className="block truncate text-xs text-muted-foreground">
        {label}
      </span>
      <span className="mt-1 block truncate text-xs font-medium">{value}</span>
    </button>
  )
}
