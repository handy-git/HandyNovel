import path from "node:path"

import fs from "fs-extra"

import { getAppSettings, type AiProvider } from "@/lib/app-settings"

export type ModelAnalysisFailure = {
  reason: string
  count: number
  lastAt: number
}

export type ModelAnalysisStat = {
  providerId: string
  name: string
  model: string
  total: number
  success: number
  failed: number
  totalMs: number
  inputTokens: number
  outputTokens: number
  lastRunAt: number
  failures: ModelAnalysisFailure[]
}

const modelStatsFileName = "modelStats.json"
let modelStatsWriteQueue = Promise.resolve()

export async function getModelStats() {
  const settings = await getAppSettings()
  const statsPath = getModelStatsPath()
  if (await fs.pathExists(statsPath)) {
    try {
      const stats = (await fs.readJson(statsPath)) as Record<
        string,
        Partial<ModelAnalysisStat>
      >
      return normalizeModelStats(stats, settings.providers)
    } catch {
      return {}
    }
  }

  const legacyStats = await readLegacyModelStats()
  const normalized = normalizeModelStats(legacyStats, settings.providers)
  if (Object.keys(normalized).length > 0) {
    await saveModelStats(normalized)
  }

  return normalized
}

export async function recordModelStats(input: {
  providerIds: string[]
  providers?: Pick<AiProvider, "id" | "name" | "model">[]
  status: "done" | "error"
  elapsedMs: number
  inputTokens?: number
  outputTokens?: number
  message: string
}) {
  const task = modelStatsWriteQueue.then(() => recordModelStatsNow(input))
  modelStatsWriteQueue = task.then(
    () => undefined,
    () => undefined
  )
  return task
}

export async function pruneModelStats(providerIds: string[]) {
  const task = modelStatsWriteQueue.then(() => pruneModelStatsNow(providerIds))
  modelStatsWriteQueue = task.then(
    () => undefined,
    () => undefined
  )
  return task
}

async function recordModelStatsNow(input: {
  providerIds: string[]
  providers?: Pick<AiProvider, "id" | "name" | "model">[]
  status: "done" | "error"
  elapsedMs: number
  inputTokens?: number
  outputTokens?: number
  message: string
}) {
  const settings = await getAppSettings()
  const stats = await getModelStats()
  const now = Date.now()
  const next = { ...stats }
  const providerMap = new Map(
    settings.providers.map((provider) => [provider.id, provider])
  )
  for (const provider of input.providers ?? []) {
    providerMap.set(provider.id, {
      id: provider.id,
      name: provider.name,
      model: provider.model,
      apiKey: "",
      baseUrl: "",
      enabled: true,
    })
  }

  for (const providerId of Array.from(new Set(input.providerIds))) {
    const provider = providerMap.get(providerId)
    if (!provider) {
      continue
    }

    const stat = next[providerId] ?? createEmptyModelStat(provider)
    const failures =
      input.status === "error"
        ? updateModelFailures(
            stat.failures,
            normalizeFailureReason(input.message),
            now
          )
        : stat.failures

    next[providerId] = {
      ...stat,
      name: provider.name,
      model: provider.model,
      total: stat.total + 1,
      success: stat.success + (input.status === "done" ? 1 : 0),
      failed: stat.failed + (input.status === "error" ? 1 : 0),
      totalMs: stat.totalMs + Math.max(0, input.elapsedMs),
      inputTokens: stat.inputTokens + Math.max(0, input.inputTokens ?? 0),
      outputTokens: stat.outputTokens + Math.max(0, input.outputTokens ?? 0),
      lastRunAt: now,
      failures,
    }
  }

  await saveModelStats(next)
  return next
}

async function pruneModelStatsNow(providerIds: string[]) {
  const keepIds = new Set(providerIds)
  const stats = await getModelStats()
  const next = Object.fromEntries(
    Object.entries(stats).filter(([providerId]) => keepIds.has(providerId))
  )

  await saveModelStats(next)
  return next
}

function normalizeModelStats(
  modelStats: Record<string, Partial<ModelAnalysisStat>> | undefined,
  providers: AiProvider[]
) {
  const providerMap = new Map(
    providers.map((provider) => [provider.id, provider])
  )
  const entries = Object.entries(modelStats ?? {}).filter(([providerId]) =>
    providerMap.has(providerId)
  )

  return Object.fromEntries(
    entries.map(([providerId, stat]) => {
      const provider = providerMap.get(providerId)

      return [
        providerId,
        {
          providerId,
          name: provider?.name || stat.name || providerId,
          model: provider?.model || stat.model || "",
          total: Math.max(0, stat.total ?? 0),
          success: Math.max(0, stat.success ?? 0),
          failed: Math.max(0, stat.failed ?? 0),
          totalMs: Math.max(0, stat.totalMs ?? 0),
          inputTokens: Math.max(0, stat.inputTokens ?? 0),
          outputTokens: Math.max(0, stat.outputTokens ?? 0),
          lastRunAt: Math.max(0, stat.lastRunAt ?? 0),
          failures: (stat.failures ?? [])
            .map((failure) => ({
              reason: failure.reason || "未知错误",
              count: Math.max(0, failure.count ?? 0),
              lastAt: Math.max(0, failure.lastAt ?? 0),
            }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 20),
        },
      ]
    })
  )
}

function createEmptyModelStat(provider: AiProvider): ModelAnalysisStat {
  return {
    providerId: provider.id,
    name: provider.name,
    model: provider.model,
    total: 0,
    success: 0,
    failed: 0,
    totalMs: 0,
    inputTokens: 0,
    outputTokens: 0,
    lastRunAt: 0,
    failures: [],
  }
}

function updateModelFailures(
  failures: ModelAnalysisFailure[],
  reason: string,
  lastAt: number
) {
  const existing = failures.find((failure) => failure.reason === reason)
  const next = existing
    ? failures.map((failure) =>
        failure.reason === reason
          ? { ...failure, count: failure.count + 1, lastAt }
          : failure
      )
    : [...failures, { reason, count: 1, lastAt }]

  return next.sort((a, b) => b.count - a.count).slice(0, 20)
}

function normalizeFailureReason(message: string) {
  return (
    message
      .replace(/\s+/g, " ")
      .replace(/^第\s*\d+\s*章[:：]?\s*/, "")
      .trim()
      .slice(0, 140) || "未知错误"
  )
}

async function readLegacyModelStats() {
  const settingsPath = path.join(getConfigDir(), "settings.json")
  if (!(await fs.pathExists(settingsPath))) {
    return {}
  }

  try {
    const settings = (await fs.readJson(settingsPath)) as {
      modelStats?: Record<string, Partial<ModelAnalysisStat>>
    }
    return settings.modelStats ?? {}
  } catch {
    return {}
  }
}

async function saveModelStats(stats: Record<string, ModelAnalysisStat>) {
  await fs.ensureDir(getConfigDir())
  await fs.writeJson(getModelStatsPath(), stats, { spaces: 2 })
}

function getConfigDir() {
  return (
    process.env.NOVEL_CONFIG_DIR ??
    path.join(/*turbopackIgnore: true*/ process.cwd(), ".handy-novel")
  )
}

function getModelStatsPath() {
  return path.join(getConfigDir(), modelStatsFileName)
}
