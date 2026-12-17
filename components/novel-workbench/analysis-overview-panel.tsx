"use client"

import { useMemo, useState } from "react"

import {
  formatDuration,
  formatPercent,
  getAttemptStatusLabel,
  getProviderName,
} from "@/components/novel-workbench/analysis-format"
import type { AnalysisActivity } from "@/components/novel-workbench/analysis-types"
import { MetricItem } from "@/components/novel-workbench/metric-item"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { AiProvider } from "@/lib/app-settings"
import type { ModelAnalysisStat } from "@/lib/model-stats"

type ModelStat = {
  providerId: string
  name: string
  model: string
  enabled: boolean
  total: number
  success: number
  failed: number
  running: number
  totalMs: number
  inputTokens: number
  outputTokens: number
  averageMs: number
  successRate: number
  failureRate: number
  failures: Array<{ reason: string; count: number }>
}

export function AnalysisOverviewPanel({
  activity,
  modelStats,
  providers,
}: {
  activity: AnalysisActivity
  modelStats: Record<string, ModelAnalysisStat>
  providers: AiProvider[]
}) {
  const [tab, setTab] = useState("models")
  const stats = useMemo(
    () => getModelStats(modelStats, providers),
    [modelStats, providers]
  )
  const failureStats = useMemo(() => getFailureStats(stats), [stats])
  const hasAttempts = activity.chapters.some(
    (chapter) => chapter.attempts.length > 0
  )

  if (stats.length === 0 && !hasAttempts) {
    return (
      <section className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-6">
        <div className="min-w-0">
          <h2 className="truncate font-reading text-xl leading-snug font-medium">
            模型分析
          </h2>
          <p className="truncate text-xs text-muted-foreground">
            全局累计的模型成功率、耗时和失败原因
          </p>
        </div>
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyTitle>还没有模型调用记录</EmptyTitle>
            <EmptyDescription>
              运行事实提取、记忆生成或续写后，这里会显示成功率、耗时和 token
              消耗
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </section>
    )
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate font-reading text-xl leading-snug font-medium">
            模型分析
          </h2>
          <p className="truncate text-xs text-muted-foreground">
            全局累计的模型成功率、耗时和失败原因
          </p>
        </div>
        {stats[0] ? (
          <p className="text-xs text-muted-foreground">
            成功率最高：{stats[0].name}
          </p>
        ) : null}
      </div>
      <SummaryMetrics stats={stats} />
      <Tabs value={tab} onValueChange={setTab} className="min-h-0">
        <TabsList>
          <TabsTrigger value="models">模型表现</TabsTrigger>
          <TabsTrigger value="failures">失败原因</TabsTrigger>
          <TabsTrigger value="attempts">调用明细</TabsTrigger>
        </TabsList>
        <TabsContent value="models" className="mt-4">
          <ModelsTab stats={stats} providers={providers} />
        </TabsContent>
        <TabsContent value="failures" className="mt-4">
          <FailuresTab failures={failureStats} />
        </TabsContent>
        <TabsContent value="attempts" className="mt-4">
          <AttemptsTab activity={activity} />
        </TabsContent>
      </Tabs>
    </section>
  )
}

function SummaryMetrics({ stats }: { stats: ModelStat[] }) {
  const totals = stats.reduce(
    (result, item) => ({
      total: result.total + item.total,
      success: result.success + item.success,
      failed: result.failed + item.failed,
      inputTokens: result.inputTokens + item.inputTokens,
      outputTokens: result.outputTokens + item.outputTokens,
      totalMs: result.totalMs + item.totalMs,
    }),
    {
      total: 0,
      success: 0,
      failed: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalMs: 0,
    }
  )
  const averageMs = totals.total ? Math.round(totals.totalMs / totals.total) : 0

  return (
    <div className="grid gap-x-6 gap-y-4 border-y py-4 md:grid-cols-6">
      <MetricItem label="总调用" value={String(totals.total)} />
      <MetricItem label="成功" value={String(totals.success)} />
      <MetricItem label="失败" value={String(totals.failed)} />
      <MetricItem
        label="总输入 token"
        value={totals.inputTokens.toLocaleString()}
      />
      <MetricItem
        label="总输出 token"
        value={totals.outputTokens.toLocaleString()}
      />
      <MetricItem
        label="平均耗时"
        value={averageMs ? formatDuration(averageMs) : "--"}
      />
    </div>
  )
}

function ModelsTab({
  stats,
  providers,
}: {
  stats: ModelStat[]
  providers: AiProvider[]
}) {
  if (stats.length === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>还没有模型调用记录</EmptyTitle>
          <EmptyDescription>
            运行事实提取、记忆生成或续写后，这里会显示长期模型表现
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">成功率排行</CardTitle>
          <CardDescription>
            优先看成功率，其次看调用次数和平均耗时
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {stats.map((model) => (
            <ModelStatRow key={model.providerId} model={model} />
          ))}
        </CardContent>
      </Card>
      <ProviderPool providers={providers} stats={stats} />
    </div>
  )
}

function ProviderPool({
  providers,
  stats,
}: {
  providers: AiProvider[]
  stats: ModelStat[]
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">模型池</CardTitle>
        <CardDescription>当前已配置模型</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {providers.map((provider) => {
          const stat = stats.find((item) => item.providerId === provider.id)
          return (
            <div key={provider.id} className="rounded-md border p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate font-medium">
                  {getProviderName(provider)}
                </span>
                <Badge variant={provider.enabled ? "secondary" : "outline"}>
                  {provider.enabled ? "启用" : "禁用"}
                </Badge>
              </div>
              <div className="mt-1 truncate text-muted-foreground">
                {provider.model || "未填写模型"}
              </div>
              <div className="mt-2 text-muted-foreground">
                {stat
                  ? `成功率 ${formatPercent(stat.successRate)} · ${stat.total} 次`
                  : "暂无调用记录"}
              </div>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

function FailuresTab({
  failures,
}: {
  failures: ReturnType<typeof getFailureStats>
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">失败原因</CardTitle>
        <CardDescription>按错误信息聚合，方便判断模型是否稳定</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {failures.length === 0 ? (
          <div className="rounded-md border p-4 text-sm text-muted-foreground">
            暂无失败记录
          </div>
        ) : (
          failures.map((failure) => (
            <div key={failure.reason} className="rounded-md border p-3">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate font-medium">
                  {failure.reason}
                </span>
                <Badge variant="destructive">{failure.count} 次</Badge>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {failure.models.map((model) => (
                  <Badge key={model} variant="outline">
                    {model}
                  </Badge>
                ))}
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  )
}

function AttemptsTab({ activity }: { activity: AnalysisActivity }) {
  const hasAttempts = activity.chapters.some(
    (chapter) => chapter.attempts.length > 0
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">调用明细</CardTitle>
        <CardDescription>按章节尝试记录展示</CardDescription>
      </CardHeader>
      <CardContent>
        <ScrollArea className="max-h-[58vh]">
          <div className="flex flex-col gap-2 pr-3">
            {activity.chapters.flatMap((chapter) =>
              chapter.attempts.map((attempt, index) => (
                <div
                  key={attempt.id}
                  className="grid gap-2 rounded-md border p-3 text-xs md:grid-cols-[7rem_minmax(0,1fr)_6rem_6rem]"
                >
                  <div className="font-medium">
                    第 {chapter.index} 章 · {index + 1}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate">{attempt.providerLabel}</div>
                    <div className="mt-1 truncate text-muted-foreground">
                      {attempt.message}
                    </div>
                  </div>
                  <Badge
                    variant={
                      attempt.status === "error" ? "destructive" : "secondary"
                    }
                  >
                    {getAttemptStatusLabel(attempt.status)}
                  </Badge>
                  <div className="text-muted-foreground">
                    {attempt.elapsedMs
                      ? formatDuration(attempt.elapsedMs)
                      : "运行中"}
                  </div>
                </div>
              ))
            )}
            {!hasAttempts ? (
              <div className="rounded-md border p-4 text-sm text-muted-foreground">
                暂无调用明细
              </div>
            ) : null}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  )
}

function ModelStatRow({ model }: { model: ModelStat }) {
  return (
    <div className="rounded-md border p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{model.name}</div>
          <div className="truncate text-xs text-muted-foreground">
            {model.total} 次 · 成功 {model.success} · 失败 {model.failed}
          </div>
        </div>
        <Badge variant={model.failed ? "outline" : "secondary"}>
          {formatPercent(model.successRate)}
        </Badge>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary"
          style={{ width: `${Math.max(3, model.successRate)}%` }}
        />
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-muted-foreground md:grid-cols-3">
        <span>
          平均 {model.averageMs ? formatDuration(model.averageMs) : "--"}
        </span>
        <span>运行 {model.running}</span>
        <span>失败率 {formatPercent(model.failureRate)}</span>
        <span>输入 {model.inputTokens.toLocaleString()}</span>
        <span>输出 {model.outputTokens.toLocaleString()}</span>
      </div>
    </div>
  )
}

function getModelStats(
  modelStats: Record<string, ModelAnalysisStat>,
  providers: AiProvider[]
): ModelStat[] {
  return providers
    .map((provider) => {
      const stat = modelStats[provider.id]
      const completed = (stat?.success ?? 0) + (stat?.failed ?? 0)
      return {
        providerId: provider.id,
        name: getProviderName(provider),
        model: provider.model,
        enabled: provider.enabled,
        total: stat?.total ?? 0,
        success: stat?.success ?? 0,
        failed: stat?.failed ?? 0,
        running: 0,
        totalMs: stat?.totalMs ?? 0,
        inputTokens: stat?.inputTokens ?? 0,
        outputTokens: stat?.outputTokens ?? 0,
        averageMs: stat?.total ? Math.round(stat.totalMs / stat.total) : 0,
        successRate: completed
          ? Math.round(((stat?.success ?? 0) / completed) * 100)
          : 0,
        failureRate: completed
          ? Math.round(((stat?.failed ?? 0) / completed) * 100)
          : 0,
        failures: [...(stat?.failures ?? [])].sort(
          (left, right) => right.count - left.count
        ),
      }
    })
    .filter((stat) => stat.total > 0)
    .sort(
      (left, right) =>
        right.successRate - left.successRate ||
        right.success - left.success ||
        right.total - left.total ||
        left.averageMs - right.averageMs
    )
}

function getFailureStats(modelStats: ModelStat[]) {
  const failures = new Map<
    string,
    { reason: string; count: number; models: Set<string> }
  >()
  for (const model of modelStats) {
    for (const failure of model.failures) {
      const item = failures.get(failure.reason) ?? {
        reason: failure.reason,
        count: 0,
        models: new Set<string>(),
      }
      item.count += failure.count
      item.models.add(model.name)
      failures.set(failure.reason, item)
    }
  }
  return Array.from(failures.values())
    .map((item) => ({ ...item, models: Array.from(item.models) }))
    .sort((left, right) => right.count - left.count)
}
