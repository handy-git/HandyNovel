"use client"

import type { Dispatch, SetStateAction } from "react"

import type { AppSettings } from "@/lib/app-settings"
import type { ModelAnalysisStat } from "@/lib/model-stats"

export function useModelStatsActions({
  settings,
  setModelStats,
}: {
  settings: AppSettings
  setModelStats: Dispatch<SetStateAction<Record<string, ModelAnalysisStat>>>
}) {
  function recordModelStats(
    providerIds: string[],
    status: "done" | "error",
    elapsedMs: number,
    message: string,
    tokens?: { inputTokens?: number; outputTokens?: number }
  ) {
    const activeProviderIds = providerIds.filter((providerId) =>
      settings.providers.some((provider) => provider.id === providerId)
    )
    if (activeProviderIds.length === 0) {
      return
    }

    void fetch("/api/model-stats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        providerIds: activeProviderIds,
        providers: settings.providers.map(({ id, name, model }) => ({
          id,
          name,
          model,
        })),
        status,
        elapsedMs,
        inputTokens: tokens?.inputTokens ?? 0,
        outputTokens: tokens?.outputTokens ?? 0,
        message,
      }),
    })
      .then(parseModelStatsResponse)
      .then(setModelStats)
      .catch(() => undefined)
  }

  function pruneModelStats(providerIds: string[]) {
    void fetch("/api/model-stats", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ providerIds }),
    })
      .then(parseModelStatsResponse)
      .then(setModelStats)
      .catch(() => undefined)
  }

  return { recordModelStats, pruneModelStats }
}

async function parseModelStatsResponse(response: Response) {
  if (!response.ok) {
    throw new Error("model stats update failed")
  }
  return response.json() as Promise<Record<string, ModelAnalysisStat>>
}
