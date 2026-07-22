import { getOrderedProviders } from "@/components/novel-workbench/analysis-agent-utils"
import {
  estimateTokens,
  getProviderName,
} from "@/components/novel-workbench/analysis-format"
import type { ContinuationRevisionSession } from "@/components/novel-workbench/continuation-revision"
import type { AppSettings, WorkspaceSettings } from "@/lib/app-settings"
import type { Draft, NovelProject } from "@/lib/novel"
import { readResponseError, readResponseLines } from "@/lib/response-lines"

type RecordModelStats = (
  providerIds: string[],
  status: "done" | "error",
  elapsedMs: number,
  message: string,
  tokens?: { inputTokens?: number; outputTokens?: number }
) => void

type RevisionRequestOptions = {
  project: NovelProject
  settings: AppSettings
  workspaceSettings: WorkspaceSettings
  session: ContinuationRevisionSession
  draft: Draft
  instruction: string
  signal: AbortSignal
  onProvider: (providerText: string) => void
  onDelta: (raw: string) => void
  recordModelStats: RecordModelStats
}

type RevisionEvent = {
  type?: "delta" | "done" | "error"
  content?: string
  error?: string
  draft?: Draft
  providerId?: string
}

export async function requestManualRevision(options: RevisionRequestOptions) {
  const providerId = options.settings.sceneProviderIds.continueRevise
  const providers = getOrderedProviders(providerId, options.settings.providers)
  if (providers.length === 0) {
    throw new Error("没有可用的续写修订模型")
  }

  let lastError: unknown
  for (const provider of providers) {
    if (options.signal.aborted) {
      throw new DOMException("人工修订已停止", "AbortError")
    }
    options.onProvider(getProviderName(provider))
    const startedAt = Date.now()
    const payload = createRevisionPayload(options, provider.id)
    const inputTokens = estimateTokens(payload)

    try {
      const draft = await requestProviderRevision(
        payload,
        options.signal,
        options.onDelta
      )
      options.recordModelStats(
        [provider.id],
        "done",
        Date.now() - startedAt,
        "人工修订完成",
        { inputTokens, outputTokens: estimateTokens(draft) }
      )
      return draft
    } catch (error) {
      if (options.signal.aborted) {
        throw error
      }
      lastError = error
      options.recordModelStats(
        [provider.id],
        "error",
        Date.now() - startedAt,
        error instanceof Error ? error.message : "人工修订失败",
        { inputTokens }
      )
    }
  }

  throw lastError instanceof Error ? lastError : new Error("人工修订失败")
}

function createRevisionPayload(
  options: RevisionRequestOptions,
  providerOverrideId: string
) {
  const activeCharacterIds = new Set(
    options.project.memory.characters
      .filter((character) => !character.disabled)
      .map((character) => character.id)
  )
  return {
    mode: "manualRevise",
    stream: true,
    providerOverrideId,
    instruction: options.instruction,
    draft: options.draft,
    plan: options.session.plan,
    review: options.session.review,
    project: {
      id: options.project.id,
      name: options.project.name,
      targetWords: options.workspaceSettings.targetWords,
      recentChapterCount: options.workspaceSettings.recentChapterCount,
      continuePrompts: {
        continuePlan: options.workspaceSettings.prompts.continuePlan,
        continueDraft: options.workspaceSettings.prompts.continueDraft,
        continueReview: options.workspaceSettings.prompts.continueReview,
        continueRevise: options.workspaceSettings.prompts.continueRevise,
      },
      focusCharacterIds: options.workspaceSettings.focusCharacterIds.filter(
        (id) => activeCharacterIds.has(id)
      ),
      memory: options.project.memory,
      recentChapters: options.project.chapters.slice(
        -options.workspaceSettings.recentChapterCount
      ),
      currentDraft: options.draft,
    },
  }
}

async function requestProviderRevision(
  payload: unknown,
  signal: AbortSignal,
  onDelta: (raw: string) => void
) {
  const response = await fetch("/api/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  })
  if (!response.ok) {
    throw new Error((await readResponseError(response)) || "人工修订失败")
  }

  let raw = ""
  let result: Draft | undefined
  for await (const line of readResponseLines(response)) {
    const event = JSON.parse(line) as RevisionEvent
    if (event.type === "delta" && event.content) {
      raw += event.content
      onDelta(raw)
    } else if (event.type === "done" && event.draft) {
      result = event.draft
    } else if (event.type === "error") {
      throw new Error(event.error || "人工修订失败")
    }
  }

  if (!result) {
    throw new Error("人工修订返回为空")
  }
  return result
}
