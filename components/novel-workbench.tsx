"use client"

import * as diff from "diff"
import { saveAs } from "file-saver"
import {
  BookOpenIcon,
  BotIcon,
  ArrowLeftIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  BanIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  ChevronRightIcon,
  CheckCircle2Icon,
  CopyIcon,
  Trash2Icon,
  DownloadIcon,
  EyeIcon,
  EyeOffIcon,
  FileTextIcon,
  FolderOpenIcon,
  GripVerticalIcon,
  KeyRoundIcon,
  Loader2Icon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  PauseIcon,
  PlusIcon,
  RefreshCwIcon,
  SettingsIcon,
  SparklesIcon,
  SquareSplitVerticalIcon,
  XIcon,
  UploadIcon,
  UserIcon,
} from "lucide-react"
import Image from "next/image"
import {
  JsonView,
  allExpanded,
  collapseAllNested,
  darkStyles,
} from "react-json-view-lite"
import "react-json-view-lite/dist/index.css"
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type Ref,
} from "react"
import type { GroupImperativeHandle } from "react-resizable-panels"
import { toast } from "sonner"
import { useDebouncedCallback } from "use-debounce"

import {
  appendEmptyChapter,
  buildExportText,
  characterRoles,
  createEmptyMemory,
  mergeMemory,
  updateChapterContent,
  type CharacterProfile,
  type Memory,
  type MemoryItem,
  type MemoryItemStatus,
  type NovelProject,
} from "@/lib/novel"
import {
  useContinuationPreviewStore,
  useNovelStore,
} from "@/lib/novel-store"
import type {
  AiProvider,
  AppSettings,
  SceneKey,
  WebDAVSyncState,
  WorkspaceSettings,
  WorkspaceUiSettings,
} from "@/lib/app-settings"
import { defaultPrompts, defaultTemperatures } from "@/lib/constants/prompts"
import type { ModelAnalysisStat } from "@/lib/model-stats"
import { cn } from "@/lib/utils"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { Toggle } from "@/components/ui/toggle"
import { WebDAVSettings } from "@/components/webdav-settings"

type ProjectSummary = {
  id: string
  name: string
  sourceName: string
  workspacePath: string
  chapterCount: number
  updatedAt: string
}

type AiResponse = {
  mode: "chapterAnalyze" | "continue" | "memoryCompact"
  memory?: Memory
  draft?: { title: string; content: string }
  note?: string
  agents?: Array<{ id: string; label: string; elapsedMs: number }>
  agentResults?: ChapterAgentResults
  chapterFact?: SavedFactData
}

type SavedFactData = {
  chapterIds: string[]
  chapterRange: {
    startIndex: number
    endIndex: number
    startTitle: string
    endTitle: string
  }
  sourceHash: string
  extractorVersion: number
  fact: unknown
}

type AiErrorResponse = {
  error?: string
}

type WorkspaceState = {
  workspacePath: string
  knownWorkspacePaths: string[]
  knownWorkspaces?: WorkspaceCard[]
  locked: boolean
  source: "env" | "config" | "default"
}

type WorkspaceCard = {
  workspacePath: string
  title: string
  sourceName?: string
}

type MainTab =
  | "ai"
  | "characters"
  | "outline"
  | "style"
  | "timeline"
  | "unresolved"
  | "goldenFinger"
  | "worldbuilding"
  | "constraints"
  | "analysis"
  | "logs"
  | "facts"
  | "settings"
type SettingsTab =
  "models" | "scenes" | "prompts" | "analyze" | "writing" | "webdav"
type PanelLayout = {
  chapters: number
  editor: number
  memory: number
}
type PanelKey = keyof PanelLayout
type PanelVisibility = Record<PanelKey, boolean>

type AnalysisActivity = {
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

type AnalysisChapterRun = {
  id: string
  index: number
  title: string
  status: "pending" | "running" | "done" | "error" | "skipped"
  attempts: AnalysisChapterAttempt[]
}

type AnalysisChapterAttempt = {
  id: string
  providerIds: string[]
  providerLabel: string
  status: "running" | "done" | "error"
  startedAt: number
  finishedAt: number
  elapsedMs: number
  message: string
}

type AnalysisCompactRun = {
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

type AnalysisAgentStatus = {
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

type ChapterAgentKey = "plot" | "timeline" | "characters" | "setting" | "style"
type ContinuationAgentKey =
  "continuePlan" | "continueDraft" | "continueReview" | "continueRevise"
type RetryableAgentKey =
  ChapterAgentKey | ContinuationAgentKey | "memoryCompact" | "formatCleanup"
type ChapterAgentResults = Partial<Record<ChapterAgentKey, unknown>>
type AgentRetryWaiter = {
  agentId: ChapterAgentKey
  providerId: string
  ready: Promise<void>
}

const chapterAgentKeys: ChapterAgentKey[] = [
  "plot",
  "timeline",
  "characters",
  "setting",
  "style",
]
const continuationAgentOrder: ContinuationAgentKey[] = [
  "continuePlan",
  "continueDraft",
  "continueReview",
  "continueRevise",
]

type AnalysisRunStats = {
  count: number
  totalTokens: number
  totalMs: number
  maxTokens: number
  maxMs: number
}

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

type AnalysisError = {
  chapterLabel: string
  message: string
  retryCount: number
  maxRetries: number
  nextRetryAt: number
  skipped: boolean
  autoRetryProviderName?: string
}

type CharacterTextKey =
  | "name"
  | "summary"
  | "appearance"
  | "personality"
  | "motivation"
  | "status"
  | "firstSeen"
  | "lastSeen"

type CharacterListKey = "aliases" | "relationships" | "abilities" | "notes"

type MemoryItemKey =
  | "outline"
  | "style"
  | "timeline"
  | "unresolved"
  | "goldenFinger"
  | "worldbuilding"
  | "constraints"

const defaultPanelLayout: PanelLayout = {
  chapters: 20,
  editor: 40,
  memory: 40,
}

const panelLayoutStorageKey = "handy-novel-panel-layout"

const defaultPanelVisibility: PanelVisibility = {
  chapters: true,
  editor: true,
  memory: true,
}

const characterRoleOptions = characterRoles.map((role) => ({
  value: role,
  label: role,
}))

const mainNavItems: Array<{ value: MainTab; label: string; compact: boolean }> =
  [
    { value: "ai", label: "AI", compact: true },
    { value: "characters", label: "角色", compact: true },
    { value: "outline", label: "大纲", compact: false },
    { value: "style", label: "风格", compact: false },
    { value: "timeline", label: "时间线", compact: false },
    { value: "unresolved", label: "伏笔", compact: false },
    { value: "goldenFinger", label: "金手指", compact: false },
    { value: "worldbuilding", label: "世界观", compact: false },
    { value: "constraints", label: "约束", compact: false },
    { value: "logs", label: "日志", compact: false },
    { value: "facts", label: "事实", compact: false },
  ]

const sceneOptions: Array<{
  key: SceneKey
  label: string
  description: string
}> = [
  {
    key: "factExtract",
    label: "事实抽取 Agent",
    description: "把当前批次原文整理成结构化事实包。",
  },
  {
    key: "plotAnalyze",
    label: "剧情 Agent",
    description: "处理大纲推进和剧情摘要。",
  },
  {
    key: "timelineAnalyze",
    label: "时间线 Agent",
    description: "处理时间线节点、事件顺序和因果承接。",
  },
  {
    key: "characterAnalyze",
    label: "角色 Agent",
    description: "处理角色身份、关系、能力和状态。",
  },
  {
    key: "settingAnalyze",
    label: "设定 Agent",
    description: "处理伏笔、金手指、世界观和约束。",
  },
  {
    key: "styleAnalyze",
    label: "风格 Agent",
    description: "处理文本风格、叙事节奏和表达习惯。",
  },
  {
    key: "memoryCompact",
    label: "记忆梳理 Agent",
    description: "处理手动或自动记忆梳理。",
  },
  {
    key: "continuePlan",
    label: "章节规划 Agent",
    description: "处理下一章关键节拍规划。",
  },
  {
    key: "continueDraft",
    label: "正文续写 Agent",
    description: "处理下一章正文生成。",
  },
  {
    key: "continueReview",
    label: "续写自检 Agent",
    description: "检查正文承接、设定和计划一致性。",
  },
  {
    key: "continueRevise",
    label: "续写修订 Agent",
    description: "仅在自检发现严重问题时修订正文。",
  },
  {
    key: "formatCleanup",
    label: "格式整理 Agent",
    description: "整理章节格式，不修改内容。",
  },
]

const promptOptions = sceneOptions.map(({ key, label, description }) => ({
  key,
  label: `${label}提示词`,
  description,
}))
const modelSceneOptions = sceneOptions

const defaultSettings: AppSettings = {
  providers: [
    {
      id: "默认模型",
      name: "默认 OpenAI",
      apiKey: "",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
      enabled: true,
    },
  ],
  sceneProviderIds: {
    factExtract: "默认模型",
    plotAnalyze: "默认模型",
    timelineAnalyze: "默认模型",
    characterAnalyze: "默认模型",
    settingAnalyze: "默认模型",
    styleAnalyze: "默认模型",
    memoryCompact: "默认模型",
    continuePlan: "默认模型",
    continueDraft: "默认模型",
    continueReview: "默认模型",
    continueRevise: "默认模型",
    formatCleanup: "默认模型",
  },
  prompts: defaultPrompts,
  recentChapterCount: 3,
  targetWords: 3000,
  continueChapterCount: 1,
  autoAnalyzeRecentChapters: true,
  analyzeChapterBatchCount: 10,
  memoryCompactChapterInterval: 10,
  analyzeRetryDelaySeconds: 10,
  webdav: {
    enabled: true,
    url: "",
    username: "",
    password: "",
  },
  webdavSync: {
    lastSyncTime: 0,
    lastSyncStatus: "idle",
    lastSyncMessage: "",
  },
}

const defaultWorkspaceSettings: WorkspaceSettings = {
  prompts: defaultSettings.prompts,
  temperatures: defaultTemperatures,
  recentChapterCount: defaultSettings.recentChapterCount,
  targetWords: defaultSettings.targetWords,
  continueChapterCount: defaultSettings.continueChapterCount,
  analyzeChapterBatchCount: defaultSettings.analyzeChapterBatchCount,
  memoryCompactChapterInterval: defaultSettings.memoryCompactChapterInterval,
  analyzeRetryDelaySeconds: defaultSettings.analyzeRetryDelaySeconds,
  focusCharacterIds: [],
  upload: {
    url: "",
    apiKey: "",
  },
  ui: {
    panelVisibility: defaultPanelVisibility,
    mainNavExpanded: false,
    chapterOrder: "asc",
    showChapterTitle: true,
    activeChapterId: "",
  },
}

export function NovelWorkbench() {
  const project = useNovelStore((state) => state.project)
  const setProject = useNovelStore((state) => state.setProject)
  const updateProject = useNovelStore((state) => state.updateProject)
  const resetStoredProject = useNovelStore((state) => state.resetProject)
  const [mainTab, setMainTab] = useState<MainTab>("ai")
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("models")
  const [isMainNavExpanded, setIsMainNavExpanded] = useState(true)
  const [selectedCharacterId, setSelectedCharacterId] = useState("")
  const [selectedChapterIds, setSelectedChapterIds] = useState<string[]>([])
  const [chapterSearch, setChapterSearch] = useState("")
  const [settings, setSettings] = useState<AppSettings>(defaultSettings)
  const [modelStats, setModelStats] = useState<
    Record<string, ModelAnalysisStat>
  >({})
  const [workspaceSettings, setWorkspaceSettings] = useState<WorkspaceSettings>(
    defaultWorkspaceSettings
  )
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [isCompacting, setIsCompacting] = useState(false)
  const [isAnalyzeStopping, setIsAnalyzeStopping] = useState(false)
  const [analysisProgress, setAnalysisProgress] = useState({
    done: 0,
    total: 0,
  })
  const [analysisActivity, setAnalysisActivity] = useState<AnalysisActivity>({
    status: "idle",
    currentTitle: "",
    currentChapterIndex: 0,
    startedAt: 0,
    chapterStartedAt: 0,
    inputTokens: 0,
    outputTokens: 0,
    runStats: createEmptyRunStats(),
    agents: [],
    chapters: [],
    compactions: [],
    lastHighlights: [],
    logName: "",
  })
  const [analysisError, setAnalysisError] = useState<AnalysisError | null>(null)
  const shouldStopAnalyzeRef = useRef(false)
  const agentRetryNowRef = useRef<
    Partial<Record<RetryableAgentKey, () => void>>
  >({})
  const chapterAgentResultsRef = useRef<ChapterAgentResults>({})
  const chapterFactRef = useRef<SavedFactData | undefined>(undefined)
  const countCharacterAppearancesRef = useRef(true)
  const analysisAgentsRef = useRef<AnalysisAgentStatus[]>([])
  const agentProviderAttemptsRef = useRef<
    Partial<Record<ChapterAgentKey, string[]>>
  >({})
  const [isWriting, setIsWriting] = useState(false)
  const [isLoadingFactsAnalysis, setIsLoadingFactsAnalysis] = useState(false)
  const [isFormatting, setIsFormatting] = useState(false)
  const [formatOriginalContents, setFormatOriginalContents] = useState<Record<string, string>>({})
  const [diffViewChapterId, setDiffViewChapterId] = useState<string | null>(null)
  const [isUploading, setIsUploading] = useState(false)
  const [isDeletingChapters, setIsDeletingChapters] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isSavingSettings, setIsSavingSettings] = useState(false)
  const [isChoosingWorkspace, setIsChoosingWorkspace] = useState(false)
  const [desktopApi, setDesktopApi] = useState<Window["novelDesktop"]>()
  const [workspaceState, setWorkspaceState] = useState<WorkspaceState | null>(
    null
  )
  const [hasEnteredWorkspace, setHasEnteredWorkspace] = useState(false)
  const [projectSummaries, setProjectSummaries] = useState<ProjectSummary[]>([])
  const [panelVisibility, setPanelVisibility] = useState<PanelVisibility>(
    defaultPanelVisibility
  )
  const [panelLayout, setPanelLayout] =
    useState<PanelLayout>(defaultPanelLayout)
  const panelGroupRef = useRef<GroupImperativeHandle | null>(null)

  const activeChapterId = useMemo(() => {
    if (!project) {
      return ""
    }

    if (
      project.activeChapterId &&
      project.chapters.some((chapter) => chapter.id === project.activeChapterId)
    ) {
      return project.activeChapterId
    }

    const savedActiveId = workspaceSettings.ui.activeChapterId
    if (
      savedActiveId &&
      project.chapters.some((chapter) => chapter.id === savedActiveId)
    ) {
      return savedActiveId
    }

    return project.activeChapterId
  }, [project, workspaceSettings.ui.activeChapterId])
  const activeChapter = useMemo(
    () =>
      project
        ? project.chapters.find((chapter) => chapter.id === activeChapterId)
        : undefined,
    [project, activeChapterId]
  )
  const selectedCharacter = useMemo(
    () =>
      project?.memory.characters.find(
        (character) => character.id === selectedCharacterId
      ) ?? project?.memory.characters[0],
    [project, selectedCharacterId]
  )
  const saveDraftLater = useDebouncedCallback((next: NovelProject) => {
    void saveProject(next, false)
  }, 800)
  const saveSettingsLater = useDebouncedCallback((next: AppSettings) => {
    void saveSettings(next, false)
  }, 800)

  const hasAnalyzedChapters = Boolean(project?.memory.analyzedChapterIds.length)
  const workspaceReady =
    hasEnteredWorkspace &&
    Boolean(workspaceState) &&
    workspaceState?.source !== "default"
  const knownWorkspaces =
    workspaceState?.knownWorkspaces ??
    workspaceState?.knownWorkspacePaths.map((workspacePath) => ({
      workspacePath,
      title: getWorkspaceName(workspacePath),
    })) ??
    []
  const visibleMainNavItems = isMainNavExpanded
    ? mainNavItems
    : mainNavItems.filter((item) => item.compact)
  const effectiveTargetWords = workspaceSettings.targetWords
  const effectiveRecentChapterCount = workspaceSettings.recentChapterCount
  const effectiveContinueChapterCount = workspaceSettings.continueChapterCount
  const effectiveAutoAnalyzeRecentChapters = settings.autoAnalyzeRecentChapters

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDesktopApi(window.novelDesktop)
    }, 0)
    void loadWorkspaceState()
    void loadSettings()
    void loadModelStats()
    void loadWorkspaceSettings()

    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    const savedLayout = readSavedPanelLayout()
    const nextLayout = savedLayout ?? defaultPanelLayout

    setPanelLayout(nextLayout)
    window.requestAnimationFrame(() => {
      applyPanelLayout(normalizePanelLayout(nextLayout, defaultPanelVisibility))
    })
  }, [])

  useEffect(() => {
    if (!project) {
      setSelectedChapterIds([])
      return
    }

    const chapterIds = new Set(project.chapters.map((chapter) => chapter.id))
    setSelectedChapterIds((current) =>
      current.filter((chapterId) => chapterIds.has(chapterId))
    )
  }, [project])

  async function importTxtFromWorkspace() {
    if (projectSummaries.length > 0) {
      toast("当前工作区已绑定 TXT")
      return
    }
    if (!desktopApi) {
      toast.error("请在桌面 App 中选择工作目录和 TXT")
      return
    }
    const workspacePath = workspaceState?.workspacePath
    if (!workspaceReady || !workspacePath) {
      toast.error("请先选择工作目录")
      return
    }

    const txtPath = await desktopApi.selectTxtFile(workspacePath)
    if (!txtPath) {
      return
    }

    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ txtPath }),
      })
      if (!response.ok) {
        throw new Error("import failed")
      }
      const data = (await response.json()) as { project: NovelProject }
      setProject(data.project)
      setMainTab("ai")
      await loadProjectSummaries()
      toast.success("TXT 已导入当前工作目录")
    } catch {
      toast.error("请选择当前工作目录内的 TXT")
    }
  }

  async function loadProjectSummaries() {
    const response = await fetch("/api/projects")
    const data = (await response.json()) as { projects?: ProjectSummary[] }
    const projects = data.projects ?? []
    setProjectSummaries(projects)
    return projects
  }

  async function loadWorkspaceState() {
    const response = await fetch("/api/workspace")
    const data = (await response.json()) as WorkspaceState
    setWorkspaceState(data)
  }

  async function loadSettings() {
    const response = await fetch("/api/settings")
    if (!response.ok) {
      return
    }
    setSettings((await response.json()) as AppSettings)
  }

  async function loadModelStats() {
    const response = await fetch("/api/model-stats")
    if (!response.ok) {
      setModelStats({})
      return
    }
    setModelStats((await response.json()) as Record<string, ModelAnalysisStat>)
  }

  async function loadWorkspaceSettings() {
    const response = await fetch("/api/workspace-settings")
    if (!response.ok) {
      setWorkspaceSettings(defaultWorkspaceSettings)
      applyWorkspaceUi(defaultWorkspaceSettings.ui)
      return
    }
    const data = (await response.json()) as WorkspaceSettings
    setWorkspaceSettings(data)
    applyWorkspaceUi(data.ui)
  }

  function applyWorkspaceUi(ui: WorkspaceUiSettings) {
    const nextVisibility = ui.panelVisibility

    setPanelVisibility(nextVisibility)
    setIsMainNavExpanded(ui.mainNavExpanded)
    window.requestAnimationFrame(() => {
      applyPanelLayout(normalizePanelLayout(panelLayout, nextVisibility))
    })
  }

  async function chooseWorkspace() {
    if (!desktopApi || workspaceState?.locked || isChoosingWorkspace) {
      return
    }

    setIsChoosingWorkspace(true)
    try {
      const workspacePath = await desktopApi.selectWorkspaceDir()
      if (!workspacePath) {
        return
      }

      await enterWorkspace(workspacePath)
    } finally {
      setIsChoosingWorkspace(false)
    }
  }

  async function enterWorkspace(workspacePath: string) {
    if (isChoosingWorkspace) {
      return
    }

    setIsChoosingWorkspace(true)
    try {
      if (workspaceState?.locked) {
        resetStoredProject()
        const projects = await loadProjectSummaries()
        await loadSettings()
        await loadModelStats()
        await loadWorkspaceSettings()
        if (projects[0]) {
          await loadProject(projects[0].id, false)
        }
        setHasEnteredWorkspace(true)
        return
      }

      const response = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspacePath }),
      })
      if (!response.ok) {
        throw new Error("workspace update failed")
      }

      const data = (await response.json()) as WorkspaceState
      setWorkspaceState(data)
      resetStoredProject()
      const projects = await loadProjectSummaries()
      await loadSettings()
      await loadModelStats()
      await loadWorkspaceSettings()
      if (projects[0]) {
        await loadProject(projects[0].id, false)
      }
      setHasEnteredWorkspace(true)
      toast.success(projects[0] ? "项目已加载" : "工作目录已切换")
    } catch {
      toast.error("工作目录切换失败")
    } finally {
      setIsChoosingWorkspace(false)
    }
  }

  async function removeWorkspaceCard(workspacePath: string) {
    if (isChoosingWorkspace) {
      return
    }

    setIsChoosingWorkspace(true)
    try {
      const response = await fetch("/api/workspace", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspacePath }),
      })
      if (!response.ok) {
        throw new Error("workspace remove failed")
      }

      const data = (await response.json()) as WorkspaceState
      setWorkspaceState(data)
      if (workspaceState?.workspacePath === workspacePath) {
        setHasEnteredWorkspace(false)
        resetStoredProject()
        setProjectSummaries([])
      }
      toast.success("工作区卡片已移除")
    } catch {
      toast.error("工作区移除失败")
    } finally {
      setIsChoosingWorkspace(false)
    }
  }

  async function loadProject(id: string, showToast = true) {
    const response = await fetch(`/api/projects/${id}`)
    if (!response.ok) {
      toast.error("项目加载失败")
      return
    }
    const data = (await response.json()) as { project: NovelProject }
    setProject(data.project)
    setMainTab("ai")
    if (showToast) {
      toast.success("项目已加载")
    }
  }

  async function saveProject(next: NovelProject, showToast = true) {
    setIsSaving(true)
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      })
      if (!response.ok) {
        throw new Error("save failed")
      }
      const data = (await response.json()) as { project: NovelProject }
      const currentProject = useNovelStore.getState().project
      const activeChapterId =
        currentProject?.id === data.project.id &&
        data.project.chapters.some(
          (chapter) => chapter.id === currentProject.activeChapterId
        )
          ? currentProject.activeChapterId
          : data.project.activeChapterId
      const savedProject = { ...data.project, activeChapterId }
      setProject(savedProject)
      await loadProjectSummaries()
      if (showToast) {
        toast.success("已沉淀到工作区")
      }
      return savedProject
    } catch {
      toast.error("保存到工作区失败")
      return next
    } finally {
      setIsSaving(false)
    }
  }

  async function saveSettings(next = settings, showToast = true) {
    setIsSavingSettings(true)
    try {
      const response = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      })
      if (!response.ok) {
        throw new Error("settings save failed")
      }
      const data = (await response.json()) as AppSettings
      if (showToast) {
        setSettings(data)
      }
      if (showToast) {
        toast.success("设置已保存到全局配置")
      }
    } catch {
      toast.error("设置保存失败")
    } finally {
      setIsSavingSettings(false)
    }
  }

  async function saveWorkspaceSettings(
    next = workspaceSettings,
    showToast = true
  ) {
    setIsSavingSettings(true)
    try {
      const response = await fetch("/api/workspace-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      })
      if (!response.ok) {
        throw new Error("workspace settings save failed")
      }
      const data = (await response.json()) as WorkspaceSettings
      setWorkspaceSettings(data)
      if (showToast) {
        toast.success("设置已保存到工作目录")
      }
    } catch {
      toast.error("工作目录设置保存失败")
    } finally {
      setIsSavingSettings(false)
    }
  }

  async function uploadChapters(chapterIds: string[]) {
    if (!project || isUploading) {
      return
    }

    const upload = workspaceSettings.upload
    if (!upload.url.trim() || !upload.apiKey.trim()) {
      toast.error("上传失败")
      return
    }

    const selectedIds = new Set(chapterIds)
    const chapters = project.chapters.filter((chapter) =>
      selectedIds.has(chapter.id)
    )
    if (chapters.length === 0) {
      toast.error("上传失败")
      return
    }

    setIsUploading(true)
    let currentProject = project
    const uploadedIds: string[] = []
    try {
      for (const [index, chapter] of chapters.entries()) {
        const response = await fetch("/api/upload-chapter", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: upload.url.trim(),
            apiKey: upload.apiKey.trim(),
            title: chapter.title,
            content: chapter.content,
          }),
        })

        if (!response.ok) {
          const data = (await response.json().catch(() => null)) as {
            error?: string
          } | null
          throw new Error(data?.error || `${chapter.title} 上传失败`)
        }

        uploadedIds.push(chapter.id)
        currentProject = {
          ...currentProject,
          chapters: currentProject.chapters.map((item) =>
            item.id === chapter.id
              ? { ...item, uploadedAt: new Date().toISOString() }
              : item
          ),
        }
        updateProject({ chapters: currentProject.chapters })
      }
      if (uploadedIds.length > 0) {
        await saveProject(currentProject, false)
        toast.success("上传成功")
      }
    } catch {
      if (uploadedIds.length > 0) {
        await saveProject(currentProject, false)
      }
      toast.error("上传失败")
    } finally {
      setIsUploading(false)
    }
  }

  async function deleteChapters(chapterIds: string[]) {
    if (!project || isDeletingChapters || isWriting || isAnalyzing) {
      return
    }

    const deleteIds = new Set(chapterIds)
    const chapters = project.chapters.filter((chapter) =>
      deleteIds.has(chapter.id)
    )
    if (chapters.length === 0) {
      toast.warning("请选择要删除的章节")
      return
    }

    const remainingChapters = project.chapters.filter(
      (chapter) => !deleteIds.has(chapter.id)
    )
    if (remainingChapters.length === 0) {
      toast.error("至少保留一章")
      return
    }

    const confirmed = window.confirm(
      chapters.length === 1
        ? `确定删除「${chapters[0].title}」吗？`
        : `确定删除选中的 ${chapters.length} 章吗？`
    )
    if (!confirmed) {
      return
    }

    const firstDeletedIndex = project.chapters.findIndex((chapter) =>
      deleteIds.has(chapter.id)
    )
    const nextActiveChapterId = deleteIds.has(project.activeChapterId)
      ? remainingChapters[
          Math.min(Math.max(firstDeletedIndex, 0), remainingChapters.length - 1)
        ]?.id || remainingChapters[0].id
      : project.activeChapterId
    const sourceChapterIds = new Set(
      project.chapters
        .slice(0, project.sourceChapterCount ?? project.chapters.length)
        .map((chapter) => chapter.id)
    )
    const nextProject: NovelProject = {
      ...project,
      chapters: remainingChapters,
      sourceChapterCount: remainingChapters.filter((chapter) =>
        sourceChapterIds.has(chapter.id)
      ).length,
      activeChapterId: nextActiveChapterId,
      memory: {
        ...project.memory,
        analyzedChapterIds: project.memory.analyzedChapterIds.filter(
          (chapterId) => !deleteIds.has(chapterId)
        ),
      },
      updatedAt: new Date().toISOString(),
    }

    setIsDeletingChapters(true)
    try {
      const savedProject = await saveProject(nextProject, false)
      if (savedProject !== nextProject) {
        setSelectedChapterIds((current) =>
          current.filter((chapterId) => !deleteIds.has(chapterId))
        )
        toast.success(`已删除 ${chapters.length} 章`)
      }
    } finally {
      setIsDeletingChapters(false)
    }
  }

  async function analyzeChapters(
    chapterIds?: string[],
    chapterFact?: SavedFactData,
    replaceMemory = false
  ) {
    if (!project || isAnalyzing) {
      return
    }
    if (replaceMemory && !isMemoryEmpty(project.memory)) {
      toast.error("当前已有记忆，不能使用事实分析")
      return
    }

    const sourceChapters = project.chapters.slice(0, project.sourceChapterCount)
    const selectedIds = new Set(chapterIds ?? [])
    const autoBatchCount = Math.max(
      1,
      workspaceSettings.analyzeChapterBatchCount
    )
    const compactInterval = Math.max(
      1,
      workspaceSettings.memoryCompactChapterInterval
    )
    const retryDelayMs =
      Math.max(1, workspaceSettings.analyzeRetryDelaySeconds) * 1000
    const pendingCandidates =
      selectedIds.size > 0
        ? sourceChapters.filter((chapter) => selectedIds.has(chapter.id))
        : sourceChapters.filter(
            (chapter) => !project.memory.analyzedChapterIds.includes(chapter.id)
          )
    const pending = pendingCandidates
    if (pending.length === 0) {
      toast("没有待搜刮章节")
      return
    }

    setIsAnalyzing(true)
    setIsAnalyzeStopping(false)
    shouldStopAnalyzeRef.current = false
    setAnalysisProgress({ done: 0, total: pending.length })
    setAnalysisError(null)
    analysisAgentsRef.current = []
    chapterFactRef.current = chapterFact
    countCharacterAppearancesRef.current = replaceMemory || !chapterFact
    agentRetryNowRef.current = {}
    agentProviderAttemptsRef.current = {}
    setAnalysisActivity({
      status: "running",
      currentTitle: pending[0]?.title ?? "",
      currentChapterIndex: pending[0]?.index ?? 0,
      startedAt: Date.now(),
      chapterStartedAt: Date.now(),
      inputTokens: 0,
      outputTokens: 0,
      runStats: createEmptyRunStats(),
      agents: [],
      chapters: pending.map((chapter) => createChapterRun(chapter)),
      compactions: [],
      lastHighlights: [],
      logName: "",
    })
    let current = replaceMemory
      ? { ...project, memory: createEmptyMemory() }
      : project
    let hasSkippedChapter = false
    let successfulAnalyzeRunsSinceCompact = 0
    let completedChapters = 0
    const batches = chapterFact
      ? [pending]
      : createChapterBatches(pending, autoBatchCount)

    try {
      for (const batch of batches) {
        const nextProject = await analyzeChapterBatchWithRetry(
          current,
          batch,
          completedChapters,
          pending.length,
          retryDelayMs
        )
        completedChapters += batch.length
        setAnalysisProgress({ done: completedChapters, total: pending.length })

        if (nextProject) {
          current = nextProject
          successfulAnalyzeRunsSinceCompact += 1
          if (
            !replaceMemory &&
            successfulAnalyzeRunsSinceCompact >= compactInterval
          ) {
            current = await compactMemoryAndSave(current, "auto")
            successfulAnalyzeRunsSinceCompact -= compactInterval
          }
        } else if (!shouldStopAnalyzeRef.current) {
          hasSkippedChapter = true
        }
        if (shouldStopAnalyzeRef.current) {
          setAnalysisActivity((activity) => ({
            ...activity,
            status: "stopping",
          }))
          toast("已暂停 AI 搜刮")
          break
        }
      }
      if (!shouldStopAnalyzeRef.current) {
        setAnalysisActivity((activity) => ({ ...activity, status: "done" }))
        toast.success(
          hasSkippedChapter ? "AI 搜刮完成，部分章节已跳过" : "AI 搜刮完成"
        )
      }
    } catch {
      setAnalysisActivity((activity) => ({ ...activity, status: "done" }))
    } finally {
      setIsAnalyzing(false)
      setIsAnalyzeStopping(false)
      shouldStopAnalyzeRef.current = false
      agentRetryNowRef.current = {}
    }
  }

  async function analyzeChapterBatchWithRetry(
    current: NovelProject,
    chapters: NovelProject["chapters"],
    done: number,
    total: number,
    retryDelayMs: number
  ) {
    if (shouldStopAnalyzeRef.current) {
      return null
    }

    analysisAgentsRef.current = []
    chapterAgentResultsRef.current = {}
    agentRetryNowRef.current = {}
    agentProviderAttemptsRef.current = {}
    setAnalysisError(null)
    setAnalysisProgress({ done, total })

    try {
      return await analyzeChapterBatchAndSave(current, chapters, retryDelayMs)
    } catch (error) {
      if (shouldStopAnalyzeRef.current) {
        return null
      }

      const chapterLabel = getChapterBatchLabel(chapters)
      const message = cleanChapterBatchError(
        error instanceof Error ? error.message : "本批次搜刮失败，结果未保存",
        chapters
      )
      const saved = await retryFailedAgentsForChapterBatch(
        current,
        chapters,
        retryDelayMs
      )

      if (saved) {
        return saved
      }
      if (shouldStopAnalyzeRef.current) {
        return null
      }

      const retryMax = getAvailableProviders(settings.providers).length
      setAnalysisError({
        chapterLabel,
        message,
        retryCount: retryMax,
        maxRetries: retryMax,
        nextRetryAt: 0,
        skipped: true,
      })
      markChapterBatchSkipped(chapters.map((chapter) => chapter.id))
      if (total === 1) {
        throw new Error(`${chapterLabel} 可用模型均失败，本批次结果未保存`)
      }
      return null
    }
  }

  function startChapterBatchAttempt(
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

    setAnalysisActivity((activity) => {
      const existingIds = new Set(activity.chapters.map((item) => item.id))
      const nextChapters = [
        ...activity.chapters,
        ...chapters
          .filter((chapter) => !existingIds.has(chapter.id))
          .map((chapter) => createChapterRun(chapter)),
      ]

      return {
        ...activity,
        chapters: nextChapters.map((item) =>
          chapterIds.has(item.id)
            ? {
                ...item,
                status: "running",
                attempts: [...item.attempts, attempt],
              }
            : item
        ),
      }
    })

    return attemptId
  }

  function finishChapterBatchAttempt(
    chapterIds: string[],
    attemptId: string,
    status: "done" | "error",
    message: string
  ) {
    const finishedAt = Date.now()
    const targetIds = new Set(chapterIds)

    setAnalysisActivity((activity) => ({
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

  function markChapterBatchSkipped(chapterIds: string[]) {
    const targetIds = new Set(chapterIds)

    setAnalysisActivity((activity) => ({
      ...activity,
      chapters: activity.chapters.map((chapter) =>
        targetIds.has(chapter.id) ? { ...chapter, status: "skipped" } : chapter
      ),
    }))
  }

  function startCompactRun(
    current: NovelProject,
    source: "auto" | "manual",
    startedAt: number
  ) {
    const latestAnalyzedChapterId = current.memory.analyzedChapterIds.at(-1)
    const afterChapter = current.chapters.find(
      (chapter) => chapter.id === latestAnalyzedChapterId
    )
    const compactRun: AnalysisCompactRun = {
      id: `compact-${startedAt}`,
      source,
      afterChapterIndex: afterChapter?.index ?? 0,
      afterChapterTitle: afterChapter?.title ?? "",
      analyzedCount: current.memory.analyzedChapterIds.length,
      status: "running",
      startedAt,
      finishedAt: 0,
      elapsedMs: 0,
      message: "梳理中",
    }

    setAnalysisActivity((activity) => ({
      ...activity,
      compactions: [...activity.compactions, compactRun],
    }))

    return compactRun.id
  }

  function finishCompactRun(
    compactRunId: string,
    status: "done" | "error",
    message: string
  ) {
    const finishedAt = Date.now()

    setAnalysisActivity((activity) => ({
      ...activity,
      compactions: activity.compactions.map((compact) =>
        compact.id === compactRunId
          ? {
              ...compact,
              status,
              finishedAt,
              elapsedMs: finishedAt - compact.startedAt,
              message,
            }
          : compact
      ),
    }))
  }

  async function analyzeChapterBatchAndSave(
    current: NovelProject,
    chapters: NovelProject["chapters"],
    retryDelayMs: number
  ) {
    const batchLabel = getChapterBatchLabel(chapters)
    const chapterIds = chapters.map((chapter) => chapter.id)
    const savedFact = getFactForChapters(chapterFactRef.current, chapters)
    const requestPayload = {
      mode: "chapterAnalyze",
      stream: true,
      project: {
        id: current.id,
        name: current.name,
        memory: current.memory,
        chapters: getFactRequestChapters(chapters, savedFact),
      },
      chapterFact: savedFact,
      countCharacterAppearances: countCharacterAppearancesRef.current,
    }
    const startedAt = Date.now()
    const inputTokens = estimateTokens(requestPayload)
    const nextAgents: AnalysisAgentStatus[] = []
    const attemptProviderIds = getAnalyzeAttemptProviderIds(
      undefined,
      undefined,
      settings.sceneProviderIds,
      settings.providers
    )
    rememberAgentProviderAttempts(chapterAgentKeys)
    const attemptId = startChapterBatchAttempt(
      chapters,
      attemptProviderIds,
      getAnalyzeAttemptProviderLabel(attemptProviderIds, settings.providers)
    )
    const recordedAgentStats = new Set<ChapterAgentKey>()
    analysisAgentsRef.current = nextAgents

    setAnalysisActivity((activity) => {
      return {
        ...activity,
        status: shouldStopAnalyzeRef.current ? "stopping" : "running",
        currentTitle: batchLabel,
        currentChapterIndex: chapters[0]?.index ?? 0,
        chapterStartedAt: startedAt,
        inputTokens: activity.inputTokens + inputTokens,
        agents: nextAgents,
        logName: getChapterBatchLogName(chapters),
      }
    })
    chapterAgentResultsRef.current = {}

    try {
      const response = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestPayload),
      })
      if (!response.ok) {
        const message = await readResponseError(response)
        throw new Error(
          cleanChapterBatchError(
            message || `${batchLabel} 搜刮失败，本批次结果未保存`,
            chapters
          )
        )
      }
      if (!response.body) {
        throw new Error(`${batchLabel} 搜刮结果为空，本批次结果未保存`)
      }

      const data = await readAnalyzeStream(
        response,
        chapters,
        undefined,
        recordedAgentStats,
        {
          current,
          retryDelayMs,
        },
        Math.ceil(inputTokens / chapterAgentKeys.length)
      )
      if (data.mode !== "chapterAnalyze" || !data.memory) {
        throw new Error(`${batchLabel} 搜刮结果异常，本批次结果未保存`)
      }

      const outputTokens = estimateTokens(data)
      setAnalysisActivity((activity) => ({
        ...activity,
        outputTokens: activity.outputTokens + outputTokens,
        runStats: addRunStat(
          activity.runStats,
          inputTokens + outputTokens,
          Date.now() - startedAt
        ),
        lastHighlights: collectMemoryHighlights(data.memory),
        logName: getChapterBatchLogName(chapters),
      }))
      const memory = mergeMemory(current.memory, {
        ...data.memory,
        analyzedChapterIds: [
          ...(data.memory?.analyzedChapterIds ?? []),
          ...chapterIds,
        ],
      })
      const saved = await saveProject({ ...current, memory }, false)
      finishChapterBatchAttempt(chapterIds, attemptId, "done", "搜刮成功")

      return saved
    } catch (error) {
      if (recordedAgentStats.size === 0) {
        recordModelStats(
          attemptProviderIds,
          "error",
          Date.now() - startedAt,
          error instanceof Error ? error.message : "搜刮失败",
          { inputTokens }
        )
      }
      finishChapterBatchAttempt(
        chapterIds,
        attemptId,
        "error",
        error instanceof Error ? error.message : "搜刮失败"
      )
      throw error
    }
  }

  async function retryFailedAgentsForChapterBatch(
    current: NovelProject,
    chapters: NovelProject["chapters"],
    retryDelayMs: number
  ) {
    let latestData: AiResponse | null = null

    while (!shouldStopAnalyzeRef.current) {
      const retryAgents = getRetriableAgentIds().filter((agentId) =>
        Boolean(getNextAgentRetryProviderId(agentId))
      )
      if (retryAgents.length === 0) {
        break
      }

      const nextRetryAt = Date.now() + retryDelayMs
      const waiters: AgentRetryWaiter[] = retryAgents
        .map((agentId) => {
          const providerId = getNextAgentRetryProviderId(agentId)
          if (!providerId) {
            return null
          }

          scheduleAgentRetry(agentId, providerId, nextRetryAt)
          return {
            agentId,
            providerId,
            ready: waitAgentRetry(agentId, nextRetryAt),
          }
        })
        .filter((waiter): waiter is AgentRetryWaiter => Boolean(waiter))

      while (waiters.length > 0 && !shouldStopAnalyzeRef.current) {
        const ready = await Promise.race(
          waiters.map((waiter) => waiter.ready.then(() => waiter))
        )
        const index = waiters.indexOf(ready)
        if (index >= 0) {
          waiters.splice(index, 1)
        }
        if (shouldStopAnalyzeRef.current) {
          break
        }

        try {
          latestData = await retryChapterAgent(
            current,
            chapters,
            ready.agentId,
            ready.providerId
          )
        } catch {
          // 单个 Agent 失败后继续尝试它的下一个可用模型。
        }

        if (isChapterAgentComplete()) {
          return saveRetriedChapterBatch(current, chapters, latestData)
        }
      }
    }

    return null
  }

  async function retrySingleAgentWithProviders(
    current: NovelProject,
    chapters: NovelProject["chapters"],
    agentId: ChapterAgentKey,
    retryDelayMs: number
  ) {
    let latestData: AiResponse | null = null

    while (!shouldStopAnalyzeRef.current) {
      const providerId = getNextAgentRetryProviderId(agentId)
      if (!providerId) {
        break
      }

      const nextRetryAt = Date.now() + retryDelayMs
      scheduleAgentRetry(agentId, providerId, nextRetryAt)
      await waitAgentRetry(agentId, nextRetryAt)
      if (shouldStopAnalyzeRef.current) {
        break
      }

      try {
        latestData = await retryChapterAgent(
          current,
          chapters,
          agentId,
          providerId
        )
        return latestData
      } catch {
        // 当前模型失败后继续尝试该 Agent 的下一个可用模型。
      }
    }

    return latestData
  }

  function getRetriableAgentIds() {
    const failedAgents = getFailedAgentIds(analysisAgentsRef.current)
    if (failedAgents.length > 0) {
      return failedAgents
    }

    return chapterAgentKeys.filter(
      (agentId) => !chapterAgentResultsRef.current[agentId]
    )
  }

  function rememberAgentProviderAttempts(
    agentIds: ChapterAgentKey[],
    providerOverrideId?: string
  ) {
    for (const agentId of agentIds) {
      const providerId =
        providerOverrideId ??
        getAgentProviderId(
          agentId,
          settings.sceneProviderIds,
          settings.providers
        )
      if (!providerId) {
        continue
      }

      const currentAttempts = agentProviderAttemptsRef.current[agentId] ?? []
      if (!currentAttempts.includes(providerId)) {
        agentProviderAttemptsRef.current = {
          ...agentProviderAttemptsRef.current,
          [agentId]: [...currentAttempts, providerId],
        }
      }
    }
  }

  function getNextAgentRetryProviderId(agentId: ChapterAgentKey) {
    const providers = getAvailableProviders(settings.providers)
    if (providers.length === 0) {
      return undefined
    }

    const attempts = agentProviderAttemptsRef.current[agentId] ?? []
    const lastProviderId =
      attempts.at(-1) ??
      getAgentProviderId(agentId, settings.sceneProviderIds, settings.providers)
    const lastIndex = providers.findIndex(
      (provider) => provider.id === lastProviderId
    )
    const baseIndex = lastIndex >= 0 ? lastIndex : -1

    for (let offset = 1; offset <= providers.length; offset += 1) {
      const provider = providers[(baseIndex + offset) % providers.length]
      if (provider && !attempts.includes(provider.id)) {
        return provider.id
      }
    }

    return undefined
  }

  function scheduleAgentRetry(
    agentId: ChapterAgentKey,
    providerId: string,
    nextRetryAt: number
  ) {
    const provider = settings.providers.find((item) => item.id === providerId)
    const attempts = agentProviderAttemptsRef.current[agentId] ?? []
    const retryMax = getAvailableProviders(settings.providers).length
    const nextAgents = upsertAgentStatus(analysisAgentsRef.current, {
      id: agentId,
      label:
        analysisAgentsRef.current.find((agent) => agent.id === agentId)
          ?.label ?? getAgentLabel(agentId),
      description:
        analysisAgentsRef.current.find((agent) => agent.id === agentId)
          ?.description ?? "",
      status: "error",
      startedAt:
        analysisAgentsRef.current.find((agent) => agent.id === agentId)
          ?.startedAt ?? 0,
      finishedAt: Date.now(),
      elapsedMs:
        analysisAgentsRef.current.find((agent) => agent.id === agentId)
          ?.elapsedMs ?? 0,
      detail:
        analysisAgentsRef.current.find((agent) => agent.id === agentId)
          ?.detail ?? "执行失败",
      retryNextAt: nextRetryAt,
      retryProviderId: providerId,
      retryProviderName: provider ? getProviderName(provider) : providerId,
      retryAttempt: attempts.length + 1,
      retryMax,
    })
    analysisAgentsRef.current = nextAgents

    setAnalysisActivity((activity) => ({
      ...activity,
      agents: nextAgents,
    }))
  }

  function waitAgentRetry(agentId: RetryableAgentKey, nextRetryAt: number) {
    return new Promise<void>((resolve) => {
      const finish = () => {
        const { [agentId]: _finished, ...rest } = agentRetryNowRef.current
        agentRetryNowRef.current = rest
        resolve()
      }
      const timeout = window.setTimeout(
        finish,
        Math.max(0, nextRetryAt - Date.now())
      )
      agentRetryNowRef.current = {
        ...agentRetryNowRef.current,
        [agentId]: () => {
          window.clearTimeout(timeout)
          finish()
        },
      }
    })
  }

  async function retryChapterAgent(
    current: NovelProject,
    chapters: NovelProject["chapters"],
    agentId: ChapterAgentKey,
    providerId: string
  ) {
    const chapterIds = chapters.map((chapter) => chapter.id)
    const savedFact = getFactForChapters(chapterFactRef.current, chapters)
    const requestPayload = {
      mode: "chapterAnalyze",
      stream: true,
      agents: [agentId],
      agentResults: chapterAgentResultsRef.current,
      providerOverrideId: providerId,
      project: {
        id: current.id,
        name: current.name,
        memory: current.memory,
        chapters: getFactRequestChapters(chapters, savedFact),
      },
      chapterFact: savedFact,
      countCharacterAppearances: countCharacterAppearancesRef.current,
    }
    const startedAt = Date.now()
    const inputTokens = estimateTokens(requestPayload)
    const attemptId = startChapterBatchAttempt(
      chapters,
      [providerId],
      getAnalyzeAttemptProviderLabel([providerId], settings.providers)
    )
    const recordedAgentStats = new Set<ChapterAgentKey>()
    rememberAgentProviderAttempts([agentId], providerId)
    const nextAgents = markAgentsRetrying(
      analysisAgentsRef.current,
      [agentId],
      providerId,
      getProviderText(providerId, settings.providers)
    )
    analysisAgentsRef.current = nextAgents

    setAnalysisActivity((activity) => ({
      ...activity,
      status: shouldStopAnalyzeRef.current ? "stopping" : "running",
      chapterStartedAt: startedAt,
      inputTokens: activity.inputTokens + inputTokens,
      agents: nextAgents,
    }))

    try {
      const response = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestPayload),
      })
      if (!response.ok) {
        throw new Error((await readResponseError(response)) || "Agent 重试失败")
      }
      if (!response.body) {
        throw new Error("Agent 重试结果为空")
      }

      const data = await readAnalyzeStream(
        response,
        chapters,
        providerId,
        recordedAgentStats,
        undefined,
        inputTokens
      )
      if (data.mode !== "chapterAnalyze" || !data.memory) {
        throw new Error("Agent 重试结果异常")
      }

      const outputTokens = estimateTokens(data)
      setAnalysisActivity((activity) => ({
        ...activity,
        outputTokens: activity.outputTokens + outputTokens,
        runStats: addRunStat(
          activity.runStats,
          inputTokens + outputTokens,
          Date.now() - startedAt
        ),
        lastHighlights: collectMemoryHighlights(data.memory),
      }))
      finishChapterBatchAttempt(chapterIds, attemptId, "done", "Agent 重试完成")

      return data
    } catch (error) {
      const message = error instanceof Error ? error.message : "Agent 重试失败"
      if (!recordedAgentStats.has(agentId)) {
        recordModelStats(
          [providerId],
          "error",
          Date.now() - startedAt,
          message,
          { inputTokens }
        )
      }
      const nextAgents = upsertAgentStatus(analysisAgentsRef.current, {
        id: agentId,
        label:
          analysisAgentsRef.current.find((agent) => agent.id === agentId)
            ?.label ?? getAgentLabel(agentId),
        description:
          analysisAgentsRef.current.find((agent) => agent.id === agentId)
            ?.description ?? "",
        status: "error",
        startedAt,
        finishedAt: Date.now(),
        elapsedMs: Date.now() - startedAt,
        detail: message,
        providerId,
        providerText:
          analysisAgentsRef.current.find((agent) => agent.id === agentId)
            ?.providerText ?? getProviderText(providerId, settings.providers),
        retryNextAt: 0,
        retryProviderId: "",
        retryProviderName: "",
      })
      analysisAgentsRef.current = nextAgents
      setAnalysisActivity((activity) => ({
        ...activity,
        agents: nextAgents,
      }))
      finishChapterBatchAttempt(chapterIds, attemptId, "error", message)
      throw error
    }
  }

  function isChapterAgentComplete() {
    return chapterAgentKeys.every(
      (agentId) => chapterAgentResultsRef.current[agentId]
    )
  }

  async function saveRetriedChapterBatch(
    current: NovelProject,
    chapters: NovelProject["chapters"],
    data: AiResponse | null
  ) {
    if (!data?.memory) {
      return null
    }

    const memory = mergeMemory(current.memory, {
      ...data.memory,
      analyzedChapterIds: [
        ...(data.memory.analyzedChapterIds ?? []),
        ...chapters.map((chapter) => chapter.id),
      ],
    })
    const saved = await saveProject({ ...current, memory }, false)
    setAnalysisActivity((activity) => ({
      ...activity,
      lastHighlights: collectMemoryHighlights(memory),
    }))

    return saved
  }

  async function buildChapterDataFromAgentResults(
    current: NovelProject,
    chapters: NovelProject["chapters"]
  ) {
    const response = await fetch("/api/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "chapterAnalyze",
        agents: [],
        agentResults: chapterAgentResultsRef.current,
        chapterFact: getFactForChapters(chapterFactRef.current, chapters),
        countCharacterAppearances: countCharacterAppearancesRef.current,
        project: {
          id: current.id,
          name: current.name,
          memory: current.memory,
          chapters,
        },
      }),
    })
    const data = (await response.json()) as AiResponse & AiErrorResponse
    if (!response.ok || data.mode !== "chapterAnalyze" || !data.memory) {
      throw new Error(data.error || "Agent 重试结果合并失败")
    }

    return data
  }

  async function readAnalyzeStream(
    response: Response,
    chapters: NovelProject["chapters"],
    providerOverrideId?: string,
    recordedAgentStats = new Set<ChapterAgentKey>(),
    immediateRetry?: {
      current: NovelProject
      retryDelayMs: number
    },
    statsInputTokens = 0
  ) {
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    let buffer = ""
    let finalData: AiResponse | null = null
    const activeRetryPromises = new Map<
      ChapterAgentKey,
      Promise<AiResponse | null>
    >()

    while (true) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split("\n")
      buffer = lines.pop() ?? ""

      for (const line of lines) {
        if (!line.trim()) {
          continue
        }
        const event = parseAnalyzeEvent(line)

        if (event.type === "agentStart") {
          const providerId =
            event.agent && isChapterAgentKey(event.agent)
              ? getAgentProviderId(
                  event.agent,
                  settings.sceneProviderIds,
                  settings.providers,
                  providerOverrideId
                )
              : ""
          const providerText =
            event.agent && isChapterAgentKey(event.agent)
              ? getAgentProviderText(
                  event.agent,
                  settings.sceneProviderIds,
                  settings.providers,
                  providerOverrideId
                )
              : ""
          const nextAgents = upsertAgentStatus(analysisAgentsRef.current, {
            id: event.agent ?? "",
            label: event.label ?? "Agent",
            description: event.description ?? "",
            status: "running",
            startedAt: Date.now(),
            finishedAt: 0,
            elapsedMs: 0,
            detail: "运行中",
            providerId,
            providerText,
            retryNextAt: 0,
            retryProviderId: "",
            retryProviderName: "",
          })
          analysisAgentsRef.current = nextAgents

          setAnalysisActivity((activity) => ({
            ...activity,
            agents: nextAgents,
          }))
        }
        if (event.type === "agentDone") {
          if (event.agent === "factExtract" && isSavedFactData(event.result)) {
            chapterFactRef.current = event.result
          }
          if (event.agent && isChapterAgentKey(event.agent)) {
            chapterAgentResultsRef.current = {
              ...chapterAgentResultsRef.current,
              [event.agent]: event.result,
            }
          }
          const currentAgent = analysisAgentsRef.current.find(
            (agent) => agent.id === event.agent
          )
          const nextAgents = upsertAgentStatus(analysisAgentsRef.current, {
            id: event.agent ?? "",
            label: event.label ?? "Agent",
            description: currentAgent?.description ?? "",
            status: "done",
            startedAt: currentAgent?.startedAt ?? 0,
            finishedAt: Date.now(),
            elapsedMs: event.elapsedMs ?? 0,
            detail: getAgentDetail(event.result),
            request: event.request,
            result: event.result,
            providerId:
              currentAgent?.providerId ||
              (event.agent && isChapterAgentKey(event.agent)
                ? getAgentProviderId(
                    event.agent,
                    settings.sceneProviderIds,
                    settings.providers,
                    providerOverrideId
                  )
                : ""),
            providerText:
              currentAgent?.providerText ??
              (event.agent && isChapterAgentKey(event.agent)
                ? getAgentProviderText(
                    event.agent,
                    settings.sceneProviderIds,
                    settings.providers,
                    providerOverrideId
                  )
                : ""),
            retryNextAt: 0,
            retryProviderId: "",
            retryProviderName: "",
            retryAttempt: 0,
            retryMax: 0,
          })
          analysisAgentsRef.current = nextAgents
          if (event.agent && isChapterAgentKey(event.agent)) {
            const agentOutputTokens = estimateTokens(event.result)
            recordModelStats(
              [
                getAgentProviderId(
                  event.agent,
                  settings.sceneProviderIds,
                  settings.providers,
                  providerOverrideId
                ),
              ],
              "done",
              event.elapsedMs ?? 0,
              `${event.label ?? "Agent"} 完成`,
              {
                inputTokens: statsInputTokens,
                outputTokens: agentOutputTokens,
              }
            )
            recordedAgentStats.add(event.agent)
          }

          setAnalysisActivity((activity) => ({
            ...activity,
            agents: nextAgents,
          }))
        }
        if (event.type === "agentError") {
          const currentAgent = analysisAgentsRef.current.find(
            (agent) => agent.id === event.agent
          )
          const retryAttempt =
            event.agent && isChapterAgentKey(event.agent)
              ? (agentProviderAttemptsRef.current[event.agent]?.length ?? 0)
              : 0
          const retryMax = getAvailableProviders(settings.providers).length
          const nextAgents = upsertAgentStatus(analysisAgentsRef.current, {
            id: event.agent ?? "",
            label: event.label ?? "Agent",
            description: currentAgent?.description ?? "",
            status: "error",
            startedAt: currentAgent?.startedAt ?? 0,
            finishedAt: Date.now(),
            elapsedMs: 0,
            detail: event.error ?? "执行失败",
            providerId:
              currentAgent?.providerId ||
              (event.agent && isChapterAgentKey(event.agent)
                ? getAgentProviderId(
                    event.agent,
                    settings.sceneProviderIds,
                    settings.providers,
                    providerOverrideId
                  )
                : ""),
            providerText:
              currentAgent?.providerText ??
              (event.agent && isChapterAgentKey(event.agent)
                ? getAgentProviderText(
                    event.agent,
                    settings.sceneProviderIds,
                    settings.providers,
                    providerOverrideId
                  )
                : ""),
            retryNextAt: 0,
            retryProviderId: "",
            retryProviderName: "",
            retryAttempt,
            retryMax,
          })
          analysisAgentsRef.current = nextAgents
          if (event.agent && isChapterAgentKey(event.agent)) {
            recordModelStats(
              [
                getAgentProviderId(
                  event.agent,
                  settings.sceneProviderIds,
                  settings.providers,
                  providerOverrideId
                ),
              ],
              "error",
              0,
              event.error ?? "执行失败",
              { inputTokens: statsInputTokens }
            )
            recordedAgentStats.add(event.agent)
          }

          setAnalysisActivity((activity) => ({
            ...activity,
            agents: nextAgents,
          }))
          if (
            immediateRetry &&
            event.agent &&
            isChapterAgentKey(event.agent) &&
            !activeRetryPromises.has(event.agent)
          ) {
            activeRetryPromises.set(
              event.agent,
              retrySingleAgentWithProviders(
                immediateRetry.current,
                chapters,
                event.agent,
                immediateRetry.retryDelayMs
              )
            )
          }
        }
        if (event.type === "error") {
          if (activeRetryPromises.size > 0 && immediateRetry) {
            await Promise.allSettled(activeRetryPromises.values())
            if (isChapterAgentComplete()) {
              return buildChapterDataFromAgentResults(
                immediateRetry.current,
                chapters
              )
            }
          }
          const failedRunningAgents = analysisAgentsRef.current.filter(
            (agent) => agent.status === "running" && isChapterAgentKey(agent.id)
          )
          for (const agent of failedRunningAgents) {
            recordModelStats(
              [
                getAgentProviderId(
                  agent.id as ChapterAgentKey,
                  settings.sceneProviderIds,
                  settings.providers,
                  providerOverrideId
                ),
              ],
              "error",
              agent.startedAt ? Date.now() - agent.startedAt : 0,
              event.error ?? "执行失败",
              { inputTokens: statsInputTokens }
            )
            recordedAgentStats.add(agent.id as ChapterAgentKey)
          }
          const nextAgents = analysisAgentsRef.current.map((agent) =>
            agent.status === "running"
              ? {
                  ...agent,
                  status: "error" as const,
                  finishedAt: Date.now(),
                  detail: event.error ?? "执行失败",
                  providerText: agent.providerText ?? "",
                }
              : agent
          )
          analysisAgentsRef.current = nextAgents

          setAnalysisActivity((activity) => ({
            ...activity,
            agents: nextAgents,
          }))
          throw new Error(
            cleanChapterBatchError(
              event.error || "本批次搜刮失败，结果未保存",
              chapters
            )
          )
        }
        if (event.type === "done") {
          if (isSavedFactData(event.chapterFact)) {
            chapterFactRef.current = event.chapterFact
          }
          finalData = {
            ...(event as AiResponse),
            agentResults: chapterAgentResultsRef.current,
          }
        }
      }
    }

    if (!finalData) {
      throw new Error(
        `${getChapterBatchLabel(chapters)} 搜刮结果为空，本批次结果未保存`
      )
    }

    return finalData
  }

  async function compactMemoryManually() {
    if (!project || isAnalyzing || isWriting || isCompacting) {
      return
    }

    const saved = await compactMemoryAndSave(project, "manual")
    setProject(saved)
  }

  async function analyzeAllFacts() {
    if (!project || !isMemoryEmpty(project.memory)) {
      toast.error("仅无记忆项目可以使用事实分析")
      return
    }
    if (isAnalyzing || isWriting || isCompacting || isFormatting) {
      toast.error("请等待当前 AI 任务完成")
      return
    }

    setIsLoadingFactsAnalysis(true)
    try {
      const response = await fetch("/api/facts?merged=1")
      const data = (await response.json()) as {
        data?: unknown
        error?: string
      }
      if (!response.ok || !isSavedFactData(data.data)) {
        throw new Error(data.error || "全部事实合并失败")
      }

      const factIds = new Set(data.data.chapterIds)
      const chapterIds = project.chapters
        .slice(0, project.sourceChapterCount)
        .filter((chapter) => factIds.has(chapter.id))
        .map((chapter) => chapter.id)
      if (chapterIds.length !== factIds.size) {
        throw new Error("部分事实对应的章节已不存在")
      }

      await analyzeChapters(
        chapterIds,
        { ...data.data, chapterIds },
        true
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "事实分析失败")
    } finally {
      setIsLoadingFactsAnalysis(false)
    }
  }

  async function retryAgent(agentId: string, providerOverrideId?: string) {
    if (!project) {
      return
    }

    if (isWriting) {
      if (isContinuationAgentKey(agentId)) {
        const retryNow = agentRetryNowRef.current[agentId]
        if (retryNow) {
          retryNow()
          toast("已开始重试当前续写 Agent")
        }
      }
      return
    }

    if (agentId === "memoryCompact") {
      if (isCompacting) {
        const retryNow = agentRetryNowRef.current.memoryCompact
        if (retryNow) {
          retryNow()
          toast("已开始重试记忆梳理 Agent")
        }
      }
      return
    }

    if (isCompacting || !isChapterAgentKey(agentId)) {
      return
    }

    if (isAnalyzing) {
      const retryNow = agentRetryNowRef.current[agentId]
      if (retryNow) {
        retryNow()
        toast("已开始重试当前 Agent")
      }
      return
    }

    const runChapterIds = new Set(
      analysisActivity.chapters.map((chapter) => chapter.id)
    )
    const chapters = project.chapters.filter((chapter) =>
      runChapterIds.has(chapter.id)
    )
    const fallbackChapter = project.chapters.find(
      (item) => item.index === analysisActivity.currentChapterIndex
    )
    const retryChapters =
      chapters.length > 0 ? chapters : fallbackChapter ? [fallbackChapter] : []
    if (retryChapters.length === 0) {
      toast.error("没有可重试的章节")
      return
    }

    const savedFact = getFactForChapters(
      chapterFactRef.current,
      retryChapters
    )
    const requestPayload = {
      mode: "chapterAnalyze",
      stream: true,
      agents: [agentId],
      agentResults: chapterAgentResultsRef.current,
      providerOverrideId,
      project: {
        id: project.id,
        name: project.name,
        memory: project.memory,
        chapters: getFactRequestChapters(retryChapters, savedFact),
      },
      chapterFact: savedFact,
      countCharacterAppearances: countCharacterAppearancesRef.current,
    }
    const startedAt = Date.now()
    const inputTokens = estimateTokens(requestPayload)
    const retryProviderIds = providerOverrideId
      ? [providerOverrideId]
      : [
          getAgentProviderId(
            agentId,
            settings.sceneProviderIds,
            settings.providers
          ),
        ]
    const recordedAgentStats = new Set<ChapterAgentKey>()
    const nextAgents = markAgentsRetrying(
      analysisAgentsRef.current,
      [agentId],
      retryProviderIds[0],
      getProviderText(retryProviderIds[0], settings.providers)
    )
    analysisAgentsRef.current = nextAgents

    setAnalysisActivity((activity) => {
      return {
        ...activity,
        status: "running",
        chapterStartedAt: startedAt,
        inputTokens: activity.inputTokens + inputTokens,
        agents: nextAgents,
      }
    })

    try {
      const response = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestPayload),
      })
      if (!response.ok) {
        throw new Error((await readResponseError(response)) || "Agent 重试失败")
      }
      if (!response.body) {
        throw new Error("Agent 重试结果为空")
      }

      const data = await readAnalyzeStream(
        response,
        retryChapters,
        providerOverrideId,
        recordedAgentStats,
        undefined,
        inputTokens
      )
      if (data.mode !== "chapterAnalyze" || !data.memory) {
        throw new Error("Agent 重试结果异常")
      }

      const outputTokens = estimateTokens(data)
      const memory = mergeMemory(project.memory, {
        ...data.memory,
        analyzedChapterIds: [
          ...(data.memory?.analyzedChapterIds ?? []),
          ...retryChapters.map((chapter) => chapter.id),
        ],
      })
      setAnalysisActivity((activity) => {
        const nextAgents = activity.agents.map((agent) =>
          agent.id === agentId
            ? {
                ...agent,
                status: "done" as const,
                finishedAt: Date.now(),
                elapsedMs: Date.now() - startedAt,
                detail: getAgentDetail(chapterAgentResultsRef.current[agentId]),
                result: chapterAgentResultsRef.current[agentId],
              }
            : agent
        )
        analysisAgentsRef.current = nextAgents

        return {
          ...activity,
          status: "done",
          outputTokens: activity.outputTokens + outputTokens,
          runStats: addRunStat(
            activity.runStats,
            inputTokens + outputTokens,
            Date.now() - startedAt
          ),
          agents: nextAgents,
          lastHighlights: collectMemoryHighlights(memory),
        }
      })
      await saveProject({ ...project, memory }, false)
      const providerName = settings.providers.find(
        (provider) => provider.id === providerOverrideId
      )?.name
      toast.success(
        providerName ? `已用${providerName}完成重试` : "Agent 重试完成"
      )
    } catch (error) {
      setAnalysisActivity((activity) => {
        const nextAgents = upsertAgentStatus(activity.agents, {
          id: agentId,
          label:
            activity.agents.find((agent) => agent.id === agentId)?.label ??
            "Agent",
          description:
            activity.agents.find((agent) => agent.id === agentId)
              ?.description ?? "",
          status: "error",
          startedAt,
          finishedAt: Date.now(),
          elapsedMs: Date.now() - startedAt,
          detail: error instanceof Error ? error.message : "Agent 重试失败",
          providerId: retryProviderIds[0],
          providerText:
            activity.agents.find((agent) => agent.id === agentId)
              ?.providerText ??
            getProviderText(retryProviderIds[0], settings.providers),
        })
        analysisAgentsRef.current = nextAgents

        return {
          ...activity,
          status: "done",
          agents: nextAgents,
        }
      })
      if (!recordedAgentStats.has(agentId)) {
        recordModelStats(
          retryProviderIds,
          "error",
          Date.now() - startedAt,
          error instanceof Error ? error.message : "Agent 重试失败",
          { inputTokens }
        )
      }
    }
  }

  async function compactMemoryAndSave(
    current: NovelProject,
    source: "auto" | "manual"
  ) {
    setIsCompacting(true)
    const compactRunId = startCompactRun(current, source, Date.now())
    const providers = getOrderedProviders(
      settings.sceneProviderIds.memoryCompact,
      settings.providers
    )
    const retryDelayMs =
      Math.max(1, workspaceSettings.analyzeRetryDelaySeconds) * 1000
    let lastMessage =
      providers.length > 0 ? "记忆梳理失败" : "没有启用的记忆梳理模型"

    try {
      for (const [index, provider] of providers.entries()) {
        const startedAt = Date.now()
        const requestPayload = {
          mode: "memoryCompact",
          providerOverrideId: provider.id,
          project: {
            id: current.id,
            name: current.name,
            memory: current.memory,
            recentChapters: current.chapters.slice(-5),
          },
        }
        const inputTokens = estimateTokens(requestPayload)

        setAnalysisActivity((activity) => ({
          ...activity,
          status: "running",
          currentTitle: "记忆梳理",
          currentChapterIndex: 0,
          chapterStartedAt: startedAt,
          inputTokens: activity.inputTokens + inputTokens,
          agents: upsertAgentStatus(activity.agents, {
            id: "memoryCompact",
            label: "记忆梳理 Agent",
            description:
              source === "auto" ? "按间隔自动整理" : "手动整理当前记忆",
            status: "running",
            startedAt,
            finishedAt: 0,
            elapsedMs: 0,
            detail: "校准长期记忆状态并永久保留已有内容",
            providerId: provider.id,
            providerText: getProviderText(provider.id, settings.providers),
            retryNextAt: 0,
            retryProviderId: "",
            retryProviderName: "",
          }),
          logName: "memory-compact.json",
        }))

        try {
          const response = await fetch("/api/ai", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(requestPayload),
          })
          const data = (await response.json()) as AiResponse & AiErrorResponse
          if (!response.ok || data.mode !== "memoryCompact" || !data.memory) {
            throw new Error(data.error || "记忆梳理失败")
          }

          const outputTokens = estimateTokens(data)
          const memory = createCompactedMemory(current.memory, data.memory)
          const compactSummary = formatMemoryCountChanges(
            current.memory,
            memory
          )
          finishCompactRun(compactRunId, "done", compactSummary)
          setAnalysisActivity((activity) => ({
            ...activity,
            outputTokens: activity.outputTokens + outputTokens,
            runStats: addRunStat(
              activity.runStats,
              inputTokens + outputTokens,
              Date.now() - startedAt
            ),
            agents: upsertAgentStatus(activity.agents, {
              id: "memoryCompact",
              label: "记忆梳理 Agent",
              description:
                source === "auto" ? "按间隔自动整理" : "手动整理当前记忆",
              status: "done",
              startedAt,
              finishedAt: Date.now(),
              elapsedMs: Date.now() - startedAt,
              detail: compactSummary,
              providerId: provider.id,
              providerText: getProviderText(provider.id, settings.providers),
              retryNextAt: 0,
              retryProviderId: "",
              retryProviderName: "",
            }),
            lastHighlights: collectMemoryHighlights(memory),
            logName: "memory-compact.json",
          }))

          const saved = await saveProject({ ...current, memory }, false)
          recordModelStats(
            [provider.id],
            "done",
            Date.now() - startedAt,
            compactSummary,
            { inputTokens, outputTokens }
          )
          toast.success(
            source === "auto"
              ? `已自动梳理记忆：${compactSummary}`
              : `记忆梳理完成：${compactSummary}`
          )
          return saved
        } catch (error) {
          lastMessage = error instanceof Error ? error.message : "记忆梳理失败"
          recordModelStats(
            [provider.id],
            "error",
            Date.now() - startedAt,
            lastMessage,
            { inputTokens }
          )

          const nextProvider = providers[index + 1]
          if (!nextProvider) {
            break
          }

          const nextRetryAt = Date.now() + retryDelayMs
          setAnalysisActivity((activity) => ({
            ...activity,
            agents: upsertAgentStatus(activity.agents, {
              id: "memoryCompact",
              label: "记忆梳理 Agent",
              description:
                source === "auto" ? "按间隔自动整理" : "手动整理当前记忆",
              status: "error",
              startedAt,
              finishedAt: Date.now(),
              elapsedMs: Date.now() - startedAt,
              detail: lastMessage,
              providerId: provider.id,
              providerText: getProviderText(provider.id, settings.providers),
              retryNextAt: nextRetryAt,
              retryProviderId: nextProvider.id,
              retryProviderName: getProviderName(nextProvider),
              retryAttempt: index + 2,
              retryMax: providers.length,
            }),
          }))
          await waitAgentRetry("memoryCompact", nextRetryAt)
        }
      }

      finishCompactRun(compactRunId, "error", lastMessage)
      setAnalysisActivity((activity) => ({
        ...activity,
        agents: upsertAgentStatus(activity.agents, {
          id: "memoryCompact",
          label: "记忆梳理 Agent",
          description:
            source === "auto" ? "按间隔自动整理" : "手动整理当前记忆",
          status: "error",
          startedAt: Date.now(),
          finishedAt: Date.now(),
          elapsedMs: 0,
          detail: lastMessage,
          providerId: "",
          retryNextAt: 0,
          retryProviderId: "",
          retryProviderName: "",
        }),
      }))
      return current
    } finally {
      setIsCompacting(false)
      const { memoryCompact: _finished, ...rest } = agentRetryNowRef.current
      agentRetryNowRef.current = rest
    }
  }

  function pauseAnalyze() {
    if (!isAnalyzing) {
      return
    }
    const nextStopping = !shouldStopAnalyzeRef.current
    shouldStopAnalyzeRef.current = nextStopping
    if (nextStopping) {
      Object.values(agentRetryNowRef.current).forEach((retryNow) =>
        retryNow?.()
      )
    }
    setIsAnalyzeStopping(nextStopping)
    setAnalysisActivity((activity) => ({
      ...activity,
      status: nextStopping ? "stopping" : "running",
    }))
    toast(nextStopping ? "当前章节请求完成后暂停" : "已取消暂停，继续搜刮")
  }

  async function continueDraft() {
    if (
      !project ||
      isWriting ||
      isAnalyzing ||
      (!hasAnalyzedChapters && !effectiveAutoAnalyzeRecentChapters)
    ) {
      return
    }

    setIsWriting(true)
    saveWorkspaceSettings({
        ...workspaceSettings,
        ui: { ...workspaceSettings.ui, chapterOrder: "desc" },
    }, false)
    const total = Math.max(1, effectiveContinueChapterCount)
    setAnalysisProgress({ done: 0, total })
    setAnalysisActivity({
      status: "running",
      currentTitle: "准备续写",
      currentChapterIndex: 0,
      startedAt: Date.now(),
      chapterStartedAt: Date.now(),
      inputTokens: 0,
      outputTokens: 0,
      runStats: createEmptyRunStats(),
      agents: [],
      chapters: [],
      compactions: [],
      lastHighlights: [],
      logName: "",
    })
    let current = project
    const setContinuationPreview =
      useContinuationPreviewStore.getState().setPreview

    try {
      for (let index = 0; index < total; index += 1) {
        current = await analyzeRecentChaptersBeforeContinue(current)
        const written = await writeNextChapter(current, index + 1, total)
        const saved = await saveProject(written.project, false)

        current = saved
        setProject(current)
        setContinuationPreview(null)
        setAnalysisProgress({ done: index + 1, total })
      }

      setAnalysisActivity((activity) => ({ ...activity, status: "done" }))
      toast.success(`已续写 ${total} 章`)
    } catch (error) {
      setAnalysisActivity((activity) => ({ ...activity, status: "done" }))
      toast.error(error instanceof Error ? error.message : "AI 续写失败")
    } finally {
      setContinuationPreview(null)
      setIsWriting(false)
    }
  }

  async function formatSelectedChapters() {
    if (!project || selectedChapterIds.length === 0) {
      toast.error("未选择任何章节")
      return
    }

    if (isFormatting || isAnalyzing || isWriting || isCompacting) {
      return
    }

    // 只处理第一个选中的章节
    const chapterId = selectedChapterIds[0]
    await formatSingleChapterById(chapterId)
  }

  async function formatSingleChapterById(chapterId: string) {
    if (!project || isFormatting || isAnalyzing || isWriting || isCompacting) {
      return
    }

    const chapter = project.chapters.find((c) => c.id === chapterId)
    if (!chapter) {
      toast.error("未找到章节")
      return
    }

    setIsFormatting(true)
    analysisAgentsRef.current = []
    setAnalysisProgress({ done: 0, total: 1 })
    setAnalysisActivity({
      status: "running",
      currentTitle: "整理格式",
      currentChapterIndex: 0,
      startedAt: Date.now(),
      chapterStartedAt: Date.now(),
      inputTokens: 0,
      outputTokens: 0,
      runStats: createEmptyRunStats(),
      agents: [],
      chapters: [],
      compactions: [],
      lastHighlights: [],
      logName: "",
    })

    // 添加 formatCleanup agent 到 agents 列表
    const agentStartAt = Date.now()
    analysisAgentsRef.current = upsertAgentStatus(analysisAgentsRef.current, {
      id: "formatCleanup",
      label: "格式整理",
      description: "整理章节格式",
      status: "running",
      startedAt: agentStartAt,
      finishedAt: 0,
      elapsedMs: 0,
      detail: chapter.title,
    })
    setAnalysisActivity((activity) => ({
      ...activity,
      agents: [...analysisAgentsRef.current],
      currentTitle: chapter.title,
      currentChapterIndex: chapter.index,
      chapterStartedAt: Date.now(),
    }))

    try {
      // 保存原始内容
      const originalContent = chapter.content

      // 流式输出，实时预览
      const formatted = await formatSingleChapter(chapter, (deltaContent) => {
        // 实时更新章节内容预览
        if (project) {
          const previewProject = updateChapterContent(project, chapter.id, {
            content: deltaContent,
          })
          setProject(previewProject)
        }
      })

      // 保存原始内容到状态（只有整理成功后才保存）
      setFormatOriginalContents((prev) => ({
        ...prev,
        [chapterId]: originalContent,
      }))

      let current = updateChapterContent(project, chapter.id, {
        content: formatted,
      })
      current = await saveProject(current, false)
      setProject(current)
      setAnalysisProgress({ done: 1, total: 1 })

      // 更新 agent 状态为完成
      analysisAgentsRef.current = upsertAgentStatus(analysisAgentsRef.current, {
        id: "formatCleanup",
        label: "格式整理",
        description: "整理章节格式",
        status: "done",
        startedAt: agentStartAt,
        finishedAt: Date.now(),
        elapsedMs: Date.now() - agentStartAt,
        detail: "已完成",
        result: { chapterId, chapterTitle: chapter.title },
      })
      setAnalysisActivity((activity) => ({
        ...activity,
        status: "done",
        agents: [...analysisAgentsRef.current],
      }))
      toast.success(`已整理"${chapter.title}"格式`)
    } catch (error) {
      // 更新 agent 状态为失败
      analysisAgentsRef.current = upsertAgentStatus(analysisAgentsRef.current, {
        id: "formatCleanup",
        label: "格式整理",
        description: "整理章节格式",
        status: "error",
        startedAt: agentStartAt,
        finishedAt: Date.now(),
        elapsedMs: Date.now() - agentStartAt,
        detail: error instanceof Error ? error.message : "格式整理失败",
      })
      setAnalysisActivity((activity) => ({
        ...activity,
        status: "done",
        agents: [...analysisAgentsRef.current],
      }))
      toast.error(
        error instanceof Error ? error.message : "格式整理失败"
      )
    } finally {
      setIsFormatting(false)
    }
  }

  function restoreChapterFormat(chapterId: string) {
    if (!project) return

    const originalContent = formatOriginalContents[chapterId]
    if (!originalContent) {
      toast.error("没有可还原的原始内容")
      return
    }

    const chapter = project.chapters.find((c) => c.id === chapterId)
    if (!chapter) return

    const updated = updateChapterContent(project, chapterId, {
      content: originalContent,
    })
    saveProject(updated)

    // 清除原始内容记录
    setFormatOriginalContents((prev) => {
      const next = { ...prev }
      delete next[chapterId]
      return next
    })

    toast.success(`已还原"${chapter.title}"`)
  }

  async function formatSingleChapter(
    chapter: NovelProject["chapters"][number],
    onDelta?: (content: string) => void
  ): Promise<string> {
    const response = await fetch("/api/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "formatCleanup",
        chapter: {
          id: chapter.id,
          title: chapter.title,
          content: chapter.content,
        },
        providerOverrideId:
          settings.sceneProviderIds.formatCleanup,
      }),
    })

    if (!response.ok) {
      const message = await readResponseError(response)
      throw new Error(message || "格式整理失败")
    }
    if (!response.body) {
      throw new Error("empty stream")
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ""
    let content = ""

    while (true) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split("\n")
      buffer = lines.pop() ?? ""

      for (const line of lines) {
        if (!line.trim()) {
          continue
        }
        try {
          const event = JSON.parse(line)

          if (event.type === "delta" && event.content) {
            content += event.content
            // 实时回调更新内容
            onDelta?.(content)
          }
          if (event.type === "error") {
            throw new Error(event.error || "格式整理失败")
          }
        } catch {
          // ignore parse errors
        }
      }
    }

    if (!content.trim()) {
      throw new Error("格式整理返回空内容")
    }

    return content
  }

  async function analyzeRecentChaptersBeforeContinue(current: NovelProject) {
    if (!effectiveAutoAnalyzeRecentChapters) {
      return current
    }

    const analyzedIds = new Set(current.memory.analyzedChapterIds)
    const pending = current.chapters
      .slice(-Math.max(1, effectiveRecentChapterCount))
      .filter((chapter) => !analyzedIds.has(chapter.id))

    if (pending.length === 0) {
      return current
    }

    const retryDelayMs =
      Math.max(1, workspaceSettings.analyzeRetryDelaySeconds) * 1000
    setIsAnalyzing(true)
    setIsAnalyzeStopping(false)
    shouldStopAnalyzeRef.current = false
    setAnalysisProgress({ done: 0, total: pending.length })
    setAnalysisError(null)
    analysisAgentsRef.current = []
    agentRetryNowRef.current = {}
    agentProviderAttemptsRef.current = {}
    setAnalysisActivity({
      status: "running",
      currentTitle: "续写前搜刮最近章节",
      currentChapterIndex: pending[0]?.index ?? 0,
      startedAt: Date.now(),
      chapterStartedAt: Date.now(),
      inputTokens: 0,
      outputTokens: 0,
      runStats: createEmptyRunStats(),
      agents: [],
      chapters: pending.map((chapter) => createChapterRun(chapter)),
      compactions: [],
      lastHighlights: [],
      logName: "",
    })

    try {
      const saved = await analyzeChapterBatchWithRetry(
        current,
        pending,
        0,
        1,
        retryDelayMs
      )
      if (!saved) {
        throw new Error("最近章节搜刮失败，续写已停止")
      }
      setAnalysisProgress({ done: pending.length, total: pending.length })
      toast.success("续写前最近章节搜刮完成")

      return saved
    } finally {
      setIsAnalyzing(false)
      setIsAnalyzeStopping(false)
      shouldStopAnalyzeRef.current = false
      agentRetryNowRef.current = {}
    }
  }

  async function writeNextChapter(
    current: NovelProject,
    chapterNumber: number,
    total: number
  ) {
    let writingProject = appendEmptyChapter(current)
    const writingChapter = writingProject.chapters.at(-1)
    let content = ""
    let draftRawContent = ""
    let revisionRawContent = ""
    let lastPreviewAt = 0

    if (!writingChapter) {
      throw new Error("missing writing chapter")
    }

    useContinuationPreviewStore.getState().setPreview({
      chapter: writingChapter,
      phase: "draft",
    })
    setAnalysisActivity((activity) => ({
      ...activity,
      status: "running",
      currentTitle: `续写 ${chapterNumber}/${total}：${writingChapter.title}`,
      currentChapterIndex: writingChapter.index,
      chapterStartedAt: Date.now(),
      lastHighlights: [],
      logName: "",
    }))

    function syncWritingProject(
      next: NovelProject,
      force = false,
      phase: "draft" | "revise" = "draft"
    ) {
      writingProject = next
      const chapter = writingProject.chapters.at(-1)
      const now = Date.now()
      if (chapter && (force || now - lastPreviewAt >= 50)) {
        lastPreviewAt = now
        useContinuationPreviewStore.getState().setPreview({ chapter, phase })
      }
    }

    const activeCharacterIds = new Set(
      current.memory.characters
        .filter((character) => !character.disabled)
        .map((character) => character.id)
    )
    const retryProviders = getAvailableProviders(settings.providers)
    const providerOverrideIds = [
      undefined,
      ...retryProviders.map((provider) => provider.id),
    ]
    const retryDelayMs =
      Math.max(1, workspaceSettings.analyzeRetryDelaySeconds) * 1000
    let title = writingChapter.title
    let lastError: unknown = null
    let existingPlan: unknown = undefined
    let existingDraft: { title: string; content: string } | undefined = undefined
    let existingReview: unknown = undefined

    for (const [
      providerIndex,
      providerOverrideId,
    ] of providerOverrideIds.entries()) {
      if (providerIndex > 0) {
        // Don't clear title/content - keep existing results for retry
        if (!existingDraft) {
          title = writingChapter.title
          content = ""
          draftRawContent = ""
          syncWritingProject(
            updateChapterContent(writingProject, writingChapter.id, {
              title,
              content,
            }),
            true
          )
        }
      }

      const requestPayload = {
        mode: "continue",
        stream: true,
        providerOverrideId,
        existingResults: {
          plan: existingPlan,
          draft: existingDraft,
          review: existingReview,
        },
        project: {
          name: current.name,
          targetWords: effectiveTargetWords,
          recentChapterCount: effectiveRecentChapterCount,
          continuePrompts: {
            continuePlan: workspaceSettings.prompts.continuePlan,
            continueDraft: workspaceSettings.prompts.continueDraft,
            continueReview: workspaceSettings.prompts.continueReview,
            continueRevise: workspaceSettings.prompts.continueRevise,
          },
          focusCharacterIds: workspaceSettings.focusCharacterIds.filter((id) =>
            activeCharacterIds.has(id)
          ),
          memory: current.memory,
          recentChapters: current.chapters.slice(-effectiveRecentChapterCount),
          currentDraft: {
            title: writingChapter.title,
            content: "",
          },
        },
      }
      const startedAt = Date.now()
      const inputTokens = estimateTokens(requestPayload)
      let outputTokens = 0
      let runningAgentId: ContinuationAgentKey = "continuePlan"
      let failedAgentId: ContinuationAgentKey = "continuePlan"
      setAnalysisActivity((activity) => ({
        ...activity,
        inputTokens: activity.inputTokens + inputTokens,
      }))

      try {
        const response = await fetch("/api/ai", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(requestPayload),
        })

        if (!response.ok) {
          const message = await readResponseError(response)
          throw new Error(message || "AI 续写失败")
        }
        if (!response.body) {
          throw new Error("empty stream")
        }

        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ""
        let hasDelta = false

        while (true) {
          const { done, value } = await reader.read()
          if (done) {
            break
          }
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split("\n")
          buffer = lines.pop() ?? ""

          for (const line of lines) {
            if (!line.trim()) {
              continue
            }
            const event = parseStreamEvent(line)

            if (event.agent && isContinuationAgentKey(event.agent)) {
              runningAgentId = event.agent
            }
            if (event.type === "agentStart") {
              if (event.agent === "continueRevise") {
                revisionRawContent = ""
              }
              updateContinuationAgent(event, "running", providerOverrideId)
            }
            if (event.type === "agentDone") {
              updateContinuationAgent(event, "done", providerOverrideId)
              // Store successful results for retry
              if (event.agent === "continuePlan" && event.result) {
                existingPlan = event.result
              } else if (event.agent === "continueDraft" && event.result) {
                existingDraft = { title, content }
                syncWritingProject(
                  updateChapterContent(writingProject, writingChapter.id, {
                    title,
                    content,
                  }),
                  true
                )
              } else if (event.agent === "continueReview" && event.result) {
                existingReview = event.result
              }
            }
            if (event.type === "agentSkipped") {
              updateContinuationAgent(event, "done", providerOverrideId)
              if (event.agent === "continueDraft" && existingDraft) {
                title = existingDraft.title
                content = existingDraft.content
                syncWritingProject(
                  updateChapterContent(writingProject, writingChapter.id, {
                    title,
                    content,
                  }),
                  true
                )
              }
            }
            if (event.type === "agentError") {
              if (event.agent && isContinuationAgentKey(event.agent)) {
                failedAgentId = event.agent
              }
              updateContinuationAgent(event, "error", providerOverrideId)
            }
            if (event.type === "error") {
              throw new Error(event.error || "AI 续写失败")
            }
            if (event.type === "title" && event.title) {
              title = event.title
              syncWritingProject(
                updateChapterContent(writingProject, writingChapter.id, {
                  title,
                }),
                true
              )
            }
            if (event.type === "delta" && event.content) {
              hasDelta = true
              draftRawContent += event.content
              const parsedDraft = parseDraftPreview(
                writingChapter.title,
                draftRawContent
              )
              title = parsedDraft.title
              content = parsedDraft.content
              const deltaTokens = estimateTokens(event.content)
              outputTokens += deltaTokens
              const now = Date.now()
              if (now - lastPreviewAt >= 50) {
                lastPreviewAt = now
                useContinuationPreviewStore.getState().setPreview({
                  chapter: {
                    ...writingChapter,
                    title,
                    content,
                    wordCount: content.replace(/\s/g, "").length,
                  },
                  phase: "draft",
                })
              }
            }
            if (event.type === "revisionDelta" && event.content) {
              revisionRawContent += event.content
              outputTokens += estimateTokens(event.content)
              const revisedDraft = parseDraftPreview(
                existingDraft?.title || title,
                revisionRawContent
              )
              const now = Date.now()
              if (now - lastPreviewAt >= 50) {
                lastPreviewAt = now
                useContinuationPreviewStore.getState().setPreview({
                  chapter: {
                    ...writingChapter,
                    title: revisedDraft.title,
                    content: revisedDraft.content,
                    wordCount: revisedDraft.content.replace(/\s/g, "").length,
                  },
                  phase: "revise",
                })
              }
            }
            if (event.type === "done" && event.draft) {
              title = event.draft.title || title
              content = event.draft.content || content
              if (!hasDelta) {
                const doneTokens = estimateTokens(event.draft?.content)
                outputTokens += doneTokens
              }
              syncWritingProject(
                updateChapterContent(writingProject, writingChapter.id, {
                  title,
                  content,
                }),
                true,
                revisionRawContent ? "revise" : "draft"
              )
              // Store plan from done event if available
              if (event.plan) {
                existingPlan = event.plan
              }
            }
          }
        }

        setAnalysisActivity((activity) => ({
          ...activity,
          outputTokens: activity.outputTokens + outputTokens,
          runStats: addRunStat(
            activity.runStats,
            inputTokens + outputTokens,
            Date.now() - startedAt
          ),
        }))

        return {
          project: writingProject,
          chapterId: writingChapter.id,
          title,
        }
      } catch (error) {
        lastError = error
        if (existingDraft) {
          title = existingDraft.title
          content = existingDraft.content
          syncWritingProject(
            updateChapterContent(writingProject, writingChapter.id, {
              title,
              content,
            }),
            true
          )
        }
        if (outputTokens > 0) {
          setAnalysisActivity((activity) => ({
            ...activity,
            outputTokens: activity.outputTokens + outputTokens,
          }))
        }
        const retryAgentId = failedAgentId || runningAgentId
        const nextProvider = retryProviders[providerIndex]

        if (nextProvider) {
          const nextRetryAt = Date.now() + retryDelayMs
          scheduleContinuationAgentRetry(
            retryAgentId,
            nextProvider,
            nextRetryAt,
            providerIndex + 1,
            retryProviders.length,
            error
          )
          await waitAgentRetry(retryAgentId, nextRetryAt)
          continue
        }

        finishContinuationAgentRetries(
          retryAgentId,
          error,
          retryProviders.length || 1
        )
      }
    }

    throw lastError instanceof Error ? lastError : new Error("AI 续写失败")
  }

  function updateContinuationAgent(
    event: ReturnType<typeof parseStreamEvent>,
    status: AnalysisAgentStatus["status"],
    providerOverrideId?: string
  ) {
    if (!event.agent || !isContinuationAgentKey(event.agent)) {
      return
    }
    const providerId = getContinuationAgentProviderId(
      event.agent,
      settings.sceneProviderIds,
      settings.providers,
      providerOverrideId
    )

    const currentAgent = analysisAgentsRef.current.find(
      (agent) => agent.id === event.agent
    )
    const now = Date.now()
    const baseAgents =
      status === "running"
        ? resetContinuationAgentsAfter(analysisAgentsRef.current, event.agent)
        : analysisAgentsRef.current
    const nextAgents = upsertAgentStatus(baseAgents, {
      id: event.agent,
      label: event.label ?? getContinuationAgentLabel(event.agent),
      description:
        event.description ??
        currentAgent?.description ??
        getContinuationAgentDescription(event.agent),
      status,
      startedAt: status === "running" ? now : (currentAgent?.startedAt ?? now),
      finishedAt: status === "running" ? 0 : now,
      elapsedMs:
        status === "done"
          ? (event.elapsedMs ??
            (currentAgent?.startedAt ? now - currentAgent.startedAt : 0))
          : status === "error" && currentAgent?.startedAt
            ? now - currentAgent.startedAt
            : 0,
      detail:
        status === "running"
          ? "运行中"
          : status === "error"
            ? (event.error ?? "执行失败")
            : getAgentDetail(event.result),
      result: status === "done" ? event.result : currentAgent?.result,
      request: status === "done" ? event.request : currentAgent?.request,
      providerId,
      providerText: getProviderText(providerId, settings.providers),
      retryNextAt: 0,
      retryProviderId: "",
      retryProviderName: "",
      retryAttempt: 0,
      retryMax: 0,
    })
    analysisAgentsRef.current = nextAgents

    setAnalysisActivity((activity) => ({
      ...activity,
      agents: nextAgents,
    }))
  }

  function scheduleContinuationAgentRetry(
    agentId: ContinuationAgentKey,
    nextProvider: AiProvider,
    nextRetryAt: number,
    retryAttempt: number,
    retryMax: number,
    error: unknown
  ) {
    const currentAgent = analysisAgentsRef.current.find(
      (agent) => agent.id === agentId
    )
    const now = Date.now()
    const nextAgents = upsertAgentStatus(analysisAgentsRef.current, {
      id: agentId,
      label: currentAgent?.label ?? getContinuationAgentLabel(agentId),
      description:
        currentAgent?.description ?? getContinuationAgentDescription(agentId),
      status: "error",
      startedAt: currentAgent?.startedAt ?? now,
      finishedAt: now,
      elapsedMs: currentAgent?.startedAt ? now - currentAgent.startedAt : 0,
      detail: error instanceof Error ? error.message : "AI 续写失败",
      result: currentAgent?.result,
      providerId: currentAgent?.providerId,
      providerText: currentAgent?.providerText,
      retryNextAt: nextRetryAt,
      retryProviderId: nextProvider.id,
      retryProviderName: getProviderName(nextProvider),
      retryAttempt,
      retryMax,
    })
    analysisAgentsRef.current = nextAgents

    setAnalysisActivity((activity) => ({
      ...activity,
      agents: nextAgents,
    }))
  }

  function resetContinuationAgentsAfter(
    agents: AnalysisAgentStatus[],
    agentId: ContinuationAgentKey
  ) {
    const currentIndex = continuationAgentOrder.indexOf(agentId)

    return agents.filter((agent) => {
      if (!isContinuationAgentKey(agent.id)) {
        return true
      }

      return continuationAgentOrder.indexOf(agent.id) <= currentIndex
    })
  }

  function finishContinuationAgentRetries(
    agentId: ContinuationAgentKey,
    error: unknown,
    retryMax: number
  ) {
    const currentAgent = analysisAgentsRef.current.find(
      (agent) => agent.id === agentId
    )
    const now = Date.now()
    const nextAgents = upsertAgentStatus(analysisAgentsRef.current, {
      id: agentId,
      label: currentAgent?.label ?? getContinuationAgentLabel(agentId),
      description:
        currentAgent?.description ?? getContinuationAgentDescription(agentId),
      status: "error",
      startedAt: currentAgent?.startedAt ?? now,
      finishedAt: now,
      elapsedMs: currentAgent?.startedAt ? now - currentAgent.startedAt : 0,
      detail: error instanceof Error ? error.message : "AI 续写失败",
      result: currentAgent?.result,
      providerId: currentAgent?.providerId,
      providerText: currentAgent?.providerText,
      retryNextAt: 0,
      retryProviderId: "",
      retryProviderName: "",
      retryAttempt: retryMax,
      retryMax,
    })
    analysisAgentsRef.current = nextAgents

    setAnalysisActivity((activity) => ({
      ...activity,
      agents: nextAgents,
    }))
  }

  function exportTxt() {
    if (!project) {
      return
    }
    const exportText = buildExportText(project)
    if (!exportText.trim()) {
      toast("还没有续写内容")
      return
    }

    const blob = new Blob([exportText], {
      type: "text/plain;charset=utf-8",
    })
    saveAs(blob, `${project.name}-续写.txt`)
    toast.success("TXT 已导出")
  }

  async function openProjectWorkspace() {
    if (!desktopApi || !project?.workspacePath) {
      toast.error("只能在桌面 App 中打开目录")
      return
    }

    const opened = await desktopApi.openPath(project.workspacePath)
    if (!opened) {
      toast.error("目录打开失败")
    }
  }

  function resetProject() {
    resetStoredProject()
    setHasEnteredWorkspace(false)
    setProjectSummaries([])
    toast("已返回项目列表")
  }

  function handleBack() {
    if (mainTab === "settings" || mainTab === "analysis") {
      setMainTab("ai")
      return
    }

    resetProject()
  }

  function toggleMainNav() {
    const nextExpanded = !isMainNavExpanded
    setIsMainNavExpanded(nextExpanded)
    updateWorkspaceUi({
      ...workspaceSettings.ui,
      mainNavExpanded: nextExpanded,
    })
    if (!nextExpanded && !["ai", "characters"].includes(mainTab)) {
      setMainTab("ai")
    }
  }

  function updateSettings(next: AppSettings) {
    setSettings(next)
    saveSettingsLater(next)
  }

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
        providers: settings.providers.map((provider) => ({
          id: provider.id,
          name: provider.name,
          model: provider.model,
        })),
        status,
        elapsedMs,
        inputTokens: tokens?.inputTokens ?? 0,
        outputTokens: tokens?.outputTokens ?? 0,
        message,
      }),
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error("model stats save failed")
        }
        return response.json() as Promise<Record<string, ModelAnalysisStat>>
      })
      .then(setModelStats)
      .catch(() => undefined)
  }

  function pruneModelStats(providerIds: string[]) {
    void fetch("/api/model-stats", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ providerIds }),
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error("model stats prune failed")
        }
        return response.json() as Promise<Record<string, ModelAnalysisStat>>
      })
      .then(setModelStats)
      .catch(() => undefined)
  }

  function updateWebDAVSyncState(syncState: WebDAVSyncState) {
    setSettings((prev) => {
      const next = {
        ...prev,
        webdavSync: syncState,
      }
      saveSettingsLater(next)
      return next
    })
  }

  function updateWorkspaceSettings(next: WorkspaceSettings) {
    setWorkspaceSettings(next)
    void saveWorkspaceSettings(next, false)
  }

  function updateWorkspaceUi(ui: WorkspaceUiSettings) {
    updateWorkspaceSettings({
      ...workspaceSettings,
      ui,
    })
  }

  function updateAndQueueSave(patch: Partial<NovelProject>) {
    if (!project) {
      return
    }
    const next = { ...project, ...patch, updatedAt: new Date().toISOString() }
    updateProject(patch)
    saveDraftLater(next)
  }

  function removeMemoryItem(key: MemoryItemKey, index: number) {
    if (!project) {
      return
    }

    const currentItems = project.memory[key]
    const nextMemory = {
      ...project.memory,
      [key]: currentItems.filter((_, itemIndex) => itemIndex !== index),
    }
    updateAndQueueSave({ memory: nextMemory })
  }

  function updateMemoryItem(key: MemoryItemKey, index: number, value: string) {
    if (!project) {
      return
    }

    const currentItems = project.memory[key]
    const nextMemory = {
      ...project.memory,
      [key]: currentItems.map((item, itemIndex) =>
        itemIndex === index ? { ...item, text: value } : item
      ),
    }
    updateAndQueueSave({ memory: nextMemory })
  }

  function patchMemoryItem(
    key: MemoryItemKey,
    index: number,
    patch: Partial<MemoryItem>
  ) {
    if (!project) {
      return
    }

    const currentItems = project.memory[key]
    const nextMemory = {
      ...project.memory,
      [key]: currentItems.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item
      ),
    }
    updateAndQueueSave({ memory: nextMemory })
  }

  function updateCharacter(
    characterId: string,
    patch: Partial<CharacterProfile>
  ) {
    if (!project) {
      return
    }

    const nextMemory = {
      ...project.memory,
      characters: project.memory.characters.map((character) =>
        character.id === characterId ? { ...character, ...patch } : character
      ),
    }
    updateAndQueueSave({ memory: nextMemory })
  }

  function selectChapter(chapterId: string) {
    if (isWriting) {
      toast("AI 续写中，暂时不能切换章节")
      return
    }

    // 获取当前实际的 activeChapterId
    const currentActiveId = activeChapterId
    const nextActiveChapterId =
      currentActiveId === chapterId ? "" : chapterId
    setMainTab("ai")
    updateProject({ activeChapterId: nextActiveChapterId })
    void saveWorkspaceSettings({
        ...workspaceSettings,
        ui: { ...workspaceSettings.ui, activeChapterId: nextActiveChapterId },
    }, false)
    const currentProject = useNovelStore.getState().project
    if (!currentProject) {
      return
    }

    saveDraftLater({
      ...currentProject,
      activeChapterId: nextActiveChapterId,
      updatedAt: new Date().toISOString(),
    })
  }

  function togglePanel(panel: PanelKey) {
    const nextVisibility = {
      ...panelVisibility,
      [panel]: !panelVisibility[panel],
    }
    if (!Object.values(nextVisibility).some(Boolean)) {
      toast("至少保留一个栏目")
      return
    }

    setPanelVisibility(nextVisibility)
    updateWorkspaceUi({
      ...workspaceSettings.ui,
      panelVisibility: nextVisibility,
    })
    applyPanelLayout(normalizePanelLayout(panelLayout, nextVisibility))
  }

  function rememberPanelLayout(layout: Record<string, number>) {
    if (!areAllPanelsVisible(panelVisibility)) {
      return
    }

    const nextLayout = {
      chapters: Math.round(layout.chapters ?? defaultPanelLayout.chapters),
      editor: Math.round(layout.editor ?? defaultPanelLayout.editor),
      memory: Math.round(layout.memory ?? defaultPanelLayout.memory),
    }
    setPanelLayout(nextLayout)
    savePanelLayout(nextLayout)
  }

  function applyPanelLayout(layout: PanelLayout) {
    window.requestAnimationFrame(() => {
      panelGroupRef.current?.setLayout(layout)
    })
  }

  return (
    <main className="flex h-svh flex-col overflow-hidden bg-background">
      <header className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b px-4">
        <div className="flex min-w-0 items-center gap-3">
          <Image
            src="/HandyNovel.webp"
            alt="HandyNovel"
            width={36}
            height={36}
            className="size-9 rounded-lg"
          />
          <div className="min-w-0">
            <h1 className="truncate text-sm font-medium">HandyNovel</h1>
            <p className="truncate text-xs text-muted-foreground">
              {project
                ? project.sourceName
                : workspaceReady
                  ? workspaceState?.workspacePath
                  : "本地小说续写工作台"}
            </p>
          </div>
        </div>

        {project ? (
          <div className="flex min-w-0 items-center gap-2">
            {mainTab === "settings" || mainTab === "analysis" ? null : (
              <div className="flex items-center gap-1">
                <Button
                  variant={panelVisibility.chapters ? "secondary" : "ghost"}
                  size="icon-sm"
                  title="切换左栏"
                  aria-label="切换左栏"
                  onClick={() => togglePanel("chapters")}
                >
                  {panelVisibility.chapters ? (
                    <PanelLeftCloseIcon data-icon="inline-start" />
                  ) : (
                    <PanelLeftOpenIcon data-icon="inline-start" />
                  )}
                </Button>
                <Button
                  variant={panelVisibility.editor ? "secondary" : "ghost"}
                  size="icon-sm"
                  title="切换正文栏"
                  aria-label="切换正文栏"
                  onClick={() => togglePanel("editor")}
                >
                  <SquareSplitVerticalIcon data-icon="inline-start" />
                </Button>
                <Button
                  variant={panelVisibility.memory ? "secondary" : "ghost"}
                  size="icon-sm"
                  title="切换右栏"
                  aria-label="切换右栏"
                  onClick={() => togglePanel("memory")}
                >
                  {panelVisibility.memory ? (
                    <PanelRightCloseIcon data-icon="inline-start" />
                  ) : (
                    <PanelRightOpenIcon data-icon="inline-start" />
                  )}
                </Button>
              </div>
            )}
            {mainTab === "settings" || mainTab === "analysis" ? (
              <>
                <Button
                  variant={mainTab === "analysis" ? "secondary" : "outline"}
                  disabled={mainTab === "analysis"}
                  onClick={() => {
                    setMainTab("analysis")
                    const nextVisibility: PanelVisibility = {
                      chapters: false,
                      editor: false,
                      memory: true,
                    }
                    setPanelVisibility(nextVisibility)
                    updateWorkspaceUi({
                      ...workspaceSettings.ui,
                      panelVisibility: nextVisibility,
                    })
                    applyPanelLayout(normalizePanelLayout(panelLayout, nextVisibility))
                  }}
                >
                  <BotIcon data-icon="inline-start" />
                  分析
                </Button>
                <Button
                  variant={mainTab === "settings" ? "secondary" : "outline"}
                  disabled={mainTab === "settings"}
                  onClick={() => {
                    setMainTab("settings")
                    const nextVisibility: PanelVisibility = {
                      chapters: false,
                      editor: false,
                      memory: true,
                    }
                    setPanelVisibility(nextVisibility)
                    updateWorkspaceUi({
                      ...workspaceSettings.ui,
                      panelVisibility: nextVisibility,
                    })
                    applyPanelLayout(normalizePanelLayout(panelLayout, nextVisibility))
                  }}
                >
                  <SettingsIcon data-icon="inline-start" />
                  设置
                </Button>
              </>
            ) : (
              <>
                <Tabs
                  value={mainTab}
                  onValueChange={(value) => {
                    setMainTab(value as MainTab)
                    const nextVisibility: PanelVisibility = {
                      chapters: false,
                      editor: false,
                      memory: true,
                    }
                    setPanelVisibility(nextVisibility)
                    updateWorkspaceUi({
                      ...workspaceSettings.ui,
                      panelVisibility: nextVisibility,
                    })
                    applyPanelLayout(normalizePanelLayout(panelLayout, nextVisibility))
                  }}
                >
                  <TabsList>
                    {visibleMainNavItems.map((item) => (
                      <TabsTrigger key={item.value} value={item.value}>
                        {item.label}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title={isMainNavExpanded ? "收起导航" : "展开导航"}
                  aria-label={isMainNavExpanded ? "收起导航" : "展开导航"}
                  onClick={toggleMainNav}
                >
                  {isMainNavExpanded ? (
                    <ChevronDownIcon data-icon="inline-start" />
                  ) : (
                    <ChevronRightIcon data-icon="inline-start" />
                  )}
                </Button>
                <Button variant="outline" onClick={exportTxt}>
                  <DownloadIcon data-icon="inline-start" />
                  导出
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setMainTab("analysis")
                    const nextVisibility: PanelVisibility = {
                      chapters: false,
                      editor: false,
                      memory: true,
                    }
                    setPanelVisibility(nextVisibility)
                    updateWorkspaceUi({
                      ...workspaceSettings.ui,
                      panelVisibility: nextVisibility,
                    })
                    applyPanelLayout(normalizePanelLayout(panelLayout, nextVisibility))
                  }}
                >
                  <BotIcon data-icon="inline-start" />
                  分析
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setMainTab("settings")
                    const nextVisibility: PanelVisibility = {
                      chapters: false,
                      editor: false,
                      memory: true,
                    }
                    setPanelVisibility(nextVisibility)
                    updateWorkspaceUi({
                      ...workspaceSettings.ui,
                      panelVisibility: nextVisibility,
                    })
                    applyPanelLayout(normalizePanelLayout(panelLayout, nextVisibility))
                  }}
                >
                  <SettingsIcon data-icon="inline-start" />
                  设置
                </Button>
              </>
            )}
            <Button variant="outline" onClick={handleBack}>
              <ArrowLeftIcon data-icon="inline-start" />
              返回
            </Button>
          </div>
        ) : null}
      </header>

      {!project && !workspaceReady ? (
        <section className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-5">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-medium">工作区</h2>
            <p className="truncate text-xs text-muted-foreground">
              选择一个工作目录，或新增一个工作区。
            </p>
          </div>
          <WorkspaceLibrary
            workspaces={knownWorkspaces}
            isChoosing={isChoosingWorkspace}
            onOpen={(workspacePath) => void enterWorkspace(workspacePath)}
            onAdd={() => void chooseWorkspace()}
            onRemove={(workspacePath) =>
              void removeWorkspaceCard(workspacePath)
            }
          />
        </section>
      ) : !project && workspaceReady ? (
        <section className="flex min-h-0 flex-1 overflow-hidden">
          <WorkspaceDetailPanel
            workspacePath={workspaceState?.workspacePath ?? ""}
            projects={projectSummaries}
            onChooseTxt={() => void importTxtFromWorkspace()}
          />
        </section>
      ) : mainTab === "settings" ? (
        <SettingsPanel
          settings={settings}
          workspaceSettings={workspaceSettings}
          settingsTab={settingsTab}
          isSaving={isSavingSettings}
          onTabChange={setSettingsTab}
          onChange={updateSettings}
          onWorkspaceSettingsChange={saveWorkspaceSettings}
          onPruneModelStats={pruneModelStats}
          onWebDAVSyncChange={updateWebDAVSyncState}
          onSave={() => void saveSettings()}
        />
      ) : mainTab === "analysis" ? (
        <AnalysisPanel
          activity={analysisActivity}
          modelStats={modelStats}
          providers={settings.providers}
        />
      ) : (
        <ResizablePanelGroup
          orientation="horizontal"
          className="min-h-0 flex-1"
          groupRef={panelGroupRef}
          onLayoutChanged={(layout, meta) => {
            if (meta.isUserInteraction) {
              rememberPanelLayout(layout)
            }
          }}
        >
          <ResizablePanel
            id="chapters"
            defaultSize={
              normalizePanelLayout(panelLayout, panelVisibility).chapters
            }
            minSize={0}
            collapsedSize={0}
            collapsible
          >
            <ProjectPanel
              project={project!}
              activeChapterId={activeChapterId}
              selectedChapterIds={selectedChapterIds}
              order={workspaceSettings.ui.chapterOrder}
              showChapterTitle={workspaceSettings.ui.showChapterTitle}
              activeTab={mainTab}
              isChapterSelectDisabled={
                isWriting || isUploading || isDeletingChapters
              }
              isUploading={isUploading}
              isDeletingChapters={isDeletingChapters}
              onSelect={selectChapter}
              onSelectionChange={setSelectedChapterIds}
              onUploadChapters={(chapterIds) => void uploadChapters(chapterIds)}
              onDeleteChapters={(chapterIds) => void deleteChapters(chapterIds)}
              onOrderChange={(order) =>
                saveWorkspaceSettings({
                    ...workspaceSettings,
                    ui: { ...workspaceSettings.ui, chapterOrder: order },
                }, false)
              }
              onShowChapterTitleChange={(show) =>
                saveWorkspaceSettings({
                    ...workspaceSettings,
                    ui: { ...workspaceSettings.ui, showChapterTitle: show },
                }, false)
              }
              onOpenWorkspace={() => void openProjectWorkspace()}
              onOpenSettings={() => setMainTab("settings")}
            />
          </ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel
            id="editor"
            defaultSize={
              normalizePanelLayout(panelLayout, panelVisibility).editor
            }
            minSize={0}
            collapsedSize={0}
            collapsible
          >
            <EditorPanel
              activeChapter={activeChapter}
              isFormatting={isFormatting}
              onFormat={(chapterId) => void formatSingleChapterById(chapterId)}
            />
          </ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel
            id="memory"
            defaultSize={
              normalizePanelLayout(panelLayout, panelVisibility).memory
            }
            minSize={0}
            collapsedSize={0}
            collapsible
          >
            {mainTab === "ai" ? (
              <AiPanel
                project={project!}
                settings={workspaceSettings}
                isAnalyzing={isAnalyzing}
                isAnalyzeStopping={isAnalyzeStopping}
                isCompacting={isCompacting}
                isWriting={isWriting}
                isFormatting={isFormatting}
                analysisProgress={analysisProgress}
                analysisActivity={analysisActivity}
                analysisError={analysisError}
                modelStats={modelStats}
                canContinue={
                  hasAnalyzedChapters || effectiveAutoAnalyzeRecentChapters
                }
                selectedChapterCount={selectedChapterIds.length}
                isLoadingFactsAnalysis={isLoadingFactsAnalysis}
                onAnalyze={() => void analyzeChapters()}
                onAnalyzeFacts={() => void analyzeAllFacts()}
                onPauseAnalyze={pauseAnalyze}
                onContinue={() => void continueDraft()}
                onCompactMemory={() => void compactMemoryManually()}
                providers={settings.providers}
                sceneProviderIds={settings.sceneProviderIds}
                onRetryAgent={(agentId, providerId) =>
                  void retryAgent(agentId, providerId)
                }
                onSettingsChange={updateWorkspaceSettings}
                onAnalyzeChapter={(chapterIds) =>
                  void analyzeChapters(chapterIds)
                }
                webDAVEnabled={settings.webdav.enabled}
                syncState={settings.webdavSync}
                formatOriginalContents={formatOriginalContents}
                onRestoreFormat={restoreChapterFormat}
                onShowDiff={setDiffViewChapterId}
              />
            ) : null}
            {mainTab === "characters" ? (
              <CharacterPanel
                characters={project!.memory.characters}
                selectedCharacter={selectedCharacter}
                onSelect={setSelectedCharacterId}
                onChange={updateCharacter}
              />
            ) : null}
            {mainTab === "outline" ? (
              <MemorySectionPanel
                title="大纲"
                description="长期有效的主线、阶段目标与剧情节点"
                items={project!.memory.outline}
                onRemove={(index) => removeMemoryItem("outline", index)}
                onChange={(index, value) =>
                  updateMemoryItem("outline", index, value)
                }
                onPatch={(index, patch) =>
                  patchMemoryItem("outline", index, patch)
                }
              />
            ) : null}
            {mainTab === "style" ? (
              <MemorySectionPanel
                title="风格"
                description="叙事节奏、语言习惯、视角与文本特征"
                items={project!.memory.style}
                onRemove={(index) => removeMemoryItem("style", index)}
                onChange={(index, value) =>
                  updateMemoryItem("style", index, value)
                }
                onPatch={(index, patch) =>
                  patchMemoryItem("style", index, patch)
                }
              />
            ) : null}
            {mainTab === "timeline" ? (
              <MemorySectionPanel
                title="时间线"
                description="事件顺序、角色状态变化与关键节点"
                items={project!.memory.timeline}
                onRemove={(index) => removeMemoryItem("timeline", index)}
                onChange={(index, value) =>
                  updateMemoryItem("timeline", index, value)
                }
                onPatch={(index, patch) =>
                  patchMemoryItem("timeline", index, patch)
                }
              />
            ) : null}
            {mainTab === "unresolved" ? (
              <MemorySectionPanel
                title="伏笔"
                description="未解悬念、未回收线索与后续需要呼应的剧情点"
                items={project!.memory.unresolved}
                onRemove={(index) => removeMemoryItem("unresolved", index)}
                onChange={(index, value) =>
                  updateMemoryItem("unresolved", index, value)
                }
                onPatch={(index, patch) =>
                  patchMemoryItem("unresolved", index, patch)
                }
              />
            ) : null}
            {mainTab === "goldenFinger" ? (
              <MemorySectionPanel
                title="金手指"
                description="核心能力、系统、特殊资源与使用边界"
                items={project!.memory.goldenFinger}
                onRemove={(index) => removeMemoryItem("goldenFinger", index)}
                onChange={(index, value) =>
                  updateMemoryItem("goldenFinger", index, value)
                }
                onPatch={(index, patch) =>
                  patchMemoryItem("goldenFinger", index, patch)
                }
              />
            ) : null}
            {mainTab === "worldbuilding" ? (
              <MemorySectionPanel
                title="世界观"
                description="势力、地点、规则、背景与运行逻辑"
                items={project!.memory.worldbuilding}
                onRemove={(index) => removeMemoryItem("worldbuilding", index)}
                onChange={(index, value) =>
                  updateMemoryItem("worldbuilding", index, value)
                }
                onPatch={(index, patch) =>
                  patchMemoryItem("worldbuilding", index, patch)
                }
              />
            ) : null}
            {mainTab === "constraints" ? (
              <MemorySectionPanel
                title="约束"
                description="续写必须遵守的边界、禁忌与一致性规则"
                items={project!.memory.constraints}
                onRemove={(index) => removeMemoryItem("constraints", index)}
                onChange={(index, value) =>
                  updateMemoryItem("constraints", index, value)
                }
                onPatch={(index, patch) =>
                  patchMemoryItem("constraints", index, patch)
                }
              />
            ) : null}
            {mainTab === "logs" ? (
              <FileExplorerPanel
                title="日志"
                description="查看搜刮和续写的详细日志"
                apiPath="/api/logs"
              />
            ) : null}
            {mainTab === "facts" ? (
              <FileExplorerPanel
                title="事实"
                description="查看抽取的章节事实数据"
                apiPath="/api/facts"
              />
            ) : null}
          </ResizablePanel>
        </ResizablePanelGroup>
      )}
      <DiffViewDialog
        open={diffViewChapterId !== null}
        onClose={() => setDiffViewChapterId(null)}
        original={diffViewChapterId ? formatOriginalContents[diffViewChapterId] || "" : ""}
        formatted={diffViewChapterId && project ? project.chapters.find((c) => c.id === diffViewChapterId)?.content || "" : ""}
      />
    </main>
  )
}

function WorkspaceLibrary({
  workspaces,
  isChoosing,
  onOpen,
  onAdd,
  onRemove,
}: {
  workspaces: WorkspaceCard[]
  isChoosing: boolean
  onOpen: (workspacePath: string) => void
  onAdd: () => void
  onRemove: (workspacePath: string) => void
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {workspaces.map((workspace) => (
        <Card
          key={workspace.workspacePath}
          className="relative cursor-pointer transition-colors hover:bg-muted/50"
          onClick={() => onOpen(workspace.workspacePath)}
        >
          <Button
            variant="ghost"
            size="icon-sm"
            className="absolute top-2 right-2"
            onClick={(event) => {
              event.stopPropagation()
              onRemove(workspace.workspacePath)
            }}
          >
            <Trash2Icon data-icon="inline-start" />
          </Button>
          <CardHeader>
            <CardTitle className="truncate text-sm">
              {workspace.title}
            </CardTitle>
            <CardDescription className="truncate">
              {workspace.workspacePath}
            </CardDescription>
          </CardHeader>
          <CardFooter>
            <Badge variant="secondary">
              {workspace.sourceName ? "已选择 TXT" : "工作区"}
            </Badge>
          </CardFooter>
        </Card>
      ))}
      <Card
        className="cursor-pointer border-dashed transition-colors hover:bg-muted/50"
        onClick={onAdd}
      >
        <CardHeader className="items-center text-center">
          <div className="flex size-12 items-center justify-center rounded-lg border bg-muted">
            {isChoosing ? <Loader2Icon /> : <PlusIcon />}
          </div>
          <CardTitle className="text-sm">新增工作区</CardTitle>
          <CardDescription>选择一个新的小说工作目录</CardDescription>
        </CardHeader>
      </Card>
    </div>
  )
}

function getWorkspaceName(workspacePath: string) {
  return workspacePath.split(/[\\/]/).filter(Boolean).at(-1) || workspacePath
}

function readSavedPanelLayout(): PanelLayout | null {
  try {
    const raw = window.localStorage.getItem(panelLayoutStorageKey)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as Partial<PanelLayout>
    if (
      typeof parsed.chapters !== "number" ||
      typeof parsed.editor !== "number" ||
      typeof parsed.memory !== "number"
    ) {
      return null
    }

    return {
      chapters: parsed.chapters,
      editor: parsed.editor,
      memory: parsed.memory,
    }
  } catch {
    return null
  }
}

function savePanelLayout(layout: PanelLayout) {
  try {
    window.localStorage.setItem(panelLayoutStorageKey, JSON.stringify(layout))
  } catch {
    // 本地布局记忆失败不影响核心写作流程。
  }
}

function normalizePanelLayout(
  layout: PanelLayout,
  visibility: PanelVisibility
): PanelLayout {
  const { chapters, editor, memory } = visibility

  // 收起左侧时，中右 50:50
  if (!chapters && editor && memory) {
    return { chapters: 0, editor: 50, memory: 50 }
  }

  // 收起中间时，左右 20:80
  if (chapters && !editor && memory) {
    return { chapters: 20, editor: 0, memory: 80 }
  }

  // 收起右侧时，左中 20:80
  if (chapters && editor && !memory) {
    return { chapters: 20, editor: 80, memory: 0 }
  }

  // 三个都显示时，左侧固定20%
  if (chapters && editor && memory) {
    const remaining = 80
    const editorRatio = layout.editor / (layout.editor + layout.memory) || 0.5
    return {
      chapters: 20,
      editor: Math.round(remaining * editorRatio),
      memory: Math.round(remaining * (1 - editorRatio)),
    }
  }

  // 其他情况（只有一个显示或都不显示）
  const visibleKeys = (Object.keys(visibility) as PanelKey[]).filter(
    (key) => visibility[key]
  )
  if (visibleKeys.length === 0) {
    return defaultPanelLayout
  }

  const each = Math.round(100 / visibleKeys.length)
  const nextLayout: PanelLayout = { chapters: 0, editor: 0, memory: 0 }
  visibleKeys.forEach((key, index) => {
    nextLayout[key] = index === visibleKeys.length - 1
        ? 100 - each * (visibleKeys.length - 1)
        : each
  })

  return nextLayout
}

function areAllPanelsVisible(visibility: PanelVisibility) {
  return visibility.chapters && visibility.editor && visibility.memory
}

function sortChapterIds(project: NovelProject, chapterIds: string[]) {
  const selectedIds = new Set(chapterIds)
  return project.chapters
    .filter((chapter) => selectedIds.has(chapter.id))
    .map((chapter) => chapter.id)
}

function estimateTokens(value: unknown) {
  const text = typeof value === "string" ? value : JSON.stringify(value)
  return Math.max(0, Math.ceil((text?.length ?? 0) / 1.8))
}

function parseDraftPreview(fallbackTitle: string, raw: string) {
  const trimmed = raw.trim()
  const [firstLine = fallbackTitle, ...rest] = trimmed.split("\n")

  return {
    title: firstLine.replace(/^#+\s*/, "").trim() || fallbackTitle,
    content: rest.join("\n").trim() || trimmed,
  }
}

function createEmptyRunStats(): AnalysisRunStats {
  return {
    count: 0,
    totalTokens: 0,
    totalMs: 0,
    maxTokens: 0,
    maxMs: 0,
  }
}

function addRunStat(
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

function getChapterLabel(chapter: NovelProject["chapters"][number]) {
  return (
    chapter.title.match(
      /^\s*(第[零〇一二两三四五六七八九十百千万\d]+[章节回卷集部篇])/
    )?.[1] ?? `第${chapter.index}章`
  )
}

function getChapterBatchLabel(chapters: NovelProject["chapters"]) {
  if (chapters.length === 0) {
    return "当前批次"
  }
  if (chapters.length === 1) {
    return getChapterLabel(chapters[0])
  }

  return `第${chapters[0].index}-${chapters.at(-1)?.index ?? chapters[0].index}章`
}

function getChapterBatchLogName(chapters: NovelProject["chapters"]) {
  if (chapters.length === 0) {
    return "chapter-batch.json"
  }
  if (chapters.length === 1) {
    return `${chapters[0].id}.json`
  }

  return `chapter-${chapters[0].id}-${chapters.at(-1)?.id ?? chapters[0].id}.json`
}

function createChapterBatches(
  chapters: NovelProject["chapters"],
  batchSize: number
) {
  const size = Math.max(1, batchSize)
  const batches: NovelProject["chapters"][] = []

  for (let index = 0; index < chapters.length; index += size) {
    batches.push(chapters.slice(index, index + size))
  }

  return batches
}

function createChapterRun(
  chapter: NovelProject["chapters"][number]
): AnalysisChapterRun {
  return {
    id: chapter.id,
    index: chapter.index,
    title: chapter.title || getChapterLabel(chapter),
    status: "pending",
    attempts: [],
  }
}

function getAnalyzeAttemptProviderLabel(
  providerIds: string[],
  providers: AiProvider[]
) {
  const providerNames = providerIds.map((providerId) => {
    const provider = providers.find((item) => item.id === providerId)
    return provider ? getProviderName(provider) : providerId
  })
  const uniqueProviderNames = Array.from(new Set(providerNames))

  return uniqueProviderNames.length > 0
    ? uniqueProviderNames.join(" / ")
    : "按当前绑定"
}

function getAnalyzeAttemptProviderIds(
  providerOverrideId: string | undefined,
  agentIds: ChapterAgentKey[] | undefined,
  sceneProviderIds: Record<SceneKey, string>,
  providers: AiProvider[]
) {
  if (providerOverrideId) {
    return [providerOverrideId]
  }
  const targetAgentIds =
    agentIds && agentIds.length > 0 ? agentIds : chapterAgentKeys
  const providerIds = targetAgentIds
    .map((agentId) => getAgentProviderId(agentId, sceneProviderIds, providers))
    .filter((providerId): providerId is string => Boolean(providerId))

  return Array.from(new Set(providerIds))
}

function cleanChapterError(
  message: string,
  chapter: NovelProject["chapters"][number],
  chapterLabel = getChapterLabel(chapter)
) {
  if (!chapter.title || chapter.title === chapterLabel) {
    return message
  }

  return message.replaceAll(chapter.title, chapterLabel)
}

function cleanChapterBatchError(
  message: string,
  chapters: NovelProject["chapters"]
) {
  return chapters.reduce(
    (current, chapter) =>
      cleanChapterError(current, chapter, getChapterLabel(chapter)),
    message
  )
}

function toLines(value: string) {
  return value
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean)
}

function formatMemoryMeta(item: MemoryItem) {
  const parts = [
    item.firstSeen ? `首次：${item.firstSeen}` : "",
    item.lastSeen ? `最近：${item.lastSeen}` : "",
    item.status && item.status !== "进行中"
      ? `状态：${getMemoryStatusLabel(item.status)}`
      : "",
    item.importance ? `重要度：${item.importance}` : "",
  ].filter(Boolean)

  return parts.length > 0 ? parts.join(" / ") : "来源待补充"
}

function getMemoryStatusLabel(status?: MemoryItem["status"]) {
  if (status === "已解决") {
    return "已解决"
  }
  if (status === "已废弃") {
    return "已废弃"
  }

  return "进行中"
}

async function readResponseError(response: Response) {
  const text = await response.text()
  if (!text.trim()) {
    return ""
  }

  try {
    const data = JSON.parse(text) as { error?: string; message?: string }
    return data.error || data.message || text.slice(0, 200)
  } catch {
    return text.slice(0, 200)
  }
}

function parseStreamEvent(line: string) {
  try {
    return JSON.parse(line) as {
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
      note?: string
      plan?: unknown
      request?: unknown
    }
  } catch {
    throw new Error(`AI 流式返回非 JSON：${line.slice(0, 120)}`)
  }
}

function parseAnalyzeEvent(line: string) {
  try {
    return JSON.parse(line) as {
      type: "agentStart" | "agentDone" | "agentError" | "done" | "error"
      agent?: string
      label?: string
      description?: string
      elapsedMs?: number
      request?: unknown
      result?: unknown
      error?: string
      mode?: "chapterAnalyze"
      memory?: Memory
      note?: string
      agents?: Array<{ id: string; label: string; elapsedMs: number }>
      chapterFact?: unknown
    }
  } catch {
    throw new Error(`AI 搜刮流式返回非 JSON：${line.slice(0, 120)}`)
  }
}

function isSavedFactData(value: unknown): value is SavedFactData {
  if (!value || typeof value !== "object") {
    return false
  }

  const fact = value as Partial<SavedFactData>
  return (
    Array.isArray(fact.chapterIds) &&
    fact.chapterIds.length > 0 &&
    fact.chapterIds.every((id) => typeof id === "string") &&
    typeof fact.sourceHash === "string" &&
    typeof fact.extractorVersion === "number" &&
    Boolean(fact.fact && typeof fact.fact === "object")
  )
}

function getFactForChapters(
  fact: SavedFactData | undefined,
  chapters: NovelProject["chapters"]
) {
  if (
    !fact ||
    fact.chapterIds.length !== chapters.length ||
    fact.chapterIds.some((id, index) => id !== chapters[index]?.id)
  ) {
    return undefined
  }

  return fact
}

function getFactRequestChapters(
  chapters: NovelProject["chapters"],
  fact?: SavedFactData
) {
  return fact
    ? chapters.map((chapter) => ({ ...chapter, content: "" }))
    : chapters
}

function isMemoryEmpty(memory: Memory) {
  return (
    !memory.summary.trim() &&
    memory.outline.length === 0 &&
    memory.characters.length === 0 &&
    memory.style.length === 0 &&
    memory.timeline.length === 0 &&
    memory.unresolved.length === 0 &&
    memory.goldenFinger.length === 0 &&
    memory.worldbuilding.length === 0 &&
    memory.constraints.length === 0 &&
    memory.analyzedChapterIds.length === 0
  )
}

function upsertAgentStatus(
  agents: AnalysisAgentStatus[],
  next: AnalysisAgentStatus
) {
  const index = agents.findIndex((agent) => agent.id === next.id)
  if (index < 0) {
    return [...agents, next]
  }

  return agents.map((agent, itemIndex) =>
    itemIndex === index ? { ...agent, ...next } : agent
  )
}

function getAgentDetail(result: unknown) {
  if (!result || typeof result !== "object") {
    return "已完成"
  }

  const rawValue = result as Record<string, unknown>
  const value =
    rawValue.fact && typeof rawValue.fact === "object"
      ? (rawValue.fact as Record<string, unknown>)
      : rawValue
  const parts = [
    getArrayCount(value.events, "事件"),
    getArrayCount(value.outline, "大纲"),
    getArrayCount(value.timeline, "时间线"),
    getArrayCount(value.characters, "角色"),
    getArrayCount(value.settings, "设定"),
    getArrayCount(value.foreshadows, "伏笔"),
    getArrayCount(value.style, "风格"),
    getArrayCount(value.unresolved, "伏笔"),
    getArrayCount(value.goldenFinger, "金手指"),
    getArrayCount(value.worldbuilding, "世界观"),
    getArrayCount(value.constraints, "约束"),
  ].filter(Boolean)

  return parts.length > 0 ? parts.join(" / ") : "已完成"
}

function getArrayCount(value: unknown, label: string) {
  return Array.isArray(value) && value.length > 0
    ? `${label} ${value.length}`
    : ""
}

function getAgentStatusLabel(status: AnalysisAgentStatus["status"]) {
  if (status === "running") {
    return "运行中"
  }
  if (status === "done") {
    return "完成"
  }
  if (status === "error") {
    return "异常"
  }

  return "待命"
}

function isChapterAgentKey(value: string): value is ChapterAgentKey {
  return chapterAgentKeys.includes(value as ChapterAgentKey)
}

function isRetryableAgentKey(value: string): value is RetryableAgentKey {
  return (
    value === "memoryCompact" ||
    isChapterAgentKey(value) ||
    isContinuationAgentKey(value)
  )
}

function isContinuationAgentKey(value: string): value is ContinuationAgentKey {
  return [
    "continuePlan",
    "continueDraft",
    "continueReview",
    "continueRevise",
  ].includes(value as ContinuationAgentKey)
}

function getAgentSceneKey(agentId: ChapterAgentKey): SceneKey {
  if (agentId === "plot") {
    return "plotAnalyze"
  }
  if (agentId === "timeline") {
    return "timelineAnalyze"
  }
  if (agentId === "characters") {
    return "characterAnalyze"
  }
  if (agentId === "setting") {
    return "settingAnalyze"
  }

  return "styleAnalyze"
}

function getContinuationAgentSceneKey(agentId: ContinuationAgentKey): SceneKey {
  if (agentId === "continuePlan") {
    return "continuePlan"
  }
  if (agentId === "continueDraft") {
    return "continueDraft"
  }
  if (agentId === "continueReview") {
    return "continueReview"
  }

  return "continueRevise"
}

function getContinuationAgentProviderId(
  agentId: ContinuationAgentKey,
  sceneProviderIds: Record<SceneKey, string>,
  providers: AiProvider[],
  providerOverrideId?: string
) {
  if (providerOverrideId) {
    return providerOverrideId
  }

  const providerId = sceneProviderIds[getContinuationAgentSceneKey(agentId)]
  return providers.some((provider) => provider.id === providerId)
    ? providerId
    : (providers[0]?.id ?? "")
}

function getProviderName(provider: AiProvider) {
  return provider.name || provider.model || provider.id
}

function getProviderText(
  providerId: string | undefined,
  providers: AiProvider[]
) {
  const provider = providers.find((item) => item.id === providerId)
  return (
    provider?.model || (provider ? getProviderName(provider) : providerId) || ""
  )
}

function getAgentProviderText(
  agentId: ChapterAgentKey,
  sceneProviderIds: Record<SceneKey, string>,
  providers: AiProvider[],
  providerOverrideId?: string
) {
  return getProviderText(
    getAgentProviderId(
      agentId,
      sceneProviderIds,
      providers,
      providerOverrideId
    ),
    providers
  )
}

function getAgentProviderId(
  agentId: ChapterAgentKey,
  sceneProviderIds: Record<SceneKey, string>,
  providers: AiProvider[],
  providerOverrideId?: string
) {
  if (providerOverrideId) {
    return providerOverrideId
  }

  const providerId = sceneProviderIds[getAgentSceneKey(agentId)]
  return providers.some((provider) => provider.id === providerId)
    ? providerId
    : (providers[0]?.id ?? "")
}

function getContinuationAgentLabel(agentId: ContinuationAgentKey) {
  if (agentId === "continuePlan") {
    return "章节规划 Agent"
  }
  if (agentId === "continueDraft") {
    return "正文续写 Agent"
  }
  if (agentId === "continueReview") {
    return "续写自检 Agent"
  }

  return "续写修订 Agent"
}

function getContinuationAgentDescription(agentId: ContinuationAgentKey) {
  if (agentId === "continuePlan") {
    return "规划下一章关键节拍"
  }
  if (agentId === "continueDraft") {
    return "根据规划和上下文生成正文"
  }
  if (agentId === "continueReview") {
    return "检查正文承接、设定和计划一致性"
  }

  return "仅在自检发现严重问题时修订正文"
}

function getFailedAgentIds(agents: AnalysisAgentStatus[]) {
  return agents
    .filter((agent) => agent.status === "error" && isChapterAgentKey(agent.id))
    .map((agent) => agent.id as ChapterAgentKey)
}

function getAvailableProviders(providers: AiProvider[]) {
  return providers.filter((provider) => provider.enabled)
}

function getOrderedProviders(providerId: string, providers: AiProvider[]) {
  const availableProviders = getAvailableProviders(providers)
  const currentIndex = availableProviders.findIndex(
    (provider) => provider.id === providerId
  )
  if (currentIndex < 0) {
    return availableProviders
  }

  return [
    ...availableProviders.slice(currentIndex),
    ...availableProviders.slice(0, currentIndex),
  ]
}

function getAgentLabel(agentId: ChapterAgentKey) {
  if (agentId === "plot") {
    return "剧情 Agent"
  }
  if (agentId === "timeline") {
    return "时间线 Agent"
  }
  if (agentId === "characters") {
    return "角色 Agent"
  }
  if (agentId === "setting") {
    return "设定 Agent"
  }

  return "风格 Agent"
}

function markAgentsRetrying(
  agents: AnalysisAgentStatus[],
  agentIds: ChapterAgentKey[],
  providerId?: string,
  providerText?: string
) {
  const retryIds = new Set(agentIds)

  return agents.map((agent) =>
    retryIds.has(agent.id as ChapterAgentKey)
      ? {
          ...agent,
          status: "running" as const,
          startedAt: Date.now(),
          finishedAt: 0,
          elapsedMs: 0,
          detail: "重试中",
          providerId: providerId || agent.providerId,
          providerText: providerText || agent.providerText,
          retryNextAt: 0,
          retryProviderId: "",
          retryProviderName: "",
        }
      : agent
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
  const isFormatCleanupDone = agent.id === "formatCleanup" && agent.status === "done"
  const formatResult = isFormatCleanupDone ? agent.result as { chapterId?: string } | undefined : undefined
  const formatChapterId = formatResult?.chapterId

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between border-b border-border/50 pb-1">
        <div className="flex gap-1">
          <button
            type="button"
            className={cn(
              "rounded px-2 py-0.5 text-xs",
              activeTab === "response"
                ? "bg-primary text-primary-foreground"
                : "hover:bg-muted"
            )}
            onClick={() => setActiveTab("response")}
          >
            响应结果
          </button>
          <button
            type="button"
            className={cn(
              "rounded px-2 py-0.5 text-xs",
              activeTab === "request"
                ? "bg-primary text-primary-foreground"
                : "hover:bg-muted"
            )}
            onClick={() => setActiveTab("request")}
          >
            请求参数
          </button>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            className="rounded p-1 hover:bg-muted"
            onClick={() => setExpanded(!expanded)}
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
          <JsonView
            data={currentData}
            shouldExpandNode={expanded ? allExpanded : collapseAllNested}
            style={darkStyles}
          />
        ) : (
          <div className="text-muted-foreground">
            {activeTab === "request" ? "暂无请求数据" : "暂无响应数据"}
          </div>
        )}
      </div>
      {isFormatCleanupDone && hasOriginalContent && formatChapterId && (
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
      )}
    </div>
  )
}

function formatElapsed(startedAt: number, now: number) {
  if (!startedAt) {
    return "--"
  }

  return formatDuration(now - startedAt)
}

function formatDuration(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`
}

function createCompactedMemory(current: Memory, incoming: Memory): Memory {
  return mergeMemory(
    current,
    {
      ...incoming,
      summary: current.summary,
      analyzedChapterIds: current.analyzedChapterIds,
    },
    { allowNewItems: false }
  )
}

function formatMemoryCountChanges(before: Memory, after: Memory) {
  const groups: Array<[string, keyof Memory]> = [
    ["大纲", "outline"],
    ["角色", "characters"],
    ["风格", "style"],
    ["时间线", "timeline"],
    ["伏笔", "unresolved"],
    ["金手指", "goldenFinger"],
    ["世界观", "worldbuilding"],
    ["约束", "constraints"],
  ]
  const changes = groups
    .map(([label, key]) => {
      const beforeCount = Array.isArray(before[key]) ? before[key].length : 0
      const afterCount = Array.isArray(after[key]) ? after[key].length : 0

      return beforeCount === afterCount
        ? ""
        : `${label} ${beforeCount} -> ${afterCount}`
    })
    .filter(Boolean)

  return changes.length > 0 ? changes.join("；") : "数量无变化，已有内容均保留"
}

function collectMemoryHighlights(memory?: Memory) {
  if (!memory) {
    return []
  }

  const highlights: string[] = []
  if (memory.summary) {
    highlights.push(`摘要：${memory.summary}`)
  }
  highlights.push(
    ...memory.outline.slice(0, 2).map((item) => `大纲：${item.text}`)
  )
  highlights.push(
    ...memory.characters
      .slice(0, 2)
      .map((item) => `角色：${item.name} ${item.summary || item.role}`)
  )
  highlights.push(
    ...memory.unresolved.slice(0, 1).map((item) => `伏笔：${item.text}`)
  )
  highlights.push(
    ...memory.goldenFinger.slice(0, 1).map((item) => `金手指：${item.text}`)
  )
  highlights.push(
    ...memory.worldbuilding.slice(0, 1).map((item) => `世界观：${item.text}`)
  )
  highlights.push(
    ...memory.constraints.slice(0, 1).map((item) => `约束：${item.text}`)
  )

  return highlights.filter(Boolean).slice(0, 5)
}

function WorkspaceDetailPanel({
  workspacePath,
  projects,
  onChooseTxt,
}: {
  workspacePath: string
  projects: ProjectSummary[]
  onChooseTxt: () => void
}) {
  return (
    <>
      <aside className="flex w-72 shrink-0 flex-col border-r">
        <div className="flex flex-col gap-2 border-b p-4">
          <h2 className="truncate text-sm font-medium">
            {getWorkspaceName(workspacePath)}
          </h2>
          <p className="truncate text-xs text-muted-foreground">
            {workspacePath}
          </p>
        </div>
        <div className="flex flex-col gap-3 p-3">
          <Field>
            <FieldTitle>章节目录</FieldTitle>
            <FieldDescription>
              {projects.length > 0
                ? "正在打开已绑定 TXT"
                : "选择 TXT 后显示章节树"}
            </FieldDescription>
          </Field>
          {projects.length === 0 ? (
            <Button onClick={onChooseTxt}>
              <UploadIcon data-icon="inline-start" />
              选择 TXT
            </Button>
          ) : null}
        </div>
      </aside>
      <section className="min-w-0 flex-1 p-5">
        {projects.length > 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Loader2Icon />
              </EmptyMedia>
              <EmptyTitle>正在打开已绑定 TXT</EmptyTitle>
              <EmptyDescription>
                稍等一下，会直接进入章节列表。
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FileTextIcon />
              </EmptyMedia>
              <EmptyTitle>还没有 TXT 项目</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button onClick={onChooseTxt}>
                <UploadIcon data-icon="inline-start" />
                选择 TXT
              </Button>
            </EmptyContent>
          </Empty>
        )}
      </section>
    </>
  )
}

function ProjectPanel({
  project,
  activeChapterId,
  selectedChapterIds,
  order,
  showChapterTitle,
  activeTab,
  isChapterSelectDisabled,
  isUploading,
  isDeletingChapters,
  onSelect,
  onSelectionChange,
  onUploadChapters,
  onDeleteChapters,
  onOrderChange,
  onShowChapterTitleChange,
  onOpenWorkspace,
  onOpenSettings,
}: {
  project: NovelProject
  activeChapterId: string
  selectedChapterIds: string[]
  order: "asc" | "desc"
  showChapterTitle: boolean
  activeTab: MainTab
  isChapterSelectDisabled: boolean
  isUploading: boolean
  isDeletingChapters: boolean
  onSelect: (chapterId: string) => void
  onSelectionChange: (chapterIds: string[]) => void
  onUploadChapters: (chapterIds: string[]) => void
  onDeleteChapters: (chapterIds: string[]) => void
  onOrderChange: (order: "asc" | "desc") => void
  onShowChapterTitleChange: (show: boolean) => void
  onOpenWorkspace: () => void
  onOpenSettings: () => void
}) {
  const [menu, setMenu] = useState<{
    x: number
    y: number
    chapterId: string
  } | null>(null)
  const [chapterSearch, setChapterSearch] = useState("")
  const wordCount = project.chapters.reduce(
    (sum, chapter) => sum + chapter.wordCount,
    0
  )

  const filteredChapters = chapterSearch.trim()
    ? project.chapters.filter((chapter) =>
        chapter.title.toLowerCase().includes(chapterSearch.toLowerCase())
      )
    : project.chapters
  const chapters =
    order === "asc" ? filteredChapters : [...filteredChapters].reverse()
  const selectedIds = new Set(selectedChapterIds)
  const analyzedIds = new Set(project.memory.analyzedChapterIds)
  const sourceChapterCount =
    project.sourceChapterCount ?? project.chapters.length

  useEffect(() => {
    if (!menu) {
      return
    }

    function closeMenu() {
      setMenu(null)
    }

    window.addEventListener("click", closeMenu)
    window.addEventListener("keydown", closeMenu)

    return () => {
      window.removeEventListener("click", closeMenu)
      window.removeEventListener("keydown", closeMenu)
    }
  }, [menu])

  function selectChapterItem(
    chapterId: string,
    event: MouseEvent<HTMLButtonElement>
  ) {
    if (event.shiftKey && selectedChapterIds.length > 0) {
      onSelectionChange(selectChapterRange(chapterId))
      onSelect(chapterId)
      return
    }

    if (event.metaKey || event.ctrlKey) {
      const next = selectedIds.has(chapterId)
        ? selectedChapterIds.filter((id) => id !== chapterId)
        : [...selectedChapterIds, chapterId]
      onSelectionChange(sortChapterIds(project, next))
      onSelect(chapterId)
      return
    }

    // 如果点击已选中的章节，取消选择
    if (selectedIds.has(chapterId)) {
      onSelectionChange(selectedChapterIds.filter((id) => id !== chapterId))
      onSelect(chapterId)
      return
    }

    onSelectionChange([chapterId])
    onSelect(chapterId)
  }

  function selectChapterRange(chapterId: string) {
    const anchorId = selectedChapterIds.at(-1) ?? activeChapterId
    const start = project.chapters.findIndex(
      (chapter) => chapter.id === anchorId
    )
    const end = project.chapters.findIndex(
      (chapter) => chapter.id === chapterId
    )
    if (start < 0 || end < 0) {
      return [chapterId]
    }

    const [from, to] = start < end ? [start, end] : [end, start]
    return project.chapters.slice(from, to + 1).map((chapter) => chapter.id)
  }

  function openChapterMenu(
    chapterId: string,
    event: MouseEvent<HTMLButtonElement>
  ) {
    event.preventDefault()
    if (!selectedIds.has(chapterId)) {
      onSelectionChange([chapterId])
      onSelect(chapterId)
    }

    setMenu({ x: event.clientX, y: event.clientY, chapterId })
  }

  function uploadSelected() {
    const chapterIds = getMenuChapterIds()
    if (chapterIds.length === 0) {
      return
    }
    setMenu(null)
    onUploadChapters(chapterIds)
  }

  function deleteSelected() {
    const chapterIds = getMenuChapterIds()
    if (chapterIds.length === 0) {
      return
    }
    setMenu(null)
    onDeleteChapters(chapterIds)
  }

  function getMenuChapterIds() {
    if (!menu) {
      return []
    }

    const chapterIds = selectedIds.has(menu.chapterId)
      ? selectedChapterIds
      : [menu.chapterId]
    return sortChapterIds(project, chapterIds)
  }

  return (
    <aside className="flex h-full flex-col">
      <div className="flex flex-col gap-3 border-b p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-medium">{project.name}</h2>
            <p className="text-xs text-muted-foreground">
              {project.chapters.length} 章 / {wordCount.toLocaleString()} 字
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={onOpenWorkspace}>
            <FolderOpenIcon data-icon="inline-start" />
            本地
          </Button>
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-2 border-b p-2">
          <div className="flex items-center gap-1">
            <Input
              placeholder="搜索章节..."
              value={chapterSearch}
              onChange={(e) => setChapterSearch(e.target.value)}
              className="h-8 flex-1"
            />
            <Button
              variant="outline"
              size="icon"
              className="size-8 shrink-0"
              onClick={() => onShowChapterTitleChange(!showChapterTitle)}
              title={showChapterTitle ? "只显示章节号" : "显示完整标题"}
            >
              {showChapterTitle ? (
                <EyeIcon className="size-3.5" />
              ) : (
                <EyeOffIcon className="size-3.5" />
              )}
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="size-8 shrink-0"
              onClick={() => onOrderChange(order === "asc" ? "desc" : "asc")}
              title={order === "asc" ? "切换为倒序" : "切换为正序"}
            >
              {order === "asc" ? (
                <ArrowDownIcon className="size-3.5" />
              ) : (
                <ArrowUpIcon className="size-3.5" />
              )}
            </Button>
          </div>
        </div>
        <div className="flex flex-col gap-1 p-2">
          {chapters.map((chapter) => {
            const isContinuedChapter = chapter.index > sourceChapterCount
            const displayTitle = showChapterTitle
              ? chapter.title
              : chapter.title.match(/^(第[零〇一二两三四五六七八九十百千万\d]+[章节回卷集部篇])/)?.[1] || chapter.title
            return (
              <Button
                key={chapter.id}
                variant={
                  selectedIds.has(chapter.id) || chapter.id === activeChapterId
                    ? "secondary"
                    : "ghost"
                }
                className="justify-start"
                disabled={isChapterSelectDisabled}
                onClick={(event) => selectChapterItem(chapter.id, event)}
                onContextMenu={(event) => openChapterMenu(chapter.id, event)}
              >
                <span className="min-w-0 flex-1 truncate text-left" title={chapter.title}>
                  {displayTitle}
                </span>
                <span className="ml-auto flex shrink-0 items-center gap-1 text-muted-foreground">
                  {analyzedIds.has(chapter.id) ? (
                    <BookOpenIcon
                      aria-label="已分析"
                      className="size-3.5 text-blue-500"
                    />
                  ) : null}
                  {isContinuedChapter ? (
                    <SparklesIcon
                      aria-label="续写章节"
                      className="size-3.5 text-primary"
                    />
                  ) : null}
                  {chapter.uploadedAt ? (
                    <CheckCircle2Icon
                      aria-label="已上传"
                      className="size-3.5 text-emerald-600"
                    />
                  ) : null}
                </span>
              </Button>
            )
          })}
        </div>
      </ScrollArea>
      {menu ? (
        <div
          className="fixed z-50 min-w-32 rounded-lg border bg-popover p-1 shadow-md"
          style={{ left: menu.x, top: menu.y }}
          onClick={(event) => event.stopPropagation()}
        >
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start"
            disabled={isUploading || isDeletingChapters}
            onClick={uploadSelected}
          >
            {isUploading ? (
              <Loader2Icon data-icon="inline-start" />
            ) : (
              <UploadIcon data-icon="inline-start" />
            )}
            上传
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start text-destructive hover:text-destructive"
            disabled={isUploading || isDeletingChapters}
            onClick={deleteSelected}
          >
            {isDeletingChapters ? (
              <Loader2Icon data-icon="inline-start" />
            ) : (
              <Trash2Icon data-icon="inline-start" />
            )}
            删除
          </Button>
        </div>
      ) : null}
      <div className="border-t p-2">
        <Button
          variant={activeTab === "settings" ? "secondary" : "ghost"}
          className="w-full justify-start"
          onClick={onOpenSettings}
        >
          <SettingsIcon data-icon="inline-start" />
          设置
        </Button>
      </div>
    </aside>
  )
}

function DiffViewDialog({
  open,
  onClose,
  original,
  formatted,
}: {
  open: boolean
  onClose: () => void
  original: string
  formatted: string
}) {
  if (!open) return null

  const changes = diff.diffLines(original, formatted)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="flex h-[80vh] w-[90vw] max-w-6xl flex-col rounded-lg border bg-background shadow-lg">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="text-lg font-medium">格式对比</h2>
          <Button variant="ghost" size="icon" onClick={onClose}>
            <XIcon className="size-4" />
          </Button>
        </div>
        <div className="flex-1 overflow-hidden">
          <div className="grid h-full grid-cols-2 divide-x">
            <div className="flex flex-col">
              <div className="border-b bg-muted/50 px-4 py-2 text-sm font-medium">
                原文
              </div>
              <ScrollArea className="flex-1">
                <pre className="p-4 text-sm leading-7 whitespace-pre-wrap">
                  {changes.map((part, index) => {
                    if (part.added) return null
                    return (
                      <span
                        key={index}
                        className={part.removed ? "bg-red-500/20 text-red-700 dark:text-red-400" : ""}
                      >
                        {part.value}
                      </span>
                    )
                  })}
                </pre>
              </ScrollArea>
            </div>
            <div className="flex flex-col">
              <div className="border-b bg-muted/50 px-4 py-2 text-sm font-medium">
                整理后
              </div>
              <ScrollArea className="flex-1">
                <pre className="p-4 text-sm leading-7 whitespace-pre-wrap">
                  {changes.map((part, index) => {
                    if (part.removed) return null
                    return (
                      <span
                        key={index}
                        className={part.added ? "bg-green-500/20 text-green-700 dark:text-green-400" : ""}
                      >
                        {part.value}
                      </span>
                    )
                  })}
                </pre>
              </ScrollArea>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function EditorPanel({
  activeChapter,
  isFormatting,
  onFormat,
  onRestore,
  onShowDiff,
  hasOriginalContent,
  onContentChange,
}: {
  activeChapter?: NovelProject["chapters"][number]
  isFormatting: boolean
  onFormat: (chapterId: string) => void
  onRestore?: (chapterId: string) => void
  onShowDiff?: (chapterId: string) => void
  hasOriginalContent?: boolean
  onContentChange?: (chapterId: string, content: string) => void
}) {
  const continuationPreview = useContinuationPreviewStore(
    (state) => state.preview
  )
  const [isEditing, setIsEditing] = useState(false)
  const [editContent, setEditContent] = useState("")
  const displayedChapter = continuationPreview?.chapter ?? activeChapter

  function handleCopy() {
    if (!displayedChapter) return
    navigator.clipboard.writeText(displayedChapter.content).then(() => {
      toast.success("已复制到剪贴板")
    })
  }

  function handleEditToggle() {
    if (isEditing) {
      if (activeChapter && onContentChange) {
        onContentChange(activeChapter.id, editContent)
      }
      setIsEditing(false)
    } else {
      setEditContent(activeChapter?.content ?? "")
      setIsEditing(true)
    }
  }

  if (!displayedChapter) {
    return <section className="h-full" />
  }

  return (
    <section className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b px-4 py-2">
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            className="size-8"
            onClick={() => onFormat(displayedChapter.id)}
            disabled={isFormatting || Boolean(continuationPreview)}
            title="整理格式"
          >
            {isFormatting ? (
              <Loader2Icon className="size-4 animate-spin" />
            ) : (
              <SparklesIcon className="size-4" />
            )}
          </Button>
          {hasOriginalContent && activeChapter && (
            <>
              <Button
                size="icon"
                variant="ghost"
                className="size-8"
                onClick={() => onRestore?.(activeChapter.id)}
                title="还原格式"
              >
                <RefreshCwIcon className="size-4" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="size-8"
                onClick={() => onShowDiff?.(activeChapter.id)}
                title="对比差异"
              >
                <SquareSplitVerticalIcon className="size-4" />
              </Button>
            </>
          )}
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            className="size-8"
            onClick={handleCopy}
            title="复制内容"
          >
            <CopyIcon className="size-4" />
          </Button>
          <Button
            size="icon"
            variant={isEditing ? "secondary" : "ghost"}
            className="size-8"
            onClick={handleEditToggle}
            disabled={Boolean(continuationPreview)}
            title={isEditing ? "保存并预览" : "编辑"}
          >
            <FileTextIcon className="size-4" />
          </Button>
        </div>
      </div>
      {isEditing ? (
        <Textarea
          className="flex-1 resize-none rounded-none border-0 p-6 focus-visible:ring-0"
          value={editContent}
          onChange={(e) => setEditContent(e.target.value)}
        />
      ) : (
        <ScrollArea className="flex-1">
          <article className="mx-auto flex max-w-3xl flex-col gap-5 p-6">
            <div className="flex items-center gap-2">
              <h2 className="min-w-0 flex-1 truncate text-base font-medium">
                {displayedChapter.title}
              </h2>
              {continuationPreview ? (
                <Badge variant="secondary">
                  {continuationPreview.phase === "revise"
                    ? "修订预览"
                    : "续写预览"}
                </Badge>
              ) : null}
            </div>
            <p className="text-sm leading-7 whitespace-pre-wrap">
              {displayedChapter.content}
            </p>
          </article>
        </ScrollArea>
      )}
    </section>
  )
}

function AiPanel({
  project,
  settings,
  isAnalyzing,
  isAnalyzeStopping,
  isCompacting,
  isWriting,
  isFormatting,
  analysisProgress,
  analysisActivity,
  analysisError,
  modelStats,
  canContinue,
  selectedChapterCount,
  isLoadingFactsAnalysis,
  onAnalyze,
  onAnalyzeFacts,
  onPauseAnalyze,
  onContinue,
  onCompactMemory,
  providers,
  sceneProviderIds,
  onRetryAgent,
  onSettingsChange,
  onAnalyzeChapter,
  webDAVEnabled,
  syncState,
  formatOriginalContents,
  onRestoreFormat,
  onShowDiff,
}: {
  project: NovelProject
  settings: WorkspaceSettings
  isAnalyzing: boolean
  isAnalyzeStopping: boolean
  isCompacting: boolean
  isWriting: boolean
  isFormatting: boolean
  analysisProgress: { done: number; total: number }
  analysisActivity: AnalysisActivity
  analysisError: AnalysisError | null
  modelStats: Record<string, ModelAnalysisStat>
  canContinue: boolean
  selectedChapterCount: number
  isLoadingFactsAnalysis: boolean
  onAnalyze: () => void
  onAnalyzeFacts: () => void
  onPauseAnalyze: () => void
  onContinue: () => void
  onCompactMemory: () => void
  providers: AiProvider[]
  sceneProviderIds: Record<SceneKey, string>
  onRetryAgent: (agentId: string, providerId?: string) => void
  onSettingsChange: (settings: WorkspaceSettings) => void
  onAnalyzeChapter: (chapterIds: string[]) => void
  webDAVEnabled: boolean
  syncState?: WebDAVSyncState
  formatOriginalContents?: Record<string, string>
  onRestoreFormat?: (chapterId: string) => void
  onShowDiff?: (chapterId: string) => void
}) {
  const [openSettingsPanel, setOpenSettingsPanel] = useState<
    "" | "analyze" | "writing" | "prompt" | "upload"
  >("")
  const [showUploadKey, setShowUploadKey] = useState(false)
  const [showFocusCharacters, setShowFocusCharacters] = useState(false)
  const sourceChapters = project.chapters.slice(0, project.sourceChapterCount)
  const analyzedChapterIds = new Set(project.memory.analyzedChapterIds)
  const pendingChapters = sourceChapters.filter(
    (chapter) => !analyzedChapterIds.has(chapter.id)
  )
  const manualAnalyzeChapters = pendingChapters.slice(
    0,
    Math.max(1, settings.analyzeChapterBatchCount)
  )
  const manualAnalyzeCount =
    manualAnalyzeChapters.length || settings.analyzeChapterBatchCount
  const effectiveTargetWords = settings.targetWords
  const effectiveRecentChapterCount = settings.recentChapterCount
  const effectiveContinueChapterCount = settings.continueChapterCount
  const effectiveAnalyzeBatchCount = settings.analyzeChapterBatchCount
  const effectiveAnalyzeRetryDelaySeconds = settings.analyzeRetryDelaySeconds
  const availableFocusCharacters = project.memory.characters.filter(
    (character) => !character.disabled
  )
  const availableFocusCharacterIds = new Set(
    availableFocusCharacters.map((character) => character.id)
  )
  const focusCharacterIds = (settings.focusCharacterIds ?? []).filter((id) =>
    availableFocusCharacterIds.has(id)
  )
  const analyzeChapterDisabled =
    isWriting ||
    isAnalyzing ||
    isCompacting ||
    manualAnalyzeChapters.length === 0

  function toggleSettingsPanel(
    panel: "analyze" | "writing" | "prompt" | "upload"
  ) {
    setOpenSettingsPanel((current) => (current === panel ? "" : panel))
  }

  return (
    <aside className="flex h-full flex-col">
      <div className="flex flex-col gap-3 border-b p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-medium">AI</h2>
            <p className="truncate text-xs text-muted-foreground">
              搜刮项目记忆，并根据沉淀设定续写下一章
            </p>
          </div>
          <div className="flex min-w-0 flex-wrap justify-end gap-2">
            {isAnalyzing ? (
              <Button variant="outline" onClick={onPauseAnalyze}>
                {isAnalyzeStopping ? (
                  <BotIcon data-icon="inline-start" />
                ) : (
                  <PauseIcon data-icon="inline-start" />
                )}
                {isAnalyzeStopping ? "继续" : "暂停"}
              </Button>
            ) : (
              <Button
                variant="outline"
                disabled={
                  isWriting || isCompacting || pendingChapters.length === 0
                }
                onClick={onAnalyze}
              >
                <BotIcon data-icon="inline-start" />
                AI 搜刮
              </Button>
            )}
            <Button
              variant="outline"
              disabled={
                isAnalyzing ||
                isWriting ||
                isCompacting ||
                isFormatting ||
                isLoadingFactsAnalysis ||
                !isMemoryEmpty(project.memory)
              }
              onClick={onAnalyzeFacts}
              title={
                isMemoryEmpty(project.memory)
                  ? "合并全部事实并重新生成记忆"
                  : "仅无记忆时可以使用事实分析"
              }
            >
              {isLoadingFactsAnalysis ? (
                <Loader2Icon data-icon="inline-start" />
              ) : (
                <FileTextIcon data-icon="inline-start" />
              )}
              事实分析
            </Button>
            <Button
              disabled={
                isAnalyzing || isWriting || isCompacting || !canContinue
              }
              onClick={onContinue}
            >
              {isWriting ? (
                <Loader2Icon data-icon="inline-start" />
              ) : (
                <SparklesIcon data-icon="inline-start" />
              )}
              续写 {effectiveContinueChapterCount} 章
            </Button>
            <Button
              variant="outline"
              disabled={
                isAnalyzing ||
                isWriting ||
                isCompacting ||
                project.memory.analyzedChapterIds.length === 0
              }
              onClick={onCompactMemory}
            >
              {isCompacting ? (
                <Loader2Icon data-icon="inline-start" />
              ) : (
                <SparklesIcon data-icon="inline-start" />
              )}
              梳理记忆
            </Button>
            <Button
              variant="outline"
              disabled={analyzeChapterDisabled}
              onClick={() =>
                onAnalyzeChapter(
                  manualAnalyzeChapters.map((chapter) => chapter.id)
                )
              }
            >
              <BotIcon data-icon="inline-start" />
              搜刮 {manualAnalyzeCount} 章
            </Button>
          </div>
        </div>
        {isAnalyzing ? (
          <Progress
            value={
              analysisProgress.total
                ? (analysisProgress.done / analysisProgress.total) * 100
                : 0
            }
          />
        ) : null}
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => toggleSettingsPanel("analyze")}
          >
            {openSettingsPanel === "analyze" ? (
              <ChevronDownIcon data-icon="inline-start" />
            ) : (
              <ChevronRightIcon data-icon="inline-start" />
            )}
            搜刮设置
          </Button>
          <Button
            variant="outline"
            onClick={() => toggleSettingsPanel("writing")}
          >
            {openSettingsPanel === "writing" ? (
              <ChevronDownIcon data-icon="inline-start" />
            ) : (
              <ChevronRightIcon data-icon="inline-start" />
            )}
            续写设置
          </Button>
          <Button
            variant="outline"
            onClick={() => toggleSettingsPanel("prompt")}
          >
            {openSettingsPanel === "prompt" ? (
              <ChevronDownIcon data-icon="inline-start" />
            ) : (
              <ChevronRightIcon data-icon="inline-start" />
            )}
            提示词设置
          </Button>
          <Button
            variant="outline"
            onClick={() => toggleSettingsPanel("upload")}
          >
            {openSettingsPanel === "upload" ? (
              <ChevronDownIcon data-icon="inline-start" />
            ) : (
              <ChevronRightIcon data-icon="inline-start" />
            )}
            上传设置
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 p-4">
        <ScrollArea className="h-full">
          <div className="flex flex-col gap-3">
            {openSettingsPanel === "analyze" ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">AI 搜刮设置</CardTitle>
                </CardHeader>
                <CardContent>
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="ai-project-analyze-count">
                        每次自动搜刮章节数
                      </FieldLabel>
                      <Input
                        id="ai-project-analyze-count"
                        type="number"
                        min={1}
                        value={settings.analyzeChapterBatchCount}
                        onChange={(event) =>
                          onSettingsChange({
                            ...settings,
                            analyzeChapterBatchCount:
                              Number(event.target.value) || 1,
                          })
                        }
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="ai-project-retry-delay">
                        自动重试倒计时
                      </FieldLabel>
                      <Input
                        id="ai-project-retry-delay"
                        type="number"
                        min={1}
                        value={settings.analyzeRetryDelaySeconds}
                        onChange={(event) =>
                          onSettingsChange({
                            ...settings,
                            analyzeRetryDelaySeconds:
                              Number(event.target.value) || 1,
                          })
                        }
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="ai-project-compact-interval">
                        自动梳理间隔
                      </FieldLabel>
                      <FieldDescription>
                        按成功搜刮批次数计算，不按章节数计算。
                      </FieldDescription>
                      <Input
                        id="ai-project-compact-interval"
                        type="number"
                        min={1}
                        value={settings.memoryCompactChapterInterval}
                        onChange={(event) =>
                          onSettingsChange({
                            ...settings,
                            memoryCompactChapterInterval:
                              Number(event.target.value) || 1,
                          })
                        }
                      />
                    </Field>
                  </FieldGroup>
                </CardContent>
              </Card>
            ) : null}
            {openSettingsPanel === "writing" ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">续写设置</CardTitle>
                </CardHeader>
                <CardContent>
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="ai-project-recent">
                        最近章节数
                      </FieldLabel>
                      <Input
                        id="ai-project-recent"
                        type="number"
                        min={1}
                        value={settings.recentChapterCount}
                        onChange={(event) =>
                          onSettingsChange({
                            ...settings,
                            recentChapterCount: Number(event.target.value) || 1,
                          })
                        }
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="ai-project-target">
                        目标字数
                      </FieldLabel>
                      <Input
                        id="ai-project-target"
                        type="number"
                        min={200}
                        value={settings.targetWords}
                        onChange={(event) =>
                          onSettingsChange({
                            ...settings,
                            targetWords: Number(event.target.value) || 200,
                          })
                        }
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="ai-project-count">
                        续写章数
                      </FieldLabel>
                      <Input
                        id="ai-project-count"
                        type="number"
                        min={1}
                        value={settings.continueChapterCount}
                        onChange={(event) =>
                          onSettingsChange({
                            ...settings,
                            continueChapterCount:
                              Number(event.target.value) || 1,
                          })
                        }
                      />
                    </Field>
                    <Field>
                      <FieldTitle>重点出场角色</FieldTitle>
                      <FocusCharacterSelect
                        characters={availableFocusCharacters}
                        selectedIds={focusCharacterIds}
                        open={showFocusCharacters}
                        onOpenChange={setShowFocusCharacters}
                        onChange={(nextIds) =>
                          onSettingsChange({
                            ...settings,
                            focusCharacterIds: nextIds,
                          })
                        }
                      />
                    </Field>
                  </FieldGroup>
                </CardContent>
              </Card>
            ) : null}
            {openSettingsPanel === "prompt" ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">提示词设置</CardTitle>
                </CardHeader>
                <CardContent>
                  <PromptFields
                    idPrefix="ai-project"
                    prompts={settings.prompts}
                    onChange={(prompts) =>
                      onSettingsChange({
                        ...settings,
                        prompts,
                      })
                    }
                  />
                </CardContent>
              </Card>
            ) : null}
            {openSettingsPanel === "upload" ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">上传设置</CardTitle>
                </CardHeader>
                <CardContent>
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="ai-upload-url">上传接口</FieldLabel>
                      <Input
                        id="ai-upload-url"
                        value={settings.upload.url}
                        placeholder="https://txt.handyplus.cn/api/book/.../chapters"
                        onChange={(event) =>
                          onSettingsChange({
                            ...settings,
                            upload: {
                              ...settings.upload,
                              url: event.target.value,
                            },
                          })
                        }
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="ai-upload-key">API Key</FieldLabel>
                      <div className="flex gap-2">
                        <Input
                          id="ai-upload-key"
                          type={showUploadKey ? "text" : "password"}
                          value={settings.upload.apiKey}
                          onChange={(event) =>
                            onSettingsChange({
                              ...settings,
                              upload: {
                                ...settings.upload,
                                apiKey: event.target.value,
                              },
                            })
                          }
                        />
                        <Button
                          variant="outline"
                          size="icon"
                          aria-label={
                            showUploadKey ? "隐藏 API Key" : "显示 API Key"
                          }
                          onClick={() =>
                            setShowUploadKey((current) => !current)
                          }
                        >
                          {showUploadKey ? (
                            <EyeOffIcon data-icon="inline-start" />
                          ) : (
                            <EyeIcon data-icon="inline-start" />
                          )}
                        </Button>
                      </div>
                    </Field>
                  </FieldGroup>
                </CardContent>
              </Card>
            ) : null}
            <AiRunPanel
              project={project}
              isAnalyzing={isAnalyzing}
              isAnalyzeStopping={isAnalyzeStopping}
              isCompacting={isCompacting}
              isWriting={isWriting}
              isFormatting={isFormatting}
              progress={analysisProgress}
              activity={analysisActivity}
              error={analysisError}
              modelStats={modelStats}
              pendingCount={pendingChapters.length}
              providers={providers}
              sceneProviderIds={sceneProviderIds}
              onRetryAgent={onRetryAgent}
              webDAVEnabled={webDAVEnabled}
              syncState={syncState}
              formatOriginalContents={formatOriginalContents}
              onRestoreFormat={onRestoreFormat}
              onShowDiff={onShowDiff}
            />
          </div>
        </ScrollArea>
      </div>
    </aside>
  )
}

function AiRunPanel({
  project,
  isAnalyzing,
  isAnalyzeStopping,
  isCompacting,
  isWriting,
  isFormatting,
  progress,
  activity,
  error,
  modelStats,
  pendingCount,
  providers,
  sceneProviderIds,
  onRetryAgent,
  webDAVEnabled,
  syncState,
  formatOriginalContents,
  onRestoreFormat,
  onShowDiff,
}: {
  project: NovelProject
  isAnalyzing: boolean
  isAnalyzeStopping: boolean
  isCompacting: boolean
  isWriting: boolean
  isFormatting: boolean
  progress: { done: number; total: number }
  activity: AnalysisActivity
  error: AnalysisError | null
  modelStats: Record<string, ModelAnalysisStat>
  pendingCount: number
  providers: AiProvider[]
  sceneProviderIds: Record<SceneKey, string>
  onRetryAgent: (agentId: string, providerId?: string) => void
  webDAVEnabled: boolean
  syncState?: WebDAVSyncState
  formatOriginalContents?: Record<string, string>
  onRestoreFormat?: (chapterId: string) => void
  onShowDiff?: (chapterId: string) => void
}) {
  const [now, setNow] = useState(Date.now())
  const active =
    isAnalyzing ||
    isCompacting ||
    isWriting ||
    isFormatting ||
    activity.status === "stopping" ||
    Boolean(error?.nextRetryAt)
  const percent = progress.total
    ? Math.round((progress.done / progress.total) * 100)
    : 0
  const statusLabel = isFormatting
    ? "整理中"
    : isWriting
      ? "续写中"
      : isCompacting
        ? "梳理中"
        : isAnalyzeStopping || activity.status === "stopping"
          ? "暂停中"
          : isAnalyzing
            ? "搜刮中"
            : activity.status === "done"
              ? "已完成"
              : "待命"
  const currentChapterLabel = activity.currentChapterIndex
    ? `第 ${activity.currentChapterIndex} 章`
    : `已分析 ${project.memory.analyzedChapterIds.length} 章`
  const averageTokens = activity.runStats.count
    ? Math.round(activity.runStats.totalTokens / activity.runStats.count)
    : 0
  const averageMs = activity.runStats.count
    ? Math.round(activity.runStats.totalMs / activity.runStats.count)
    : 0
  useEffect(() => {
    if (!active) {
      return
    }

    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [active])

  return (
    <Card className="min-h-72 overflow-visible">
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
                <BotIcon data-icon="inline-start" />
              )}
              AI 运行面板
            </CardTitle>
            <CardDescription className="truncate">
              {currentChapterLabel}
            </CardDescription>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <ChapterRunSummary
              chapters={activity.chapters}
              compactions={activity.compactions}
            />
            <Badge variant={active ? "default" : "secondary"}>
              {statusLabel}
            </Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>
                {progress.total
                  ? `${progress.done} / ${progress.total} 章`
                  : `已分析 ${project.memory.analyzedChapterIds.length} 章`}
              </span>
              <span>
                {progress.total ? `${percent}%` : `待搜刮 ${pendingCount} 章`}
              </span>
            </div>
            <Progress value={percent} />
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            <MetricItem
              label="输入 token"
              value={activity.inputTokens.toLocaleString()}
            />
            <MetricItem
              label="输出 token"
              value={activity.outputTokens.toLocaleString()}
            />
            <MetricItem
              label="本章耗时"
              value={formatElapsed(activity.chapterStartedAt, now)}
            />
            <MetricItem
              label="累计耗时"
              value={formatElapsed(activity.startedAt, now)}
            />
            <MetricItem
              label="平均 token"
              value={averageTokens ? averageTokens.toLocaleString() : "--"}
            />
            <MetricItem
              label="平均耗时"
              value={averageMs ? formatDuration(averageMs) : "--"}
            />
            <MetricItem
              label="最高 token"
              value={
                activity.runStats.maxTokens
                  ? activity.runStats.maxTokens.toLocaleString()
                  : "--"
              }
            />
            <MetricItem
              label="最高耗时"
              value={
                activity.runStats.maxMs
                  ? formatDuration(activity.runStats.maxMs)
                  : "--"
              }
            />
          </div>

          <AgentProgressList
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
        </div>
      </CardContent>
    </Card>
  )
}

function useCloseOnOutsideClick(
  open: boolean,
  rootRef: { current: HTMLElement | null },
  onClose: () => void
) {
  useEffect(() => {
    if (!open) {
      return
    }

    function handlePointerDown(event: PointerEvent) {
      const target = event.target
      if (target instanceof Node && rootRef.current?.contains(target)) {
        return
      }

      onClose()
    }

    document.addEventListener("pointerdown", handlePointerDown)
    return () => document.removeEventListener("pointerdown", handlePointerDown)
  }, [onClose, open, rootRef])
}

function formatChapterPreview(chapters: NovelProject["chapters"]) {
  const preview = chapters
    .slice(0, 3)
    .map((chapter) => `第 ${chapter.index} 章`)
    .join("、")

  return chapters.length > 3 ? `${preview} ...` : preview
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
          : `搜刮失败 ${error.retryCount}/${error.maxRetries}`}
      </AlertTitle>
      <AlertDescription className="flex flex-col gap-3">
        <span>
          {error.chapterLabel}：{error.message}
        </span>
      </AlertDescription>
    </Alert>
  )
}

function ChapterRunSummary({
  chapters,
  compactions,
}: {
  chapters: AnalysisChapterRun[]
  compactions: AnalysisCompactRun[]
}) {
  const [open, setOpen] = useState(false)
  const [side, setSide] = useState<"top" | "bottom">("bottom")
  const [openChapterId, setOpenChapterId] = useState("")
  const [filter, setFilter] = useState<
    "all" | "done" | "failed" | "running" | "compact"
  >("all")
  const rootRef = useRef<HTMLDivElement | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const stats = getChapterRunStats(chapters)
  const visibleChapters = chapters.filter(
    (chapter) => chapter.status !== "pending"
  )
  const visibleStats = getChapterRunStats(visibleChapters)
  const filteredChapters = [...visibleChapters].reverse().filter((chapter) => {
    if (filter === "all") {
      return true
    }
    if (filter === "done") {
      return chapter.status === "done"
    }
    if (filter === "failed") {
      return chapter.status === "error" || chapter.status === "skipped"
    }
    if (filter === "running") {
      return chapter.status === "running"
    }

    return false
  })
  const filteredCompactions =
    filter === "all" || filter === "compact" ? [...compactions].reverse() : []
  const activityKey = [
    chapters
      .map((chapter) =>
        [
          chapter.id,
          chapter.status,
          chapter.attempts.length,
          chapter.attempts.at(-1)?.status ?? "",
        ].join(":")
      )
      .join("|"),
    compactions
      .map((compact) => [compact.id, compact.status].join(":"))
      .join("|"),
  ].join("||")

  useCloseOnOutsideClick(open, rootRef, () => setOpen(false))

  useEffect(() => {
    setOpen(false)
    setOpenChapterId("")
    setFilter("all")
  }, [activityKey])

  if (chapters.length === 0 && compactions.length === 0) {
    return null
  }

  function toggleOpen() {
    const rect = buttonRef.current?.getBoundingClientRect()
    if (rect) {
      const spaceBelow = window.innerHeight - rect.bottom
      setSide(spaceBelow < 360 && rect.top > spaceBelow ? "top" : "bottom")
    }
    setOpen((current) => !current)
  }

  return (
    <div ref={rootRef} className="relative">
      <Button ref={buttonRef} variant="outline" size="sm" onClick={toggleOpen}>
        <CheckCircle2Icon data-icon="inline-start" />
        成功 {stats.done}/{stats.total}
        {compactions.length > 0 ? ` · 梳理 ${compactions.length}` : ""}
      </Button>
      {open ? (
        <div
          className={cn(
            "absolute right-0 z-50 w-96 max-w-[calc(100vw-2rem)] rounded-md border bg-popover p-3 text-popover-foreground shadow-lg",
            side === "top" ? "bottom-full mb-2" : "top-full mt-2"
          )}
        >
          <div className="mb-3 grid grid-cols-5 gap-1.5">
            <RunFilterButton
              label="成功"
              value={String(visibleStats.done)}
              active={filter === "done"}
              onClick={() => setFilter("done")}
            />
            <RunFilterButton
              label="失败"
              value={String(visibleStats.failed)}
              active={filter === "failed"}
              onClick={() => setFilter("failed")}
            />
            <RunFilterButton
              label="运行"
              value={String(visibleStats.running)}
              active={filter === "running"}
              onClick={() => setFilter("running")}
            />
            <RunFilterButton
              label="梳理"
              value={String(compactions.length)}
              active={filter === "compact"}
              onClick={() => setFilter("compact")}
            />
            <RunFilterButton
              label="总数"
              value={String(visibleStats.total)}
              active={filter === "all"}
              onClick={() => setFilter("all")}
            />
          </div>
          <ScrollArea className="h-[min(24rem,calc(100vh-12rem))]">
            <div className="flex flex-col gap-2 pr-2">
              {filteredCompactions.length > 0 ? (
                <div className="rounded-md border bg-background">
                  <div className="border-b px-2 py-1.5 text-xs font-medium">
                    记忆梳理
                  </div>
                  <div className="flex flex-col gap-1 px-2 py-2">
                    {filteredCompactions.map((compact, index) => (
                      <div
                        key={compact.id}
                        className="rounded-md bg-muted/50 p-2 text-xs leading-5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">
                            第 {filteredCompactions.length - index} 次 ·{" "}
                            {compact.source === "auto" ? "自动" : "手动"}
                          </span>
                          <Badge
                            variant={
                              compact.status === "error"
                                ? "destructive"
                                : "secondary"
                            }
                          >
                            {getCompactStatusLabel(compact.status)}
                          </Badge>
                        </div>
                        <div className="mt-1 text-muted-foreground">
                          {formatCompactAfterChapter(compact)}
                        </div>
                        <div className="text-muted-foreground">
                          {compact.elapsedMs
                            ? formatDuration(compact.elapsedMs)
                            : "运行中"}{" "}
                          · {compact.message}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
              {filteredCompactions.length === 0 &&
              filteredChapters.length === 0 ? (
                <div className="rounded-md border bg-background p-3 text-xs text-muted-foreground">
                  暂无对应记录
                </div>
              ) : null}
              {filteredChapters.map((chapter) => {
                const expandable =
                  chapter.status === "error" ||
                  chapter.status === "skipped" ||
                  chapter.attempts.length > 1
                const expanded = openChapterId === chapter.id
                const latestAttempt = chapter.attempts.at(-1)

                return (
                  <div
                    key={chapter.id}
                    className="rounded-md border bg-background"
                  >
                    <button
                      type="button"
                      disabled={!expandable}
                      className="flex w-full items-center gap-2 px-2 py-2 text-left text-xs disabled:cursor-default"
                      onClick={() =>
                        expandable &&
                        setOpenChapterId((current) =>
                          current === chapter.id ? "" : chapter.id
                        )
                      }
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
                          chapter.status === "error" ||
                          chapter.status === "skipped"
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
                                  attempt.status === "error"
                                    ? "destructive"
                                    : "secondary"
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
              })}
            </div>
          </ScrollArea>
        </div>
      ) : null}
    </div>
  )
}

function AgentProgressList({
  agents,
  modelStats,
  now,
  providers,
  sceneProviderIds,
  onRetryAgent,
  syncEnabled,
  syncWaiting,
  syncState,
  formatOriginalContents,
  onRestoreFormat,
  onShowDiff,
}: {
  agents: AnalysisAgentStatus[]
  modelStats: Record<string, ModelAnalysisStat>
  now: number
  providers: AiProvider[]
  sceneProviderIds: Record<SceneKey, string>
  onRetryAgent: (agentId: string, providerId?: string) => void
  syncEnabled: boolean
  syncWaiting: boolean
  syncState?: WebDAVSyncState
  formatOriginalContents?: Record<string, string>
  onRestoreFormat?: (chapterId: string) => void
  onShowDiff?: (chapterId: string) => void
}) {
  const [openResultAgentId, setOpenResultAgentId] = useState("")
  const rootRef = useRef<HTMLDivElement | null>(null)
  const activityKey = agents
    .map((agent) =>
      [
        agent.id,
        agent.status,
        agent.startedAt,
        agent.finishedAt,
        agent.elapsedMs,
      ].join(":")
    )
    .join("|")

  useCloseOnOutsideClick(Boolean(openResultAgentId), rootRef, () =>
    setOpenResultAgentId("")
  )

  useEffect(() => {
    setOpenResultAgentId("")
  }, [activityKey])

  if (agents.length === 0) {
    return null
  }

  return (
    <div ref={rootRef} className="flex flex-col gap-2">
      {agents.map((agent) => {
        const running = agent.status === "running"
        const elapsed = running
          ? formatElapsed(agent.startedAt, now)
          : agent.elapsedMs
            ? formatDuration(agent.elapsedMs)
            : "--"
        const chapterAgentId = isChapterAgentKey(agent.id)
          ? agent.id
          : undefined
        const factExtractProviderText =
          agent.id === "factExtract"
            ? getProviderText(
                sceneProviderIds.factExtract || providers[0]?.id || "",
                providers
              )
            : ""
        const formatCleanupProviderText =
          agent.id === "formatCleanup"
            ? getProviderText(
                sceneProviderIds.formatCleanup || providers[0]?.id || "",
                providers
              )
            : ""
        const providerText =
          agent.providerText ||
          (chapterAgentId
            ? getAgentProviderText(chapterAgentId, sceneProviderIds, providers)
            : factExtractProviderText || formatCleanupProviderText)
        const providerStatusText = providerText
          ? `${providerText} 模型${
              running
                ? "工作中..."
                : agent.status === "error"
                  ? "处理失败"
                  : "已完成"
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

        return (
          <div
            key={agent.id}
            className={cn(
              "overflow-visible rounded-md border bg-background",
              running ? "border-primary/40" : ""
            )}
          >
            <div className="relative flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium">
                  {agent.label}
                </div>
                <div
                  className={cn(
                    "truncate text-xs text-muted-foreground",
                    running && providerStatusText ? "sm:hidden" : ""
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
                    disabled={agent.status === "running"}
                    className="disabled:cursor-default"
                    aria-expanded={openResultAgentId === agent.id}
                    onClick={() =>
                      setOpenResultAgentId((current) =>
                        current === agent.id ? "" : agent.id
                      )
                    }
                  >
                    <Badge
                      variant={
                        agent.status === "error" ? "destructive" : "secondary"
                      }
                      className={
                        agent.status === "done"
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                          : ""
                      }
                    >
                      {getAgentStatusLabel(agent.status)} · {elapsed}
                    </Badge>
                  </button>
                  {agent.status !== "running" &&
                  openResultAgentId === agent.id ? (
                    <span className="absolute right-0 bottom-full z-50 mb-2 w-80 max-w-[calc(100vw-2rem)] max-h-[min(24rem,calc(100vh-10rem))] overflow-auto rounded-md border bg-popover p-3 text-left text-popover-foreground shadow-lg">
                      <AgentResultCard
                        agent={agent}
                        onRestore={onRestoreFormat}
                        onShowDiff={onShowDiff}
                        hasOriginalContent={formatOriginalContents ? agent.id === "formatCleanup" && agent.status === "done" && ((agent.result as { chapterId?: string })?.chapterId ?? "") in formatOriginalContents : false}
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
            <div
              className="h-1 overflow-hidden bg-muted/70"
              title={progressTitle}
            >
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
      })}
      {syncEnabled &&
      (syncWaiting || (syncState && syncState.lastSyncStatus !== "idle")) ? (
        <div
          className={cn(
            "overflow-visible rounded-md border bg-background",
            syncState?.lastSyncStatus === "syncing" ? "border-primary/40" : ""
          )}
        >
          <div className="flex items-center justify-between gap-3 px-3 py-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-medium">WebDAV 同步</div>
              <div className="truncate text-xs text-muted-foreground">
                {syncWaiting
                  ? "等待 Agent 任务完成后同步"
                  : syncState?.lastSyncMessage || "正在同步..."}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Badge
                variant={
                  syncState?.lastSyncStatus === "error" && !syncWaiting
                    ? "destructive"
                    : "secondary"
                }
              >
                {syncWaiting
                  ? "等待中"
                  : syncState?.lastSyncStatus === "syncing"
                    ? "同步中"
                    : syncState?.lastSyncStatus === "success"
                      ? "已同步"
                      : "失败"}
              </Badge>
            </div>
          </div>
          {syncState?.lastSyncStatus === "syncing" && !syncWaiting ? (
            <div className="h-1 overflow-hidden bg-muted">
              <div className="h-full w-1/2 bg-primary motion-safe:animate-pulse" />
            </div>
          ) : null}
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
  const retryProviderId = agent.retryProviderId || undefined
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
          onClick={() => onRetryAgent(agentId, retryProviderId)}
        >
          <BotIcon data-icon="inline-start" />
          立即重试
        </Button>
      ) : null}
    </span>
  )
}

function FocusCharacterSelect({
  characters,
  selectedIds,
  open,
  onOpenChange,
  onChange,
}: {
  characters: CharacterProfile[]
  selectedIds: string[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onChange: (ids: string[]) => void
}) {
  const characterMap = useMemo(
    () => new Map(characters.map((character) => [character.id, character])),
    [characters]
  )
  const normalizedIds = useMemo(
    () => selectedIds.filter((id) => characterMap.has(id)),
    [characterMap, selectedIds]
  )
  const selectedCharacters = useMemo(
    () =>
      normalizedIds
        .map((id) => characterMap.get(id))
        .filter(Boolean) as CharacterProfile[],
    [characterMap, normalizedIds]
  )

  function toggleCharacter(characterId: string) {
    const nextIds = normalizedIds.includes(characterId)
      ? normalizedIds.filter((id) => id !== characterId)
      : [...normalizedIds, characterId]
    onChange(nextIds)
  }

  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="outline"
        className="w-full justify-between"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
      >
        <span className="truncate">
          {selectedCharacters.length > 0
            ? selectedCharacters.map((character) => character.name).join("、")
            : "选择角色"}
        </span>
        {open ? (
          <ChevronDownIcon data-icon="inline-end" />
        ) : (
          <ChevronRightIcon data-icon="inline-end" />
        )}
      </Button>
      {selectedCharacters.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {selectedCharacters.map((character, index) => (
            <Badge
              key={character.id}
              variant="secondary"
              className="h-auto max-w-full py-1"
            >
              {index + 1}. {character.name}
              <button
                type="button"
                aria-label={`移除 ${character.name}`}
                className="ml-1 inline-flex size-4 items-center justify-center rounded-full hover:bg-background/80"
                onClick={() => toggleCharacter(character.id)}
              >
                <XIcon className="size-3" />
              </button>
            </Badge>
          ))}
        </div>
      ) : null}
      {open ? (
        <div className="rounded-lg border bg-background">
          {characters.length === 0 ? (
            <div className="p-3 text-xs text-muted-foreground">
              暂无可选角色
            </div>
          ) : (
            <ScrollArea className="h-52">
              <div className="flex flex-col gap-1 p-1">
                {characters.map((character) => {
                  const order = normalizedIds.indexOf(character.id)
                  const selected = order >= 0

                  return (
                    <button
                      key={character.id}
                      type="button"
                      className={cn(
                        "flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
                        selected ? "bg-muted" : ""
                      )}
                      onClick={() => toggleCharacter(character.id)}
                    >
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full border text-xs">
                        {selected ? order + 1 : ""}
                      </span>
                      <span className="min-w-0 flex-1 truncate">
                        {character.name}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {character.role || "角色"}
                      </span>
                    </button>
                  )
                })}
              </div>
            </ScrollArea>
          )}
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
        failures: [...(stat?.failures ?? [])].sort((a, b) => b.count - a.count),
      }
    })
    .filter((stat) => stat.total > 0)
    .sort(
      (a, b) =>
        b.successRate - a.successRate ||
        b.success - a.success ||
        b.total - a.total ||
        a.averageMs - b.averageMs
    )
}

function getFailureStats(modelStats: ModelStat[]) {
  const map = new Map<
    string,
    { reason: string; count: number; models: Set<string> }
  >()

  for (const model of modelStats) {
    for (const failure of model.failures) {
      const item = map.get(failure.reason) ?? {
        reason: failure.reason,
        count: 0,
        models: new Set<string>(),
      }
      item.count += failure.count
      item.models.add(model.name)
      map.set(failure.reason, item)
    }
  }

  return Array.from(map.values())
    .map((item) => ({
      reason: item.reason,
      count: item.count,
      models: Array.from(item.models),
    }))
    .sort((a, b) => b.count - a.count)
}

const defaultAgentEstimatedMs = 45_000

function getAgentEstimatedMs(
  agent: AnalysisAgentStatus,
  modelStats: Record<string, ModelAnalysisStat>
) {
  const stat = agent.providerId ? modelStats[agent.providerId] : undefined

  if (stat?.total && stat.totalMs > 0) {
    return Math.max(2000, Math.round((stat.totalMs / stat.total) * 2))
  }

  return defaultAgentEstimatedMs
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
  const estimatedMs = getAgentEstimatedMs(agent, modelStats)

  return Math.min(99, Math.max(2, Math.round((elapsedMs / estimatedMs) * 100)))
}

function formatPercent(value: number) {
  return `${Math.max(0, Math.min(100, Math.round(value)))}%`
}

function getChapterRunStatusLabel(status: AnalysisChapterRun["status"]) {
  if (status === "pending") {
    return "待处理"
  }
  if (status === "running") {
    return "运行中"
  }
  if (status === "done") {
    return "成功"
  }
  if (status === "skipped") {
    return "已跳过"
  }

  return "失败"
}

function getAttemptStatusLabel(status: AnalysisChapterAttempt["status"]) {
  if (status === "running") {
    return "运行中"
  }
  if (status === "done") {
    return "成功"
  }

  return "失败"
}

function getCompactStatusLabel(status: AnalysisCompactRun["status"]) {
  if (status === "running") {
    return "运行中"
  }
  if (status === "done") {
    return "成功"
  }

  return "失败"
}

function formatCompactAfterChapter(compact: AnalysisCompactRun) {
  if (compact.afterChapterIndex > 0) {
    return `第 ${compact.afterChapterIndex} 章后梳理`
  }

  return `已分析 ${compact.analyzedCount} 章后梳理`
}

function MetricItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-md border p-2">
      <div className="truncate text-[11px] text-muted-foreground">{label}</div>
      <div className="mt-1 truncate text-xs font-medium">{value}</div>
    </div>
  )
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
      <span className="block truncate text-[11px] text-muted-foreground">
        {label}
      </span>
      <span className="mt-1 block truncate text-xs font-medium">{value}</span>
    </button>
  )
}

function AnalysisPanel({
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
  const bestModel = stats[0]
  const total = stats.reduce((sum, item) => sum + item.total, 0)
  const success = stats.reduce((sum, item) => sum + item.success, 0)
  const failed = stats.reduce((sum, item) => sum + item.failed, 0)
  const totalInputTokens = stats.reduce(
    (sum, item) => sum + item.inputTokens,
    0
  )
  const totalOutputTokens = stats.reduce(
    (sum, item) => sum + item.outputTokens,
    0
  )
  const averageMs = total
    ? Math.round(stats.reduce((sum, item) => sum + item.totalMs, 0) / total)
    : 0

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-medium">模型分析</h2>
          <p className="truncate text-xs text-muted-foreground">
            全局累计的模型成功率、耗时和失败原因。
          </p>
        </div>
        <Badge variant={bestModel ? "default" : "secondary"}>
          {bestModel ? `最佳：${bestModel.name}` : "暂无数据"}
        </Badge>
      </div>

      <div className="grid gap-2 md:grid-cols-6">
        <MetricItem label="总调用" value={String(total)} />
        <MetricItem label="成功" value={String(success)} />
        <MetricItem label="失败" value={String(failed)} />
        <MetricItem
          label="总输入 token"
          value={totalInputTokens.toLocaleString()}
        />
        <MetricItem
          label="总输出 token"
          value={totalOutputTokens.toLocaleString()}
        />
        <MetricItem
          label="平均耗时"
          value={averageMs ? formatDuration(averageMs) : "--"}
        />
      </div>

      <Tabs value={tab} onValueChange={setTab} className="min-h-0">
        <TabsList>
          <TabsTrigger value="models">模型表现</TabsTrigger>
          <TabsTrigger value="failures">失败原因</TabsTrigger>
          <TabsTrigger value="attempts">调用明细</TabsTrigger>
        </TabsList>

        <TabsContent value="models" className="mt-4">
          {stats.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>暂无模型数据</EmptyTitle>
                <EmptyDescription>
                  运行 AI 搜刮、重试或梳理后，这里会显示长期模型表现。
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_22rem]">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">成功率排行</CardTitle>
                  <CardDescription>
                    优先看成功率，其次看调用次数和平均耗时。
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  {stats.map((model) => (
                    <ModelStatRow key={model.providerId} model={model} />
                  ))}
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">模型池</CardTitle>
                  <CardDescription>当前已配置模型</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  {providers.map((provider) => {
                    const stat = stats.find(
                      (item) => item.providerId === provider.id
                    )

                    return (
                      <div
                        key={provider.id}
                        className="rounded-md border p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="min-w-0 truncate font-medium">
                            {getProviderName(provider)}
                          </span>
                          <Badge
                            variant={provider.enabled ? "secondary" : "outline"}
                          >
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
            </div>
          )}
        </TabsContent>

        <TabsContent value="failures" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">失败原因</CardTitle>
              <CardDescription>
                按错误信息聚合，方便判断模型是否稳定。
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              {failureStats.length === 0 ? (
                <div className="rounded-md border p-4 text-sm text-muted-foreground">
                  暂无失败记录
                </div>
              ) : (
                failureStats.map((failure) => (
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
        </TabsContent>

        <TabsContent value="attempts" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">调用明细</CardTitle>
              <CardDescription>按章节尝试记录展示。</CardDescription>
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
                          <div className="truncate">
                            {attempt.providerLabel}
                          </div>
                          <div className="mt-1 truncate text-muted-foreground">
                            {attempt.message}
                          </div>
                        </div>
                        <Badge
                          variant={
                            attempt.status === "error"
                              ? "destructive"
                              : "secondary"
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
                  {activity.chapters.every(
                    (chapter) => chapter.attempts.length === 0
                  ) ? (
                    <div className="rounded-md border p-4 text-sm text-muted-foreground">
                      暂无调用明细
                    </div>
                  ) : null}
                </div>
              </ScrollArea>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </section>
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

function MemorySectionPanel({
  title,
  description,
  items,
  onRemove,
  onChange,
  onPatch,
}: {
  title: string
  description: string
  items: MemoryItem[]
  onRemove: (index: number) => void
  onChange: (index: number, value: string) => void
  onPatch: (index: number, patch: Partial<MemoryItem>) => void
}) {
  const [statusFilter, setStatusFilter] = useState<MemoryItemStatus | "all">("all")

  const statusCounts = {
    all: items.length,
    "进行中": items.filter((item) => (item.status ?? "进行中") === "进行中").length,
    "已解决": items.filter((item) => item.status === "已解决").length,
    "已废弃": items.filter((item) => item.status === "已废弃").length,
  }

  const filteredItems = statusFilter === "all"
      ? items
      : items.filter((item) => (item.status ?? "进行中") === statusFilter)

  return (
    <aside className="grid h-full grid-rows-[auto_minmax(0,1fr)]">
      <div className="flex items-center justify-between border-b p-4">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-medium">{title}</h2>
          <p className="truncate text-xs text-muted-foreground">{description}</p>
        </div>
        <div className="flex shrink-0 gap-1">
          <Badge
            variant={statusFilter === "all" ? "default" : "outline"}
            className="cursor-pointer"
            onClick={() => setStatusFilter("all")}
          >
            全部 {statusCounts.all}
          </Badge>
          <Badge
            variant={statusFilter === "进行中" ? "default" : "outline"}
            className="cursor-pointer"
            onClick={() => setStatusFilter("进行中")}
          >
            进行中 {statusCounts["进行中"]}
          </Badge>
          <Badge
            variant={statusFilter === "已解决" ? "default" : "outline"}
            className="cursor-pointer"
            onClick={() => setStatusFilter("已解决")}
          >
            已解决 {statusCounts["已解决"]}
          </Badge>
          <Badge
            variant={statusFilter === "已废弃" ? "default" : "outline"}
            className="cursor-pointer"
            onClick={() => setStatusFilter("已废弃")}
          >
            已废弃 {statusCounts["已废弃"]}
          </Badge>
        </div>
      </div>
      <div className="min-h-0 p-4">
        <MemoryList
          items={filteredItems}
          onRemove={onRemove}
          onChange={onChange}
          onPatch={onPatch}
        />
      </div>
    </aside>
  )
}

function MemoryList({
  items,
  onRemove,
  onChange,
  onPatch,
}: {
  items: MemoryItem[]
  onRemove: (index: number) => void
  onChange: (index: number, value: string) => void
  onPatch: (index: number, patch: Partial<MemoryItem>) => void
}) {
  const [selectedIndex, setSelectedIndex] = useState(0)
  const selectedItem = items[selectedIndex] ?? items[0]

  if (items.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileTextIcon />
          </EmptyMedia>
          <EmptyTitle>暂无内容</EmptyTitle>
          <EmptyDescription>运行 AI 搜刮后会自动沉淀到这里。</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  return (
    <div className="grid h-full min-h-0 grid-cols-[1fr_4fr] overflow-hidden rounded-lg border">
      <ScrollArea className="min-h-0 border-r">
        <div className="flex flex-col gap-1 p-2">
          {items.map((item, index) => (
            <button
              key={`${item.id}-${index}`}
              type="button"
              className={cn(
                "rounded-md px-2 py-2 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
                selectedIndex === index ? "bg-muted" : ""
              )}
              onClick={() => setSelectedIndex(index)}
            >
              <span className="line-clamp-2 text-xs leading-5">
                {item.text}
              </span>
              <span className="mt-1 flex items-center gap-2 text-[0.68rem] text-muted-foreground">
                <span>{getMemoryStatusLabel(item.status)}</span>
                <span>重要度 {item.importance ?? 3}</span>
              </span>
            </button>
          ))}
        </div>
      </ScrollArea>
      <div className="min-h-0 overflow-y-auto p-3">
        <MemoryItemDetail
          item={selectedItem}
          onChange={(patch) => onPatch(selectedIndex, patch)}
          onTextChange={(value) => onChange(selectedIndex, value)}
          onRemove={() => {
            onRemove(selectedIndex)
            setSelectedIndex((current) =>
              Math.max(0, Math.min(current, items.length - 2))
            )
          }}
        />
      </div>
    </div>
  )
}

function MemoryItemDetail({
  item,
  onChange,
  onTextChange,
  onRemove,
}: {
  item: MemoryItem
  onChange: (patch: Partial<MemoryItem>) => void
  onTextChange: (value: string) => void
  onRemove: () => void
}) {
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <Field>
        <FieldLabel>内容</FieldLabel>
        <Textarea
          className="min-h-32"
          value={item.text}
          onChange={(event) => onTextChange(event.target.value)}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel>首次出现</FieldLabel>
          <Input
            value={item.firstSeen}
            onChange={(event) => onChange({ firstSeen: event.target.value })}
          />
        </Field>
        <Field>
          <FieldLabel>最近确认</FieldLabel>
          <Input
            value={item.lastSeen}
            onChange={(event) => onChange({ lastSeen: event.target.value })}
          />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel>状态</FieldLabel>
          <Select
            value={item.status ?? "进行中"}
            onValueChange={(value) =>
              onChange({ status: value as MemoryItem["status"] })
            }
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="进行中">进行中</SelectItem>
              <SelectItem value="已解决">已解决</SelectItem>
              <SelectItem value="已废弃">已废弃</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel>重要度</FieldLabel>
          <Input
            type="number"
            min={1}
            max={5}
            value={item.importance ?? 3}
            onChange={(event) =>
              onChange({
                importance: Math.max(
                  1,
                  Math.min(5, Number(event.target.value) || 3)
                ),
              })
            }
          />
        </Field>
      </div>
      <div className="mt-auto flex justify-end">
        <Button variant="outline" onClick={onRemove}>
          <Trash2Icon data-icon="inline-start" />
          删除
        </Button>
      </div>
    </div>
  )
}

function CharacterPanel({
  characters,
  selectedCharacter,
  onSelect,
  onChange,
}: {
  characters: CharacterProfile[]
  selectedCharacter?: CharacterProfile
  onSelect: (id: string) => void
  onChange: (id: string, patch: Partial<CharacterProfile>) => void
}) {
  return (
    <aside className="grid h-full grid-rows-[auto_minmax(0,1fr)]">
      <div className="border-b p-4">
        <h2 className="truncate text-sm font-medium">角色库</h2>
        <p className="truncate text-xs text-muted-foreground">
          人物设定、关系、能力与当前状态
        </p>
      </div>
      {characters.length === 0 ? (
        <Empty className="m-4 border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <UserIcon />
            </EmptyMedia>
            <EmptyTitle>暂无角色</EmptyTitle>
            <EmptyDescription>运行 AI 搜刮后会生成角色卡片。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="grid min-h-0 grid-cols-[1fr_4fr]">
          <ScrollArea className="min-h-0 border-r">
            <div className="flex flex-col gap-2 p-3">
              {characters.map((character) => (
                <button
                  key={character.id}
                  className="rounded-lg text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                  onClick={() => onSelect(character.id)}
                >
                  <Card
                    className={
                      selectedCharacter?.id === character.id
                        ? "bg-muted"
                        : character.disabled
                          ? "opacity-60"
                          : ""
                    }
                  >
                    <CardHeader className="flex-row items-center gap-3">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-medium text-primary-foreground">
                        {character.name.slice(0, 1) || "人"}
                      </div>
                      <div className="min-w-0 flex-1">
                        <CardTitle className="truncate text-sm">
                          {character.name}
                        </CardTitle>
                      </div>
                      {character.role ? (
                        <Badge variant="secondary" className="shrink-0">
                          {character.role}
                        </Badge>
                      ) : null}
                      {character.disabled ? (
                        <Badge variant="outline" className="shrink-0">
                          已禁用
                        </Badge>
                      ) : null}
                    </CardHeader>
                  </Card>
                </button>
              ))}
            </div>
          </ScrollArea>
          <CharacterDetail character={selectedCharacter} onChange={onChange} />
        </div>
      )}
    </aside>
  )
}

function CharacterDetail({
  character,
  onChange,
}: {
  character?: CharacterProfile
  onChange: (id: string, patch: Partial<CharacterProfile>) => void
}) {
  if (!character) {
    return null
  }

  const updateText = (key: CharacterTextKey, value: string) => {
    const patch: Partial<CharacterProfile> = { [key]: value }
    onChange(character.id, patch)
  }
  const updateList = (key: CharacterListKey, value: string[]) => {
    const patch: Partial<CharacterProfile> = { [key]: value }
    onChange(character.id, patch)
  }

  return (
    <ScrollArea className="min-h-0">
      <div className="flex flex-col gap-3 p-4">
        <Card>
          <CardHeader>
            <div className="flex items-start gap-3">
              <div className="flex size-12 items-center justify-center rounded-full bg-primary text-base font-medium text-primary-foreground">
                {character.name.slice(0, 1) || "人"}
              </div>
              <div className="min-w-0">
                <EditableTitle
                  value={character.name}
                  onSave={(value) => updateText("name", value)}
                />
                <Select
                  value={character.role || ""}
                  onValueChange={(value) =>
                    value &&
                    onChange(character.id, {
                      role: value as CharacterProfile["role"],
                    })
                  }
                >
                  <SelectTrigger className="mt-1 h-7 w-28 border-none text-xs text-muted-foreground shadow-none">
                    <SelectValue placeholder="设置身份" />
                  </SelectTrigger>
                  <SelectContent>
                    {characterRoleOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Toggle
                pressed={character.disabled ?? false}
                variant="outline"
                size="sm"
                className="ml-auto"
                aria-label={character.disabled ? "启用角色" : "禁用角色"}
                onPressedChange={(pressed) =>
                  onChange(character.id, { disabled: pressed })
                }
              >
                <BanIcon data-icon="inline-start" />
                {character.disabled ? "已禁用" : "禁用"}
              </Toggle>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <DetailItem
              title="人物设定"
              value={character.summary}
              onChange={(value) => updateText("summary", value)}
            />
            <DetailItem
              title="外貌"
              value={character.appearance}
              onChange={(value) => updateText("appearance", value)}
            />
            <DetailItem
              title="性格"
              value={character.personality}
              onChange={(value) => updateText("personality", value)}
            />
            <DetailItem
              title="动机"
              value={character.motivation}
              onChange={(value) => updateText("motivation", value)}
            />
            <DetailItem
              title="当前状态"
              value={character.status}
              onChange={(value) => updateText("status", value)}
            />
            <DetailList
              title="别名"
              items={character.aliases}
              onChange={(value) => updateList("aliases", value)}
            />
            <DetailList
              title="关系"
              items={character.relationships}
              onChange={(value) => updateList("relationships", value)}
            />
            <DetailList
              title="能力/资源"
              items={character.abilities}
              onChange={(value) => updateList("abilities", value)}
            />
            <DetailList
              title="备注"
              items={character.notes}
              onChange={(value) => updateList("notes", value)}
            />
            <div className="flex flex-wrap gap-2">
              <Badge variant="secondary">
                出场 {character.appearanceCount ?? 1} 次
              </Badge>
              <EditableBadge
                label="首次"
                value={character.firstSeen}
                onSave={(value) => updateText("firstSeen", value)}
              />
              <EditableBadge
                label="最近"
                value={character.lastSeen}
                onSave={(value) => updateText("lastSeen", value)}
              />
            </div>
          </CardContent>
        </Card>
      </div>
    </ScrollArea>
  )
}

function EditableTitle({
  value,
  onSave,
}: {
  value: string
  onSave: (value: string) => void
}) {
  const [editing, setEditing] = useState(false)

  if (editing) {
    return (
      <InlineEdit
        value={value}
        className="h-7"
        onCancel={() => setEditing(false)}
        onSave={(nextValue) => {
          setEditing(false)
          if (nextValue.trim()) {
            onSave(nextValue.trim())
          }
        }}
      />
    )
  }

  return (
    <CardTitle
      className="cursor-text truncate"
      onDoubleClick={() => setEditing(true)}
    >
      {value || "未命名"}
    </CardTitle>
  )
}

function EditableDescription({
  value,
  placeholder,
  onSave,
}: {
  value: string
  placeholder: string
  onSave: (value: string) => void
}) {
  const [editing, setEditing] = useState(false)

  if (editing) {
    return (
      <InlineEdit
        value={value}
        className="mt-1 h-7"
        onCancel={() => setEditing(false)}
        onSave={(nextValue) => {
          setEditing(false)
          onSave(nextValue.trim())
        }}
      />
    )
  }

  return (
    <CardDescription
      className="cursor-text"
      onDoubleClick={() => setEditing(true)}
    >
      {value || placeholder}
    </CardDescription>
  )
}

function EditableBadge({
  label,
  value,
  onSave,
}: {
  label: string
  value: string
  onSave: (value: string) => void
}) {
  const [editing, setEditing] = useState(false)

  if (editing) {
    return (
      <InlineEdit
        value={value}
        className="h-7 w-44 text-xs"
        onCancel={() => setEditing(false)}
        onSave={(nextValue) => {
          setEditing(false)
          onSave(nextValue.trim())
        }}
      />
    )
  }

  return (
    <Badge
      variant="outline"
      className="cursor-text"
      onDoubleClick={() => setEditing(true)}
    >
      {label}：{value || "待补充"}
    </Badge>
  )
}

function DetailItem({
  title,
  value,
  onChange,
}: {
  title: string
  value: string
  onChange: (value: string) => void
}) {
  const [editing, setEditing] = useState(false)

  return (
    <Field>
      <FieldTitle>{title}</FieldTitle>
      {editing ? (
        <InlineEdit
          value={value}
          multiline
          onCancel={() => setEditing(false)}
          onSave={(nextValue) => {
            setEditing(false)
            onChange(nextValue.trim())
          }}
        />
      ) : (
        <FieldDescription
          className="cursor-text whitespace-pre-wrap"
          onDoubleClick={() => setEditing(true)}
        >
          {value || "待补充"}
        </FieldDescription>
      )}
    </Field>
  )
}

function DetailList({
  title,
  items,
  onChange,
}: {
  title: string
  items: string[]
  onChange: (items: string[]) => void
}) {
  const [editing, setEditing] = useState(false)

  return (
    <Field>
      <FieldTitle>{title}</FieldTitle>
      {editing ? (
        <InlineEdit
          value={items.join("\n")}
          multiline
          onCancel={() => setEditing(false)}
          onSave={(value) => {
            setEditing(false)
            onChange(toLines(value))
          }}
        />
      ) : (
        <div
          className="flex cursor-text flex-wrap gap-2"
          onDoubleClick={() => setEditing(true)}
        >
          {items.length ? (
            items.map((item) => (
              <Badge key={item} variant="secondary">
                {item}
              </Badge>
            ))
          ) : (
            <Badge variant="outline">待补充</Badge>
          )}
        </div>
      )}
    </Field>
  )
}

function InlineEdit({
  value,
  multiline = false,
  className,
  onCancel,
  onSave,
}: {
  value: string
  multiline?: boolean
  className?: string
  onCancel: () => void
  onSave: (value: string) => void
}) {
  const [draft, setDraft] = useState(value)
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null)
  const cancelledRef = useRef(false)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  const save = () => {
    if (cancelledRef.current) {
      return
    }
    onSave(draft)
  }
  const cancel = () => {
    cancelledRef.current = true
    onCancel()
  }

  if (multiline) {
    return (
      <Textarea
        ref={inputRef as Ref<HTMLTextAreaElement>}
        value={draft}
        rows={Math.max(2, Math.min(8, draft.split("\n").length))}
        className={cn("min-h-16 resize-y text-xs leading-5", className)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault()
            cancel()
          }
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            save()
          }
        }}
      />
    )
  }

  return (
    <Input
      ref={inputRef as Ref<HTMLInputElement>}
      value={draft}
      className={className}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault()
          cancel()
        }
        if (event.key === "Enter") {
          event.preventDefault()
          save()
        }
      }}
    />
  )
}

function SettingsPanel({
  settings,
  workspaceSettings,
  settingsTab,
  isSaving,
  onTabChange,
  onChange,
  onWorkspaceSettingsChange,
  onPruneModelStats,
  onWebDAVSyncChange,
  onSave,
}: {
  settings: AppSettings
  workspaceSettings: WorkspaceSettings
  settingsTab: SettingsTab
  isSaving: boolean
  onTabChange: (tab: SettingsTab) => void
  onChange: (settings: AppSettings) => void
  onWorkspaceSettingsChange: (settings: WorkspaceSettings, showToast?: boolean) => void
  onPruneModelStats: (providerIds: string[]) => void
  onWebDAVSyncChange: (syncState: WebDAVSyncState) => void
  onSave: () => void
}) {
  const [editingProviderId, setEditingProviderId] = useState(
    settings.providers[0]?.id ?? ""
  )
  const [showProviderKey, setShowProviderKey] = useState(false)
  const [testingProviderIds, setTestingProviderIds] = useState<string[]>([])
  const [providerTestLatencies, setProviderTestLatencies] = useState<
    Record<string, number>
  >({})
  const [draggingProviderId, setDraggingProviderId] = useState("")
  const [dragOverProviderId, setDragOverProviderId] = useState("")
  const provider =
    settings.providers.find((item) => item.id === editingProviderId) ??
    settings.providers[0]

  function updateProvider(id: string, patch: Partial<AiProvider>) {
    onChange({
      ...settings,
      providers: settings.providers.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    })
  }

  function addProvider() {
    const id = `模型${Date.now()}`
    setEditingProviderId(id)
    onChange({
      ...settings,
      providers: [
        ...settings.providers,
        {
          id,
          name: "新模型",
          apiKey: "",
          baseUrl: "https://api.openai.com/v1",
          model: "gpt-4o-mini",
          enabled: true,
        },
      ],
    })
  }

  function copyProvider(sourceId: string) {
    const source = settings.providers.find((item) => item.id === sourceId)
    if (!source) return

    const id = `模型${Date.now()}`
    setEditingProviderId(id)
    onChange({
      ...settings,
      providers: [
        ...settings.providers,
        {
          ...source,
          id,
          name: `${source.name} 副本`,
        },
      ],
    })
  }

  function removeProvider(id: string) {
    if (settings.providers.length <= 1) {
      toast.warning("至少保留一个模型")
      return
    }

    const providers = settings.providers.filter((item) => item.id !== id)
    const fallbackId = providers[0].id
    setEditingProviderId(fallbackId)
    onChange({
      ...settings,
      providers,
      sceneProviderIds: Object.fromEntries(
        sceneOptions.map((scene) => [
          scene.key,
          settings.sceneProviderIds[scene.key] === id
            ? fallbackId
            : settings.sceneProviderIds[scene.key],
        ])
      ) as Record<SceneKey, string>,
    })
    onPruneModelStats(providers.map((item) => item.id))
  }

  function moveProvider(fromId: string, toId: string) {
    if (!fromId || !toId || fromId === toId) {
      return
    }

    const fromIndex = settings.providers.findIndex((item) => item.id === fromId)
    const toIndex = settings.providers.findIndex((item) => item.id === toId)
    if (fromIndex < 0 || toIndex < 0) {
      return
    }

    const providers = [...settings.providers]
    const [moved] = providers.splice(fromIndex, 1)
    providers.splice(toIndex, 0, moved)
    onChange({
      ...settings,
      providers,
    })
  }

  async function testProvider(provider: AiProvider) {
    if (testingProviderIds.length > 0) {
      return
    }

    setTestingProviderIds([provider.id])
    const result = await runProviderTest(provider)
    if (result.success) {
      toast.success(result.message || "模型可用")
    } else if (result.shouldDisable) {
      updateProvider(provider.id, { enabled: false })
      toast.error(`${result.message}，已关闭该模型`)
    } else {
      toast.error(result.message)
    }
    setTestingProviderIds([])
  }

  async function testAllProviders() {
    if (testingProviderIds.length > 0) {
      return
    }

    const providers = settings.providers.map((item) => ({ ...item }))
    if (providers.length === 0) {
      toast.warning("没有可测试的模型")
      return
    }

    setTestingProviderIds(providers.map((item) => item.id))
    const failedEnabledProviderIds: string[] = []
    let successCount = 0
    let failedCount = 0

    for (const item of providers) {
      const result = await runProviderTest(item)
      if (result.success) {
        successCount += 1
      } else {
        failedCount += 1
        if (result.shouldDisable) {
          failedEnabledProviderIds.push(item.id)
        }
      }
    }

    if (failedEnabledProviderIds.length > 0) {
      const failedIds = new Set(failedEnabledProviderIds)
      onChange({
        ...settings,
        providers: settings.providers.map((item) =>
          failedIds.has(item.id) ? { ...item, enabled: false } : item
        ),
      })
    }

    setTestingProviderIds([])
    if (failedCount > 0) {
      toast.error(
        `一键测试完成：成功 ${successCount} 个，失败 ${failedCount} 个`
      )
    } else {
      toast.success(`一键测试完成：${successCount} 个模型可用`)
    }
  }

  async function runProviderTest(provider: AiProvider) {
    const startedAt = Date.now()
    try {
      const response = await fetch("/api/ai/test-provider", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider }),
      })
      const data = (await response.json().catch(() => null)) as {
        success?: boolean
        message?: string
        rawResponse?: string
      } | null
      const elapsedMs = Date.now() - startedAt
      setProviderTestLatencies((current) => ({
        ...current,
        [provider.id]: elapsedMs,
      }))

      if (response.ok && data?.success) {
        return {
          success: true,
          elapsedMs,
          message: data.message || "模型可用",
          shouldDisable: false,
        }
      } else {
        if (data?.rawResponse) {
          console.error("[HandyNovel] 模型测试原始响应：", data.rawResponse)
        }
        const message = getProviderTestErrorMessage(data)
        return {
          success: false,
          elapsedMs,
          message,
          shouldDisable: provider.enabled,
        }
      }
    } catch {
      const elapsedMs = Date.now() - startedAt
      setProviderTestLatencies((current) => ({
        ...current,
        [provider.id]: elapsedMs,
      }))
      return {
        success: false,
        elapsedMs,
        message: "模型测试请求失败",
        shouldDisable: provider.enabled,
      }
    }
  }

  function getProviderTestErrorMessage(
    data: { message?: string; rawResponse?: string } | null
  ) {
    const message = data?.message || "模型测试失败"
    if (!data?.rawResponse) {
      return message
    }

    const preview = data.rawResponse.trim().replace(/\s+/g, " ").slice(0, 180)
    return `${message}，原始响应已输出到控制台：${preview}`
  }

  return (
    <section className="flex min-h-0 flex-1">
      <Tabs
        value={settingsTab}
        orientation="vertical"
        onValueChange={(value) => onTabChange(value as SettingsTab)}
        className="min-h-0 flex-1 flex-row gap-0"
      >
        <div className="flex w-56 shrink-0 flex-col border-r">
          <div className="flex flex-col gap-1 border-b p-4">
            <h2 className="truncate text-sm font-medium">设置</h2>
            <p className="truncate text-xs text-muted-foreground">全局设置</p>
          </div>
          <TabsList
            variant="line"
            className="w-full items-stretch justify-start p-2"
          >
            <TabsTrigger value="models" className="h-10 justify-start">
              <BotIcon data-icon="inline-start" />
              模型
            </TabsTrigger>
            <TabsTrigger value="scenes" className="h-10 justify-start">
              <KeyRoundIcon data-icon="inline-start" />
              场景
            </TabsTrigger>
            <TabsTrigger value="prompts" className="h-10 justify-start">
              <FileTextIcon data-icon="inline-start" />
              提示词
            </TabsTrigger>
            <TabsTrigger value="analyze" className="h-10 justify-start">
              <BotIcon data-icon="inline-start" />
              AI 搜刮
            </TabsTrigger>
            <TabsTrigger value="writing" className="h-10 justify-start">
              <SparklesIcon data-icon="inline-start" />
              续写
            </TabsTrigger>
            <TabsTrigger value="webdav" className="h-10 justify-start">
              <RefreshCwIcon data-icon="inline-start" />
              WebDAV
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="models" className="min-w-0">
          <ScrollArea className="h-full">
            <div className="flex flex-col gap-4 p-5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-medium">AI 模型</h3>
                  <p className="truncate text-xs text-muted-foreground">
                    兼容 OpenAI 协议，也支持本机 Ollama。
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    disabled={testingProviderIds.length > 0}
                    onClick={() => void testAllProviders()}
                  >
                    {testingProviderIds.length > 0 ? (
                      <Loader2Icon data-icon="inline-start" />
                    ) : (
                      <RefreshCwIcon data-icon="inline-start" />
                    )}
                    一键测试
                  </Button>
                  <Button variant="outline" onClick={addProvider}>
                    <PlusIcon data-icon="inline-start" />
                    添加模型
                  </Button>
                </div>
              </div>

              <div className="grid min-h-0 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
                <div className="flex flex-col gap-3">
                  {settings.providers.map((item) => {
                    const active = item.id === provider?.id
                    const latency = providerTestLatencies[item.id] ?? 0
                    const testing = testingProviderIds.includes(item.id)
                    return (
                      <div
                        key={item.id}
                        onDragOver={(event) => {
                          if (
                            !draggingProviderId ||
                            draggingProviderId === item.id
                          ) {
                            return
                          }
                          event.preventDefault()
                          event.dataTransfer.dropEffect = "move"
                          setDragOverProviderId(item.id)
                        }}
                        onDrop={(event) => {
                          event.preventDefault()
                          const sourceId =
                            event.dataTransfer.getData("text/plain") ||
                            draggingProviderId
                          moveProvider(sourceId, item.id)
                          setDraggingProviderId("")
                          setDragOverProviderId("")
                        }}
                        className={cn(
                          "flex items-center gap-2 rounded-md border p-4",
                          active
                            ? "bg-secondary ring-1 ring-ring"
                            : "bg-background",
                          draggingProviderId === item.id ? "opacity-60" : "",
                          dragOverProviderId === item.id &&
                            draggingProviderId !== item.id
                            ? "border-primary/60 bg-primary/5"
                            : ""
                        )}
                      >
                        <button
                          type="button"
                          draggable
                          aria-label={`拖动排序 ${item.name || "模型"}`}
                          className="flex size-8 shrink-0 cursor-grab items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing"
                          onDragStart={(event) => {
                            setDraggingProviderId(item.id)
                            setDragOverProviderId("")
                            event.dataTransfer.effectAllowed = "move"
                            event.dataTransfer.setData("text/plain", item.id)
                          }}
                          onDragEnd={() => {
                            setDraggingProviderId("")
                            setDragOverProviderId("")
                          }}
                        >
                          <GripVerticalIcon className="size-4" />
                        </button>
                        <Button
                          variant="ghost"
                          className="h-auto flex-1 items-center justify-start p-0"
                          onClick={() => setEditingProviderId(item.id)}
                        >
                          <span className="flex min-w-0 flex-1 items-center gap-3">
                            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-muted text-sm font-medium">
                              {item.name.trim().slice(0, 1) || "模"}
                            </span>
                            <span className="text-left text-sm leading-5 font-medium truncate">
                              {item.name || "未命名模型"}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            {testing || latency ? (
                              <span className="rounded-4xl border border-border px-2 py-0.5 text-xs font-medium whitespace-nowrap text-foreground">
                                {testing ? (
                                  <Loader2Icon className="size-3 motion-safe:animate-spin" />
                                ) : latency ? (
                                  `${latency} ms`
                                ) : null}
                              </span>
                            ) : null}
                          </span>
                        </Button>
                        <Button
                          variant={item.enabled ? "default" : "outline"}
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation()
                            updateProvider(item.id, { enabled: !item.enabled })
                          }}
                        >
                          {item.enabled ? "启用" : "禁用"}
                        </Button>
                      </div>
                    )
                  })}
                </div>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm">编辑模型</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {provider ? (
                      <FieldGroup>
                        <Field>
                          <FieldLabel htmlFor="provider-name">名称</FieldLabel>
                          <Input
                            id="provider-name"
                            value={provider.name}
                            onChange={(event) =>
                              updateProvider(provider.id, {
                                name: event.target.value,
                              })
                            }
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor="provider-key">
                            API Key
                          </FieldLabel>
                          <div className="flex gap-2">
                            <Input
                              id="provider-key"
                              type={showProviderKey ? "text" : "password"}
                              value={provider.apiKey}
                              onChange={(event) =>
                                updateProvider(provider.id, {
                                  apiKey: event.target.value,
                                })
                              }
                            />
                            <Button
                              variant="outline"
                              size="icon"
                              aria-label={
                                showProviderKey
                                  ? "隐藏 API Key"
                                  : "显示 API Key"
                              }
                              onClick={() =>
                                setShowProviderKey((current) => !current)
                              }
                            >
                              {showProviderKey ? (
                                <EyeOffIcon data-icon="inline-start" />
                              ) : (
                                <EyeIcon data-icon="inline-start" />
                              )}
                            </Button>
                          </div>
                        </Field>
                        <Field>
                          <FieldLabel htmlFor="provider-url">
                            Base URL
                          </FieldLabel>
                          <Input
                            id="provider-url"
                            value={provider.baseUrl}
                            onChange={(event) =>
                              updateProvider(provider.id, {
                                baseUrl: event.target.value,
                              })
                            }
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor="provider-model">模型</FieldLabel>
                          <Input
                            id="provider-model"
                            value={provider.model}
                            onChange={(event) =>
                              updateProvider(provider.id, {
                                model: event.target.value,
                              })
                            }
                          />
                        </Field>
                      </FieldGroup>
                    ) : null}
                  </CardContent>
                  <CardFooter className="flex gap-2">
                    <Button
                      variant="outline"
                      disabled={!provider || testingProviderIds.length > 0}
                      onClick={() => provider && void testProvider(provider)}
                    >
                      {provider && testingProviderIds.includes(provider.id) ? (
                        <Loader2Icon data-icon="inline-start" />
                      ) : (
                        <RefreshCwIcon data-icon="inline-start" />
                      )}
                      测试
                    </Button>
                    <Button
                      variant="outline"
                      disabled={!provider}
                      onClick={() => {
                        if (!provider) return
                        onChange({
                          ...settings,
                          sceneProviderIds: Object.fromEntries(
                            sceneOptions.map((scene) => [
                              scene.key,
                              provider.id,
                            ])
                          ) as Record<SceneKey, string>,
                        })
                        toast.success(`已将 ${provider.name} 应用到全部场景`)
                      }}
                    >
                      <CheckCircle2Icon data-icon="inline-start" />
                      应用
                    </Button>
                    <Button
                      variant="outline"
                      disabled={!provider}
                      onClick={() => provider && copyProvider(provider.id)}
                    >
                      <CopyIcon data-icon="inline-start" />
                      复制
                    </Button>
                    <Button
                      variant="destructive"
                      disabled={
                        !provider ||
                        settings.providers.length <= 1 ||
                        testingProviderIds.includes(provider?.id ?? "")
                      }
                      onClick={() => provider && removeProvider(provider.id)}
                    >
                      <Trash2Icon data-icon="inline-start" />
                      删除
                    </Button>
                  </CardFooter>
                </Card>
              </div>
            </div>
          </ScrollArea>
        </TabsContent>

        <TabsContent value="scenes" className="min-w-0">
          <ScrollArea className="h-full">
            <div className="max-w-2xl p-5">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">场景绑定</CardTitle>
                </CardHeader>
                <CardContent>
                  <FieldGroup>
                    {modelSceneOptions.map((scene) => (
                      <SceneSelect
                        key={scene.key}
                        label={scene.label}
                        description={scene.description}
                        value={settings.sceneProviderIds[scene.key]}
                        temperature={workspaceSettings.temperatures?.[scene.key]}
                        providers={settings.providers}
                        onChange={(value) =>
                          onChange({
                            ...settings,
                            sceneProviderIds: {
                              ...settings.sceneProviderIds,
                              [scene.key]: value,
                            },
                          })
                        }
                        onTemperatureChange={(value) =>
                          onWorkspaceSettingsChange({
                              ...workspaceSettings,
                              temperatures: {
                                ...workspaceSettings.temperatures,
                                [scene.key]: value,
                              },
                          }, false)
                        }
                      />
                    ))}
                  </FieldGroup>
                </CardContent>
              </Card>
            </div>
          </ScrollArea>
        </TabsContent>

        <TabsContent value="prompts" className="min-w-0">
          <ScrollArea className="h-full">
            <div className="max-w-3xl p-5">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">提示词</CardTitle>
                </CardHeader>
                <CardContent>
                  <PromptFields
                    idPrefix="settings"
                    prompts={settings.prompts}
                    onChange={(prompts) =>
                      onChange({
                        ...settings,
                        prompts,
                      })
                    }
                  />
                </CardContent>
              </Card>
            </div>
          </ScrollArea>
        </TabsContent>

        <TabsContent value="analyze" className="min-w-0">
          <ScrollArea className="h-full">
            <div className="max-w-2xl p-5">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">AI 搜刮参数</CardTitle>
                </CardHeader>
                <CardContent>
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="settings-analyze-count">
                        每次自动搜刮章节数
                      </FieldLabel>
                      <Input
                        id="settings-analyze-count"
                        type="number"
                        min={1}
                        value={settings.analyzeChapterBatchCount}
                        onChange={(event) =>
                          onChange({
                            ...settings,
                            analyzeChapterBatchCount:
                              Number(event.target.value) || 1,
                          })
                        }
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="settings-retry-delay">
                        自动重试倒计时
                      </FieldLabel>
                      <Input
                        id="settings-retry-delay"
                        type="number"
                        min={1}
                        value={settings.analyzeRetryDelaySeconds}
                        onChange={(event) =>
                          onChange({
                            ...settings,
                            analyzeRetryDelaySeconds:
                              Number(event.target.value) || 1,
                          })
                        }
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="settings-compact-interval">
                        自动梳理间隔
                      </FieldLabel>
                      <FieldDescription>
                        按成功搜刮批次数计算，不按章节数计算。
                      </FieldDescription>
                      <Input
                        id="settings-compact-interval"
                        type="number"
                        min={1}
                        value={settings.memoryCompactChapterInterval}
                        onChange={(event) =>
                          onChange({
                            ...settings,
                            memoryCompactChapterInterval:
                              Number(event.target.value) || 1,
                          })
                        }
                      />
                    </Field>
                  </FieldGroup>
                </CardContent>
              </Card>
            </div>
          </ScrollArea>
        </TabsContent>

        <TabsContent value="writing" className="min-w-0">
          <ScrollArea className="h-full">
            <div className="max-w-2xl p-5">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">续写参数</CardTitle>
                </CardHeader>
                <CardContent>
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="settings-recent-chapters">
                        参考最近章节数
                      </FieldLabel>
                      <Input
                        id="settings-recent-chapters"
                        type="number"
                        min={1}
                        value={settings.recentChapterCount}
                        onChange={(event) =>
                          onChange({
                            ...settings,
                            recentChapterCount: Number(event.target.value) || 1,
                          })
                        }
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="settings-target-words">
                        目标字数
                      </FieldLabel>
                      <Input
                        id="settings-target-words"
                        type="number"
                        min={200}
                        value={settings.targetWords}
                        onChange={(event) =>
                          onChange({
                            ...settings,
                            targetWords: Number(event.target.value) || 200,
                          })
                        }
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="settings-continue-count">
                        续写章数
                      </FieldLabel>
                      <Input
                        id="settings-continue-count"
                        type="number"
                        min={1}
                        value={settings.continueChapterCount}
                        onChange={(event) =>
                          onChange({
                            ...settings,
                            continueChapterCount:
                              Number(event.target.value) || 1,
                          })
                        }
                      />
                    </Field>
                    <Field orientation="horizontal">
                      <FieldContent>
                        <FieldTitle>续写前搜刮最近章节</FieldTitle>
                        <FieldDescription>
                          最近章节会传给续写时，若尚未搜刮则先合并搜刮。
                        </FieldDescription>
                      </FieldContent>
                      <Toggle
                        pressed={settings.autoAnalyzeRecentChapters}
                        variant="outline"
                        size="sm"
                        aria-label="续写前搜刮最近章节"
                        onPressedChange={(pressed) =>
                          onChange({
                            ...settings,
                            autoAnalyzeRecentChapters: pressed,
                          })
                        }
                      >
                        {settings.autoAnalyzeRecentChapters ? "开启" : "关闭"}
                      </Toggle>
                    </Field>
                  </FieldGroup>
                </CardContent>
              </Card>
            </div>
          </ScrollArea>
        </TabsContent>

        <TabsContent value="webdav" className="min-w-0">
          <ScrollArea className="h-full">
            <WebDAVSettings
              settings={settings}
              onChange={onChange}
              onSyncStateChange={onWebDAVSyncChange}
            />
          </ScrollArea>
        </TabsContent>
      </Tabs>
    </section>
  )
}

function SceneSelect({
  label,
  description,
  value,
  temperature,
  providers,
  onChange,
  onTemperatureChange,
}: {
  label: string
  description?: string
  value: string
  temperature?: number
  providers: AiProvider[]
  onChange: (value: string) => void
  onTemperatureChange?: (value: number) => void
}) {
  const selectedProvider = providers.find((provider) => provider.id === value)

  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      {description ? <FieldDescription>{description}</FieldDescription> : null}
      <div className="flex gap-2">
        <Select
          value={value}
          onValueChange={(next) => {
            if (next) {
              onChange(next)
            }
          }}
        >
          <SelectTrigger className="flex-1">
            <span className="flex flex-1 truncate text-left">
              {selectedProvider?.name || "选择模型"}
            </span>
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {providers.map((provider) => (
                <SelectItem key={provider.id} value={provider.id}>
                  {provider.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        {onTemperatureChange ? (
          <Input
            type="number"
            min={0}
            max={2}
            step={0.05}
            value={temperature ?? 0.2}
            onChange={(e) => onTemperatureChange(parseFloat(e.target.value) || 0)}
            className="w-20"
            title="温度 (0-2)"
          />
        ) : null}
      </div>
    </Field>
  )
}

function PromptFields({
  idPrefix,
  prompts,
  onChange,
}: {
  idPrefix: string
  prompts: Record<SceneKey, string>
  onChange: (prompts: Record<SceneKey, string>) => void
}) {
  const [expandedItems, setExpandedItems] = useState<Set<SceneKey>>(new Set())

  function toggleItem(key: SceneKey) {
    setExpandedItems((prev) => {
      const next = new Set(prev)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }

  function expandAll() {
    setExpandedItems(new Set(promptOptions.map((p) => p.key)))
  }

  function collapseAll() {
    setExpandedItems(new Set())
  }

  const allExpanded = expandedItems.size === promptOptions.length
  const noneExpanded = expandedItems.size === 0

  return (
    <FieldGroup>
      <div className="flex items-center justify-end gap-1">
        <button
          type="button"
          className="rounded px-2 py-1 text-xs hover:bg-muted"
          onClick={allExpanded ? collapseAll : expandAll}
        >
          {allExpanded ? "全部收起" : "全部展开"}
        </button>
      </div>
      {promptOptions.map((prompt) => {
        const isExpanded = expandedItems.has(prompt.key)
        return (
          <Field key={prompt.key}>
            <div
              className="flex cursor-pointer items-center justify-between gap-2"
              onClick={() => toggleItem(prompt.key)}
            >
              <div>
                <FieldLabel
                  htmlFor={`${idPrefix}-${prompt.key}-prompt`}
                  className="cursor-pointer"
                >
                  {prompt.label}
                </FieldLabel>
                <FieldDescription>{prompt.description}</FieldDescription>
              </div>
              <button
                type="button"
                className="rounded p-1 hover:bg-muted"
              >
                {isExpanded ? (
                  <ChevronUpIcon className="size-4" />
                ) : (
                  <ChevronDownIcon className="size-4" />
                )}
              </button>
            </div>
            {isExpanded ? (
              <Textarea
                id={`${idPrefix}-${prompt.key}-prompt`}
                className="min-h-28"
                value={prompts[prompt.key]}
                onChange={(event) =>
                  onChange({
                    ...prompts,
                    [prompt.key]: event.target.value,
                  })
                }
              />
            ) : null}
          </Field>
        )
      })}
    </FieldGroup>
  )
}

type FileEntry = {
  name: string
  path: string
  isDirectory: boolean
  size?: number
}

function FileExplorerPanel({
  title,
  description,
  apiPath,
}: {
  title: string
  description: string
  apiPath: string
}) {
  const [files, setFiles] = useState<FileEntry[]>([])
  const [selectedFile, setSelectedFile] = useState<string>("")
  const [fileData, setFileData] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set())

  useEffect(() => {
    void loadFiles()
  }, [apiPath])

  async function loadFiles() {
    try {
      const response = await fetch(apiPath)
      const data = (await response.json()) as { files?: FileEntry[] }
      setFiles(data.files ?? [])
    } catch {
      setFiles([])
    }
  }

  async function loadFileContent(filePath: string) {
    setLoading(true)
    setSelectedFile(filePath)
    setFileData(null)

    try {
      const response = await fetch(`${apiPath}?path=${encodeURIComponent(filePath)}`)
      const data = (await response.json()) as { data?: unknown }
      setFileData(data.data ?? null)
    } catch {
      setFileData(null)
    } finally {
      setLoading(false)
    }
  }

  function copyToClipboard() {
    const text = fileData ? JSON.stringify(fileData, null, 2) : ""
    navigator.clipboard.writeText(text).then(() => {
      toast.success("已复制到剪贴板")
    })
  }

  function toggleDir(dirPath: string) {
    setExpandedDirs((prev) => {
      const next = new Set(prev)
      if (next.has(dirPath)) {
        next.delete(dirPath)
      } else {
        next.add(dirPath)
      }
      return next
    })
  }

  const directories = files.filter((f) => f.isDirectory)
  const selectedDir = selectedFile.split("/")[0]
  const selectedEntry = files.find((file) => file.path === selectedFile)

  return (
    <div className="flex h-full flex-col">
      <div className="border-b p-4">
        <h3 className="text-sm font-medium">{title}</h3>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <ResizablePanelGroup orientation="horizontal" className="flex-1">
        <ResizablePanel defaultSize={20} minSize={15}>
          <ScrollArea className="h-full">
            <div className="p-2">
              {directories.map((dir) => {
                const isDirExpanded = expandedDirs.has(dir.path)
                return (
                  <div key={dir.path}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted"
                      onClick={() => toggleDir(dir.path)}
                    >
                      {isDirExpanded ? (
                        <ChevronDownIcon className="size-3 shrink-0" />
                      ) : (
                        <ChevronRightIcon className="size-3 shrink-0" />
                      )}
                      {dir.name}
                    </button>
                    {isDirExpanded ? (
                      <div className="ml-4">
                        {files
                          .filter(
                            (f) =>
                              !f.isDirectory && f.path.startsWith(dir.path + "/")
                          )
                          .map((file) => (
                            <button
                              key={file.path}
                              type="button"
                              className={cn(
                                "flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-muted",
                                selectedFile === file.path &&
                                  "bg-muted font-medium"
                              )}
                              onClick={() => void loadFileContent(file.path)}
                            >
                              <span className="min-w-0 flex-1 truncate">
                                {file.name}
                              </span>
                              <span className="shrink-0 text-muted-foreground">
                                {formatFileSizeKb(file.size)}
                              </span>
                            </button>
                          ))}
                      </div>
                    ) : null}
                  </div>
                )
              })}
              {files.filter((f) => !f.isDirectory).length > 0 &&
              directories.length === 0 ? (
                <div>
                  {files
                    .filter((f) => !f.isDirectory)
                    .map((file) => (
                      <button
                        key={file.path}
                        type="button"
                        className={cn(
                          "flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-muted",
                          selectedFile === file.path && "bg-muted font-medium"
                        )}
                        onClick={() => void loadFileContent(file.path)}
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {file.name}
                        </span>
                        <span className="shrink-0 text-muted-foreground">
                          {formatFileSizeKb(file.size)}
                        </span>
                      </button>
                    ))}
                </div>
              ) : null}
            </div>
          </ScrollArea>
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel defaultSize={80}>
          <div className="flex h-full flex-col">
            {selectedFile ? (
              <>
                <div className="flex items-center justify-between border-b px-4 py-2">
                  <span className="min-w-0 truncate text-xs font-medium">
                    {selectedFile}
                    <span className="ml-2 text-muted-foreground">
                      {formatFileSizeKb(selectedEntry?.size)}
                    </span>
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      className="rounded px-1.5 py-0.5 text-xs hover:bg-muted"
                      onClick={() => setExpanded(!expanded)}
                    >
                      {expanded ? "收起" : "展开"}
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
                <ScrollArea className="flex-1 p-4">
                  {loading ? (
                    <div className="flex items-center justify-center py-8">
                      <Loader2Icon className="size-6 animate-spin text-muted-foreground" />
                    </div>
                  ) : fileData ? (
                    <JsonView
                      data={fileData}
                      shouldExpandNode={expanded ? allExpanded : collapseAllNested}
                      style={darkStyles}
                    />
                  ) : (
                    <div className="text-xs text-muted-foreground">
                      无数据
                    </div>
                  )}
                </ScrollArea>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
                选择文件查看内容
              </div>
            )}
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  )
}

function formatFileSizeKb(size?: number) {
  return `${((size ?? 0) / 1024).toFixed(1)} KB`
}
