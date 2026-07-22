"use client"

import {
  useCallback,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react"
import { toast } from "sonner"

import {
  createEmptyRunStats,
  getAgentDetail,
  getAvailableProviders,
  getContinuationAgentDescription,
  getContinuationAgentLabel,
  getContinuationAgentProviderId,
  getProviderText,
  isContinuationAgentKey,
  upsertAgentStatus,
} from "@/components/novel-workbench/analysis-agent-utils"
import {
  addRunStat,
  estimateTokens,
  getProviderName,
} from "@/components/novel-workbench/analysis-format"
import type { ContinuationCandidate } from "@/components/novel-workbench/continuation-revision"
import { useContinuationRevision } from "@/components/novel-workbench/use-continuation-revision"
import type {
  AnalysisActivity,
  AnalysisAgentStatus,
  ContinuationAgentKey,
  RetryableAgentKey,
} from "@/components/novel-workbench/analysis-types"
import type { AppSettings, WorkspaceSettings } from "@/lib/app-settings"
import {
  appendEmptyChapter,
  updateChapterContent,
  type NovelProject,
} from "@/lib/novel"
import { useContinuationPreviewStore } from "@/lib/novel-store"
import { readResponseError, readResponseLines } from "@/lib/response-lines"

type Chapter = NovelProject["chapters"][number]

type ContinuationOptions = {
  project: NovelProject | null
  settings: AppSettings
  workspaceSettings: WorkspaceSettings
  isAnalyzing: boolean
  hasAnalyzedChapters: boolean
  analysisAgentsRef: { current: AnalysisAgentStatus[] }
  setProject: (project: NovelProject | null) => void
  saveProject: (
    project: NovelProject,
    showToast?: boolean,
    throwOnError?: boolean
  ) => Promise<NovelProject>
  saveWorkspaceSettings: (
    settings?: WorkspaceSettings,
    showToast?: boolean
  ) => Promise<void>
  waitAgentRetry: (
    agentId: RetryableAgentKey,
    nextRetryAt: number
  ) => Promise<void>
  setAnalysisProgress: Dispatch<SetStateAction<{ done: number; total: number }>>
  setAnalysisActivity: Dispatch<SetStateAction<AnalysisActivity>>
  recordModelStats: RecordModelStats
}

type RecordModelStats = (
  providerIds: string[],
  status: "done" | "error",
  elapsedMs: number,
  message: string,
  tokens?: { inputTokens?: number; outputTokens?: number }
) => void

type ContinuationContext = Pick<
  ContinuationOptions,
  | "settings"
  | "workspaceSettings"
  | "analysisAgentsRef"
  | "waitAgentRetry"
  | "setAnalysisActivity"
>

type ContinuationWriteState = {
  writingProject: NovelProject
  title: string
  content: string
  draftRawContent: string
  revisionRawContent: string
  lastPreviewAt: number
  existingPlan?: unknown
  existingDraft?: { title: string; content: string }
  existingReview?: unknown
  runningAgentId: ContinuationAgentKey
  failedAgentId: ContinuationAgentKey
  outputTokens: number
}

type ContinuationEvent = {
  type:
    | "agentStart"
    | "agentDone"
    | "agentSkipped"
    | "agentError"
    | "title"
    | "delta"
    | "revisionDelta"
    | "done"
    | "error"
  agent?: string
  label?: string
  description?: string
  elapsedMs?: number
  result?: unknown
  error?: string
  title?: string
  content?: string
  draft?: { title: string; content: string }
  plan?: unknown
  request?: unknown
}

const continuationAgentOrder: ContinuationAgentKey[] = [
  "continuePlan",
  "continueDraft",
  "continueReview",
  "continueRevise",
]

export function useContinuationController(options: ContinuationOptions) {
  const [isGenerating, setIsGenerating] = useState(false)
  const revision = useContinuationRevision({
    project: options.project,
    settings: options.settings,
    workspaceSettings: options.workspaceSettings,
    setProject: options.setProject,
    saveProject: options.saveProject,
    recordModelStats: options.recordModelStats,
  })
  const isWriting = isGenerating || Boolean(revision.revisionSession)
  const continueDraft = useCallback(async () => {
    if (
      !options.project ||
      isWriting ||
      options.isAnalyzing ||
      !options.hasAnalyzedChapters
    ) {
      return
    }
    const candidate = await runContinuation(options, setIsGenerating)
    if (candidate) {
      revision.startRevision(candidate)
    }
  }, [isWriting, options, revision])

  return {
    isWriting,
    isGeneratingContinuation: isGenerating,
    continueDraft,
    ...revision,
  }
}

async function runContinuation(
  options: ContinuationOptions,
  setIsGenerating: Dispatch<SetStateAction<boolean>>
): Promise<ContinuationCandidate | null> {
  const project = options.project
  if (!project) {
    return null
  }

  setIsGenerating(true)
  void options.saveWorkspaceSettings(
    {
      ...options.workspaceSettings,
      ui: { ...options.workspaceSettings.ui, chapterOrder: "desc" },
    },
    false
  )
  const total = 1
  options.analysisAgentsRef.current = []
  options.setAnalysisProgress({ done: 0, total })
  options.setAnalysisActivity(createContinuationActivity())
  try {
    const candidate = await writeNextChapter(options, project, 1, total)
    options.setAnalysisProgress({ done: 1, total })
    options.setAnalysisActivity((activity) => ({
      ...activity,
      status: "done",
    }))
    toast.success("候选稿已生成，请确认或继续修订")
    return candidate
  } catch (error) {
    options.setAnalysisActivity((activity) => ({
      ...activity,
      status: "done",
    }))
    toast.error(error instanceof Error ? error.message : "AI 续写失败")
    useContinuationPreviewStore.getState().setPreview(null)
    return null
  } finally {
    setIsGenerating(false)
  }
}

async function writeNextChapter(
  context: ContinuationContext,
  current: NovelProject,
  chapterNumber: number,
  total: number
) {
  const writingProject = appendEmptyChapter(current)
  const writingChapter = writingProject.chapters.at(-1)
  if (!writingChapter) {
    throw new Error("missing writing chapter")
  }

  const state = createWriteState(writingProject, writingChapter)
  const syncWritingProject = createProjectSync(state)
  useContinuationPreviewStore.getState().setPreview({
    chapter: writingChapter,
    phase: "draft",
  })
  context.setAnalysisActivity((activity) => ({
    ...activity,
    status: "running",
    currentTitle: `续写 ${chapterNumber}/${total}：${writingChapter.title}`,
    currentChapterIndex: writingChapter.index,
    chapterStartedAt: Date.now(),
    lastHighlights: [],
    logName: "",
  }))

  const activeCharacterIds = new Set(
    current.memory.characters
      .filter((character) => !character.disabled)
      .map((character) => character.id)
  )
  const retryProviders = getAvailableProviders(context.settings.providers)
  const providerOverrideIds = [
    undefined,
    ...retryProviders.map((provider) => provider.id),
  ]
  const retryDelayMs =
    Math.max(1, context.workspaceSettings.analyzeRetryDelaySeconds) * 1000
  let lastError: unknown = null

  for (const [providerIndex, providerId] of providerOverrideIds.entries()) {
    resetFailedDraft(state, writingChapter, providerIndex, syncWritingProject)
    const payload = createContinuationPayload(
      context.workspaceSettings,
      current,
      writingChapter,
      activeCharacterIds,
      state,
      providerId
    )
    const startedAt = Date.now()
    const inputTokens = estimateTokens(payload)
    state.runningAgentId = "continuePlan"
    state.failedAgentId = "continuePlan"
    state.outputTokens = 0
    context.setAnalysisActivity((activity) => ({
      ...activity,
      inputTokens: activity.inputTokens + inputTokens,
    }))

    try {
      await runContinuationRequest(
        context,
        payload,
        state,
        writingChapter,
        providerId,
        syncWritingProject,
        inputTokens,
        startedAt
      )
      return {
        project: state.writingProject,
        plan: state.existingPlan,
        review: state.existingReview,
      }
    } catch (error) {
      lastError = error
      restoreExistingDraft(state, writingChapter, syncWritingProject)
      if (state.outputTokens > 0) {
        context.setAnalysisActivity((activity) => ({
          ...activity,
          outputTokens: activity.outputTokens + state.outputTokens,
        }))
      }

      const nextProvider = retryProviders[providerIndex]
      if (!nextProvider) {
        finishContinuationRetries(context, state.failedAgentId, error)
        continue
      }
      const nextRetryAt = Date.now() + retryDelayMs
      scheduleContinuationRetry(
        context,
        state.failedAgentId || state.runningAgentId,
        nextProvider,
        nextRetryAt,
        providerIndex + 1,
        retryProviders.length,
        error
      )
      await context.waitAgentRetry(state.failedAgentId, nextRetryAt)
    }
  }

  throw lastError instanceof Error ? lastError : new Error("AI 续写失败")
}

async function runContinuationRequest(
  context: ContinuationContext,
  payload: unknown,
  state: ContinuationWriteState,
  writingChapter: Chapter,
  providerId: string | undefined,
  syncWritingProject: ProjectSync,
  inputTokens: number,
  startedAt: number
) {
  const response = await fetch("/api/ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    throw new Error((await readResponseError(response)) || "AI 续写失败")
  }
  if (!response.body) {
    throw new Error("empty stream")
  }

  const outputTokens = await readContinuationResponse(
    context,
    response,
    state,
    writingChapter,
    providerId,
    syncWritingProject
  )
  context.setAnalysisActivity((activity) => ({
    ...activity,
    outputTokens: activity.outputTokens + outputTokens,
    runStats: addRunStat(
      activity.runStats,
      inputTokens + outputTokens,
      Date.now() - startedAt
    ),
  }))
}

async function readContinuationResponse(
  context: ContinuationContext,
  response: Response,
  state: ContinuationWriteState,
  writingChapter: Chapter,
  providerId: string | undefined,
  syncWritingProject: ProjectSync
) {
  let hasDelta = false

  for await (const line of readResponseLines(response)) {
    const event = parseContinuationEvent(line)
    if (event.agent && isContinuationAgentKey(event.agent)) {
      state.runningAgentId = event.agent
    }

    if (event.type === "agentStart") {
      if (event.agent === "continueRevise") {
        state.revisionRawContent = ""
      }
      updateContinuationAgent(context, event, "running", providerId)
    } else if (event.type === "agentDone") {
      updateContinuationAgent(context, event, "done", providerId)
      handleCompletedAgent(state, writingChapter, event, syncWritingProject)
    } else if (event.type === "agentSkipped") {
      updateContinuationAgent(context, event, "done", providerId)
      restoreSkippedDraft(state, writingChapter, event, syncWritingProject)
    } else if (event.type === "agentError") {
      if (event.agent && isContinuationAgentKey(event.agent)) {
        state.failedAgentId = event.agent
      }
      updateContinuationAgent(context, event, "error", providerId)
    } else if (event.type === "error") {
      throw new Error(event.error || "AI 续写失败")
    } else if (event.type === "title" && event.title) {
      state.title = event.title
      syncWritingProject(
        updateChapterContent(state.writingProject, writingChapter.id, {
          title: state.title,
        }),
        true
      )
    } else if (event.type === "delta" && event.content) {
      hasDelta = true
      state.draftRawContent += event.content
      const draft = parseDraftPreview(
        writingChapter.title,
        state.draftRawContent
      )
      state.title = draft.title
      state.content = draft.content
      state.outputTokens += estimateTokens(event.content)
      updateContinuationPreview(state, writingChapter, "draft")
    } else if (event.type === "revisionDelta" && event.content) {
      state.revisionRawContent += event.content
      state.outputTokens += estimateTokens(event.content)
      updateContinuationPreview(
        state,
        writingChapter,
        "revise",
        parseDraftPreview(
          state.existingDraft?.title || state.title,
          state.revisionRawContent
        )
      )
    } else if (event.type === "done" && event.draft) {
      state.title = event.draft.title || state.title
      state.content = event.draft.content || state.content
      if (!hasDelta) {
        state.outputTokens += estimateTokens(event.draft.content)
      }
      syncWritingProject(
        updateChapterContent(state.writingProject, writingChapter.id, {
          title: state.title,
          content: state.content,
        }),
        true,
        state.revisionRawContent ? "revise" : "draft"
      )
      if (event.plan) {
        state.existingPlan = event.plan
      }
    }
  }

  return state.outputTokens
}

function handleCompletedAgent(
  state: ContinuationWriteState,
  chapter: Chapter,
  event: ContinuationEvent,
  syncProject: ProjectSync
) {
  if (event.agent === "continuePlan" && event.result) {
    state.existingPlan = event.result
  } else if (event.agent === "continueDraft" && event.result) {
    state.existingDraft = { title: state.title, content: state.content }
    syncProject(
      updateChapterContent(state.writingProject, chapter.id, {
        title: state.title,
        content: state.content,
      }),
      true
    )
  } else if (event.agent === "continueReview" && event.result) {
    state.existingReview = event.result
  }
}

function restoreSkippedDraft(
  state: ContinuationWriteState,
  chapter: Chapter,
  event: ContinuationEvent,
  syncProject: ProjectSync
) {
  if (event.agent !== "continueDraft" || !state.existingDraft) {
    return
  }
  state.title = state.existingDraft.title
  state.content = state.existingDraft.content
  syncProject(
    updateChapterContent(state.writingProject, chapter.id, {
      title: state.title,
      content: state.content,
    }),
    true
  )
}

function updateContinuationPreview(
  state: ContinuationWriteState,
  chapter: Chapter,
  phase: "draft" | "revise",
  draft = { title: state.title, content: state.content }
) {
  const now = Date.now()
  if (now - state.lastPreviewAt < 50) {
    return
  }
  state.lastPreviewAt = now
  useContinuationPreviewStore.getState().setPreview({
    chapter: {
      ...chapter,
      title: draft.title,
      content: draft.content,
      wordCount: draft.content.replace(/\s/g, "").length,
    },
    phase,
  })
}

function updateContinuationAgent(
  context: ContinuationContext,
  event: ContinuationEvent,
  status: AnalysisAgentStatus["status"],
  providerOverrideId?: string
) {
  if (!event.agent || !isContinuationAgentKey(event.agent)) {
    return
  }
  const providerId = getContinuationAgentProviderId(
    event.agent,
    context.settings.sceneProviderIds,
    context.settings.providers,
    providerOverrideId
  )
  const current = context.analysisAgentsRef.current.find(
    (agent) => agent.id === event.agent
  )
  const now = Date.now()
  const agents = upsertAgentStatus(
    status === "running"
      ? resetContinuationAgentsAfter(
          context.analysisAgentsRef.current,
          event.agent
        )
      : context.analysisAgentsRef.current,
    {
      id: event.agent,
      label: event.label ?? getContinuationAgentLabel(event.agent),
      description:
        event.description ??
        current?.description ??
        getContinuationAgentDescription(event.agent),
      status,
      startedAt: status === "running" ? now : (current?.startedAt ?? now),
      finishedAt: status === "running" ? 0 : now,
      elapsedMs:
        status === "done"
          ? (event.elapsedMs ??
            (current?.startedAt ? now - current.startedAt : 0))
          : status === "error" && current?.startedAt
            ? now - current.startedAt
            : 0,
      detail:
        status === "running"
          ? "运行中"
          : status === "error"
            ? (event.error ?? "执行失败")
            : getAgentDetail(event.result),
      result: status === "done" ? event.result : current?.result,
      request: status === "done" ? event.request : current?.request,
      providerId,
      providerText: getProviderText(providerId, context.settings.providers),
      retryNextAt: 0,
      retryProviderId: "",
      retryProviderName: "",
      retryAttempt: 0,
      retryMax: 0,
    }
  )
  commitAgents(context, agents)
}

function scheduleContinuationRetry(
  context: ContinuationContext,
  agentId: ContinuationAgentKey,
  nextProvider: AppSettings["providers"][number],
  nextRetryAt: number,
  retryAttempt: number,
  retryMax: number,
  error: unknown
) {
  const current = context.analysisAgentsRef.current.find(
    (agent) => agent.id === agentId
  )
  const now = Date.now()
  commitAgents(
    context,
    upsertAgentStatus(context.analysisAgentsRef.current, {
      id: agentId,
      label: current?.label ?? getContinuationAgentLabel(agentId),
      description:
        current?.description ?? getContinuationAgentDescription(agentId),
      status: "error",
      startedAt: current?.startedAt ?? now,
      finishedAt: now,
      elapsedMs: current?.startedAt ? now - current.startedAt : 0,
      detail: error instanceof Error ? error.message : "AI 续写失败",
      result: current?.result,
      providerId: current?.providerId,
      providerText: current?.providerText,
      retryNextAt: nextRetryAt,
      retryProviderId: nextProvider.id,
      retryProviderName: getProviderName(nextProvider),
      retryAttempt,
      retryMax,
    })
  )
}

function finishContinuationRetries(
  context: ContinuationContext,
  agentId: ContinuationAgentKey,
  error: unknown
) {
  const current = context.analysisAgentsRef.current.find(
    (agent) => agent.id === agentId
  )
  const retryMax = getAvailableProviders(context.settings.providers).length || 1
  const now = Date.now()
  commitAgents(
    context,
    upsertAgentStatus(context.analysisAgentsRef.current, {
      id: agentId,
      label: current?.label ?? getContinuationAgentLabel(agentId),
      description:
        current?.description ?? getContinuationAgentDescription(agentId),
      status: "error",
      startedAt: current?.startedAt ?? now,
      finishedAt: now,
      elapsedMs: current?.startedAt ? now - current.startedAt : 0,
      detail: error instanceof Error ? error.message : "AI 续写失败",
      result: current?.result,
      providerId: current?.providerId,
      providerText: current?.providerText,
      retryNextAt: 0,
      retryProviderId: "",
      retryProviderName: "",
      retryAttempt: retryMax,
      retryMax,
    })
  )
}

function commitAgents(
  context: ContinuationContext,
  agents: AnalysisAgentStatus[]
) {
  context.analysisAgentsRef.current = agents
  context.setAnalysisActivity((activity) => ({ ...activity, agents }))
}

function resetContinuationAgentsAfter(
  agents: AnalysisAgentStatus[],
  agentId: ContinuationAgentKey
) {
  const currentIndex = continuationAgentOrder.indexOf(agentId)
  return agents.filter(
    (agent) =>
      !isContinuationAgentKey(agent.id) ||
      continuationAgentOrder.indexOf(agent.id) <= currentIndex
  )
}

type ProjectSync = (
  project: NovelProject,
  force?: boolean,
  phase?: "draft" | "revise"
) => void

function createProjectSync(state: ContinuationWriteState): ProjectSync {
  return (project, force = false, phase = "draft") => {
    state.writingProject = project
    const chapter = project.chapters.at(-1)
    const now = Date.now()
    if (chapter && (force || now - state.lastPreviewAt >= 50)) {
      state.lastPreviewAt = now
      useContinuationPreviewStore.getState().setPreview({ chapter, phase })
    }
  }
}

function createWriteState(
  project: NovelProject,
  chapter: Chapter
): ContinuationWriteState {
  return {
    writingProject: project,
    title: chapter.title,
    content: "",
    draftRawContent: "",
    revisionRawContent: "",
    lastPreviewAt: 0,
    runningAgentId: "continuePlan",
    failedAgentId: "continuePlan",
    outputTokens: 0,
  }
}

function resetFailedDraft(
  state: ContinuationWriteState,
  chapter: Chapter,
  providerIndex: number,
  syncProject: ProjectSync
) {
  if (providerIndex === 0 || state.existingDraft) {
    return
  }
  state.title = chapter.title
  state.content = ""
  state.draftRawContent = ""
  syncProject(
    updateChapterContent(state.writingProject, chapter.id, {
      title: state.title,
      content: state.content,
    }),
    true
  )
}

function restoreExistingDraft(
  state: ContinuationWriteState,
  chapter: Chapter,
  syncProject: ProjectSync
) {
  if (!state.existingDraft) {
    return
  }
  state.title = state.existingDraft.title
  state.content = state.existingDraft.content
  syncProject(
    updateChapterContent(state.writingProject, chapter.id, {
      title: state.title,
      content: state.content,
    }),
    true
  )
}

function createContinuationPayload(
  settings: WorkspaceSettings,
  project: NovelProject,
  chapter: Chapter,
  activeCharacterIds: Set<string>,
  state: ContinuationWriteState,
  providerOverrideId?: string
) {
  return {
    mode: "continue",
    stream: true,
    providerOverrideId,
    // 切换模型时让服务端跳过已完成阶段，只从失败阶段继续。
    existingResults: {
      plan: state.existingPlan,
      draft: state.existingDraft,
      review: state.existingReview,
    },
    project: {
      name: project.name,
      targetWords: settings.targetWords,
      recentChapterCount: settings.recentChapterCount,
      continuePrompts: {
        continuePlan: settings.prompts.continuePlan,
        continueDraft: settings.prompts.continueDraft,
        continueReview: settings.prompts.continueReview,
        continueRevise: settings.prompts.continueRevise,
      },
      focusCharacterIds: settings.focusCharacterIds.filter((id) =>
        activeCharacterIds.has(id)
      ),
      memory: project.memory,
      recentChapters: project.chapters.slice(-settings.recentChapterCount),
      currentDraft: { title: chapter.title, content: "" },
    },
  }
}

function parseDraftPreview(fallbackTitle: string, raw: string) {
  const trimmed = raw.trim()
  const [firstLine = fallbackTitle, ...rest] = trimmed.split("\n")
  return {
    title: firstLine.replace(/^#+\s*/, "").trim() || fallbackTitle,
    content: rest.join("\n").trim() || trimmed,
  }
}

function parseContinuationEvent(line: string) {
  try {
    return JSON.parse(line) as ContinuationEvent
  } catch {
    throw new Error(`AI 流式返回非 JSON：${line.slice(0, 120)}`)
  }
}

function createContinuationActivity(): AnalysisActivity {
  const now = Date.now()
  return {
    status: "running",
    currentTitle: "准备续写",
    currentChapterIndex: 0,
    startedAt: now,
    chapterStartedAt: now,
    inputTokens: 0,
    outputTokens: 0,
    runStats: createEmptyRunStats(),
    agents: [],
    chapters: [],
    lastHighlights: [],
    logName: "",
  }
}
