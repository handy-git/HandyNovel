"use client"

import { useRef, useState } from "react"
import dynamic from "next/dynamic"
import {
  BotIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CopyIcon,
  Loader2Icon,
} from "lucide-react"
import { toast } from "sonner"

import {
  getAgentProviderText,
  getAgentStatusLabel,
  getProviderText,
  isChapterAgentKey,
  isRetryableAgentKey,
} from "@/components/novel-workbench/analysis-agent-utils"
import {
  formatDuration,
  formatElapsed,
} from "@/components/novel-workbench/analysis-format"
import type { AnalysisAgentStatus } from "@/components/novel-workbench/analysis-types"
import { useCloseOnOutsideClick } from "@/components/novel-workbench/use-close-on-outside-click"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { AiProvider, SceneKey, WebDAVSyncState } from "@/lib/app-settings"
import type { ModelAnalysisStat } from "@/lib/model-stats"
import { cn } from "@/lib/utils"

const JsonDataView = dynamic(() =>
  import("@/components/novel-workbench/json-data-view").then(
    (module) => module.JsonDataView
  )
)

type AgentProgressProps = {
  modelStats: Record<string, ModelAnalysisStat>
  now: number
  providers: AiProvider[]
  sceneProviderIds: Record<SceneKey, string>
  onRetryAgent: (agentId: string, providerId?: string) => void
  formatOriginalContents?: Record<string, string>
  onRestoreFormat?: (chapterId: string) => void
  onShowDiff?: (chapterId: string) => void
}

export function AgentProgressList({
  agents,
  syncEnabled,
  syncWaiting,
  syncState,
  ...itemProps
}: AgentProgressProps & {
  agents: AnalysisAgentStatus[]
  syncEnabled: boolean
  syncWaiting: boolean
  syncState?: WebDAVSyncState
}) {
  const [openResultAgentId, setOpenResultAgentId] = useState("")
  const rootRef = useRef<HTMLDivElement | null>(null)

  useCloseOnOutsideClick(Boolean(openResultAgentId), rootRef, () =>
    setOpenResultAgentId("")
  )

  if (agents.length === 0) {
    return null
  }

  return (
    <div ref={rootRef} className="flex flex-col gap-2">
      {agents.map((agent) => (
        <AgentProgressItem
          key={agent.id}
          agent={agent}
          open={openResultAgentId === agent.id}
          onToggle={() =>
            setOpenResultAgentId((current) =>
              current === agent.id ? "" : agent.id
            )
          }
          {...itemProps}
        />
      ))}
      {syncEnabled &&
      (syncWaiting || (syncState && syncState.lastSyncStatus !== "idle")) ? (
        <SyncProgressItem waiting={syncWaiting} state={syncState} />
      ) : null}
    </div>
  )
}

function AgentProgressItem({
  agent,
  open,
  onToggle,
  modelStats,
  now,
  providers,
  sceneProviderIds,
  onRetryAgent,
  formatOriginalContents,
  onRestoreFormat,
  onShowDiff,
}: AgentProgressProps & {
  agent: AnalysisAgentStatus
  open: boolean
  onToggle: () => void
}) {
  const running = agent.status === "running"
  const elapsed = running
    ? formatElapsed(agent.startedAt, now)
    : agent.elapsedMs
      ? formatDuration(agent.elapsedMs)
      : "--"
  const chapterAgentId = isChapterAgentKey(agent.id) ? agent.id : undefined
  const sceneProviderId =
    agent.id === "factExtract"
      ? sceneProviderIds.factExtract || providers[0]?.id || ""
      : agent.id === "formatCleanup"
        ? sceneProviderIds.formatCleanup || providers[0]?.id || ""
        : ""
  const sceneProviderText = sceneProviderId
    ? getProviderText(sceneProviderId, providers)
    : ""
  const providerText =
    agent.providerText ||
    (chapterAgentId
      ? getAgentProviderText(chapterAgentId, sceneProviderIds, providers)
      : sceneProviderText)
  const providerStatusText = providerText
    ? `${providerText} 模型${
        running ? "工作中..." : agent.status === "error" ? "处理失败" : "已完成"
      }`
    : running
      ? "AI 模型工作中..."
      : ""
  const detailText =
    running || !providerStatusText
      ? providerStatusText || agent.detail || agent.description
      : agent.detail || agent.description
  const progressPercent = getAgentProgressPercent(agent, now, modelStats)
  const estimatedMs = getAgentEstimatedMs(agent, modelStats)
  const progressTitle = running
    ? `已用 ${elapsed} / 预计 ${formatDuration(estimatedMs)}`
    : agent.status === "done"
      ? "已完成"
      : agent.status === "error"
        ? "已失败"
        : "待运行"
  const formatChapterId =
    agent.id === "formatCleanup" && agent.status === "done"
      ? ((agent.result as { chapterId?: string })?.chapterId ?? "")
      : ""

  return (
    <div
      className={cn(
        "overflow-visible rounded-md border bg-background",
        running && "border-primary/40"
      )}
    >
      <div className="relative flex items-center justify-between gap-3 px-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-medium">{agent.label}</div>
          <div
            className={cn(
              "truncate text-xs text-muted-foreground",
              running && providerStatusText && "sm:hidden"
            )}
          >
            {detailText}
          </div>
        </div>
        {providerStatusText ? (
          <div className="pointer-events-none absolute inset-x-24 top-1/2 hidden -translate-y-1/2 items-center justify-center gap-1 text-xs text-muted-foreground sm:flex">
            {running ? (
              <Loader2Icon className="size-3 shrink-0 motion-safe:animate-spin" />
            ) : null}
            <span className="truncate">{providerStatusText}</span>
          </div>
        ) : null}
        <div className="flex shrink-0 items-center gap-2">
          <span className="relative">
            <button
              type="button"
              disabled={running}
              className="disabled:cursor-default"
              aria-expanded={open}
              onClick={onToggle}
            >
              <Badge
                variant={agent.status === "error" ? "destructive" : "secondary"}
                className={
                  agent.status === "done"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                    : ""
                }
              >
                {getAgentStatusLabel(agent.status)} · {elapsed}
              </Badge>
            </button>
            {!running && open ? (
              <span className="absolute right-0 bottom-full z-50 mb-2 max-h-[min(24rem,calc(100vh-10rem))] w-80 max-w-[calc(100vw-2rem)] overflow-auto rounded-md border bg-popover p-3 text-left text-popover-foreground shadow-lg">
                <AgentResultCard
                  agent={agent}
                  onRestore={onRestoreFormat}
                  onShowDiff={onShowDiff}
                  hasOriginalContent={
                    Boolean(formatChapterId) &&
                    Boolean(
                      formatOriginalContents &&
                      formatChapterId in formatOriginalContents
                    )
                  }
                />
              </span>
            ) : null}
          </span>
          {agent.status === "error" && isRetryableAgentKey(agent.id) ? (
            <AgentRetryControl
              agentId={agent.id}
              agent={agent}
              now={now}
              onRetryAgent={onRetryAgent}
            />
          ) : null}
        </div>
      </div>
      <div className="h-1 overflow-hidden bg-muted/70" title={progressTitle}>
        <div
          className={cn(
            "h-full rounded-r-full transition-[width] duration-1000 ease-linear",
            agent.status === "error"
              ? "bg-destructive"
              : agent.status === "done"
                ? "bg-emerald-500"
                : "bg-primary"
          )}
          style={{ width: `${progressPercent}%` }}
        />
      </div>
    </div>
  )
}

function AgentResultCard({
  agent,
  onRestore,
  onShowDiff,
  hasOriginalContent,
}: {
  agent: AnalysisAgentStatus
  onRestore?: (chapterId: string) => void
  onShowDiff?: (chapterId: string) => void
  hasOriginalContent?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const [activeTab, setActiveTab] = useState<"response" | "request">("response")

  function copyToClipboard() {
    const data = activeTab === "request" ? agent.request : agent.result
    const text = data ? JSON.stringify(data, null, 2) : ""
    navigator.clipboard.writeText(text).then(() => {
      toast.success("已复制到剪贴板")
    })
  }

  if (agent.status === "error") {
    return <div className="text-xs">{agent.detail || "执行失败"}</div>
  }
  if (!agent.result && !agent.request) {
    return <div className="text-xs">{agent.detail || "暂无结果"}</div>
  }

  const currentData = activeTab === "request" ? agent.request : agent.result
  const isFormatCleanupDone =
    agent.id === "formatCleanup" && agent.status === "done"
  const formatChapterId = isFormatCleanupDone
    ? (agent.result as { chapterId?: string } | undefined)?.chapterId
    : undefined

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between border-b border-border/50 pb-1">
        <div className="flex gap-1">
          {(["response", "request"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              className={cn(
                "rounded px-2 py-0.5 text-xs",
                activeTab === tab
                  ? "bg-primary text-primary-foreground"
                  : "hover:bg-muted"
              )}
              onClick={() => setActiveTab(tab)}
            >
              {tab === "response" ? "响应结果" : "请求参数"}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            className="rounded p-1 hover:bg-muted"
            onClick={() => setExpanded((current) => !current)}
            title={expanded ? "全部收起" : "全部展开"}
          >
            {expanded ? (
              <ChevronUpIcon className="size-3" />
            ) : (
              <ChevronDownIcon className="size-3" />
            )}
          </button>
          <button
            type="button"
            className="rounded p-1 hover:bg-muted"
            onClick={copyToClipboard}
            title="复制"
          >
            <CopyIcon className="size-3" />
          </button>
        </div>
      </div>
      <div className="max-h-60 overflow-auto text-xs">
        {currentData ? (
          <JsonDataView data={currentData} expanded={expanded} />
        ) : (
          <div className="text-muted-foreground">
            {activeTab === "request" ? "暂无请求数据" : "暂无响应数据"}
          </div>
        )}
      </div>
      {isFormatCleanupDone && hasOriginalContent && formatChapterId ? (
        <div className="flex gap-1 border-t border-border/50 pt-1">
          <Button
            size="sm"
            variant="outline"
            className="h-6 text-xs"
            onClick={() => onRestore?.(formatChapterId)}
          >
            还原
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-6 text-xs"
            onClick={() => onShowDiff?.(formatChapterId)}
          >
            对比
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function SyncProgressItem({
  waiting,
  state,
}: {
  waiting: boolean
  state?: WebDAVSyncState
}) {
  const status = waiting
    ? "等待中"
    : state?.lastSyncStatus === "syncing"
      ? "同步中"
      : state?.lastSyncStatus === "success"
        ? "已同步"
        : "失败"

  return (
    <div
      className={cn(
        "overflow-visible rounded-md border bg-background",
        state?.lastSyncStatus === "syncing" && "border-primary/40"
      )}
    >
      <div className="flex items-center justify-between gap-3 px-3 py-2">
        <div className="min-w-0">
          <div className="truncate text-xs font-medium">WebDAV 同步</div>
          <div className="truncate text-xs text-muted-foreground">
            {waiting
              ? "等待 Agent 任务完成后同步"
              : state?.lastSyncMessage || "正在同步..."}
          </div>
        </div>
        <Badge
          variant={
            state?.lastSyncStatus === "error" && !waiting
              ? "destructive"
              : "secondary"
          }
        >
          {status}
        </Badge>
      </div>
      {state?.lastSyncStatus === "syncing" && !waiting ? (
        <div className="h-1 overflow-hidden bg-muted">
          <div className="h-full w-1/2 bg-primary motion-safe:animate-pulse" />
        </div>
      ) : null}
    </div>
  )
}

function AgentRetryControl({
  agentId,
  agent,
  now,
  onRetryAgent,
}: {
  agentId: string
  agent: AnalysisAgentStatus
  now: number
  onRetryAgent: (agentId: string, providerId?: string) => void
}) {
  const retrySeconds =
    agent.retryNextAt && agent.retryNextAt > now
      ? Math.ceil((agent.retryNextAt - now) / 1000)
      : 0
  const allTried =
    Boolean(agent.retryMax) &&
    Boolean(agent.retryAttempt) &&
    (agent.retryAttempt ?? 0) >= (agent.retryMax ?? 0)

  return (
    <span className="flex flex-wrap items-center justify-end gap-2 text-xs text-muted-foreground">
      {agent.retryNextAt ? (
        <span className="whitespace-nowrap">
          {retrySeconds > 0 ? `${retrySeconds} 秒后重试` : "准备重试"}
          {agent.retryProviderName ? ` · ${agent.retryProviderName}` : ""}
          {agent.retryAttempt && agent.retryMax
            ? ` · ${agent.retryAttempt}/${agent.retryMax}`
            : ""}
        </span>
      ) : allTried ? (
        <span className="whitespace-nowrap">模型已全部尝试</span>
      ) : (
        <span className="whitespace-nowrap">准备重试</span>
      )}
      {agent.retryNextAt ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            onRetryAgent(agentId, agent.retryProviderId || undefined)
          }
        >
          <BotIcon data-icon="inline-start" />
          立即重试
        </Button>
      ) : null}
    </span>
  )
}

const defaultAgentEstimatedMs = 45_000

function getAgentEstimatedMs(
  agent: AnalysisAgentStatus,
  modelStats: Record<string, ModelAnalysisStat>
) {
  const stat = agent.providerId ? modelStats[agent.providerId] : undefined
  return stat?.total && stat.totalMs > 0
    ? Math.max(2000, Math.round((stat.totalMs / stat.total) * 2))
    : defaultAgentEstimatedMs
}

function getAgentProgressPercent(
  agent: AnalysisAgentStatus,
  now: number,
  modelStats: Record<string, ModelAnalysisStat>
) {
  if (agent.status === "done" || agent.status === "error") {
    return 100
  }
  if (agent.status !== "running") {
    return 0
  }

  const elapsedMs = Math.max(0, now - (agent.startedAt || now))
  return Math.min(
    99,
    Math.max(
      2,
      Math.round((elapsedMs / getAgentEstimatedMs(agent, modelStats)) * 100)
    )
  )
}
