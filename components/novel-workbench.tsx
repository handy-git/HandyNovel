"use client"

import { saveAs } from "file-saver"
import {
  BookOpenIcon,
  BotIcon,
  ArrowLeftIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  BanIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CheckCircle2Icon,
  Trash2Icon,
  DownloadIcon,
  EyeIcon,
  EyeOffIcon,
  FileTextIcon,
  FolderOpenIcon,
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
  buildContinuation,
  buildExportText,
  getActiveChapter,
  mergeMemory,
  updateChapterContent,
  type CharacterProfile,
  type Memory,
  type MemoryItem,
  type NovelProject,
} from "@/lib/novel"
import { useNovelStore } from "@/lib/novel-store"
import type {
  AiProvider,
  AppSettings,
  SceneKey,
  WebDAVSyncState,
  WorkspaceSettings,
  WorkspaceUiSettings,
} from "@/lib/app-settings"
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
  result?: unknown
}

type ChapterAgentKey = "plot" | "timeline" | "characters" | "setting" | "style"
type ChapterAgentResults = Partial<Record<ChapterAgentKey, unknown>>

const currentSceneProviderValue = "__current_scene_provider__"
type RetryProviderValue = string | typeof currentSceneProviderValue
const chapterAgentKeys: ChapterAgentKey[] = [
  "plot",
  "timeline",
  "characters",
  "setting",
  "style",
]

type AnalysisRunStats = {
  count: number
  totalTokens: number
  totalMs: number
  maxTokens: number
  maxMs: number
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
  | "role"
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
const maxAnalyzeRetries = 3

const defaultPanelVisibility: PanelVisibility = {
  chapters: true,
  editor: true,
  memory: true,
}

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
  ]

const sceneOptions: Array<{
  key: SceneKey
  label: string
  description: string
}> = [
  {
    key: "chapterAnalyze",
    label: "搜刮通用",
    description: "五路章节 Agent 共用的搜刮原则。",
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
    key: "continue",
    label: "续写",
    description: "处理章节续写。",
  },
]

const promptOptions = sceneOptions.map(({ key, label, description }) => ({
  key,
  label: key === "chapterAnalyze" ? "搜刮通用提示词" : `${label}提示词`,
  description,
}))
const modelSceneOptions = sceneOptions.filter(
  (scene) => scene.key !== "chapterAnalyze"
)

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
    chapterAnalyze: "默认模型",
    plotAnalyze: "默认模型",
    timelineAnalyze: "默认模型",
    characterAnalyze: "默认模型",
    settingAnalyze: "默认模型",
    styleAnalyze: "默认模型",
    memoryCompact: "默认模型",
    continue: "默认模型",
  },
  prompts: {
    chapterAnalyze:
      "逐章分析当前章节，只保留能长期影响续写的核心信息。基于当前记忆结构提取增量，不臆造未出现事实。输出 JSON，不要解释。",
    plotAnalyze:
      "只分析剧情推进和大纲变化。保留长期影响续写的主线节点，忽略角色外貌、文风和设定细节。",
    timelineAnalyze:
      "只分析时间线节点、事件顺序、阶段变化和因果承接。不要输出大纲、角色、风格或设定。",
    characterAnalyze:
      "只分析角色身份、别名、关系、动机、能力和状态变化。优先复用已有角色，不确定时在 notes 中说明。",
    settingAnalyze:
      "只分析伏笔、金手指、世界观和续写约束。保留会影响后续剧情的规则、能力、势力、限制和未解悬念。",
    styleAnalyze:
      "只分析当前项目文本风格，例如叙事节奏、句式、语气、视角和描写习惯。不要提任何现实作者。",
    memoryCompact:
      "梳理当前项目记忆，去重、合并近义条目、压缩过长内容。不要新增章节事实，角色 id 尽量保持稳定。",
    continue:
      "根据项目沉淀设定和最近章节续写下一章。保持当前项目风格，承接伏笔与角色状态，不突然引入未铺垫设定。",
  },
  recentChapterCount: 3,
  targetWords: 3000,
  continueChapterCount: 1,
  analyzeChapterBatchCount: 1,
  memoryCompactChapterInterval: 5,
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
    mainNavExpanded: true,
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
  const [chapterOrder, setChapterOrder] = useState<"asc" | "desc">("asc")
  const [settings, setSettings] = useState<AppSettings>(defaultSettings)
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
  const retryNowRef = useRef<(() => void) | null>(null)
  const chapterAgentResultsRef = useRef<ChapterAgentResults>({})
  const analysisAgentsRef = useRef<AnalysisAgentStatus[]>([])
  const retryAgentsRef = useRef<ChapterAgentKey[] | null>(null)
  const retryProviderOverrideRef = useRef<string | undefined>(undefined)
  const lastAnalyzeProviderOverrideRef = useRef<string | undefined>(undefined)
  const [isWriting, setIsWriting] = useState(false)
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

  const activeChapter = useMemo(
    () => (project ? getActiveChapter(project) : undefined),
    [project]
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

  async function triggerWebDAVSync() {
    if (
      !settings.webdav.enabled ||
      !settings.webdav.url ||
      !settings.webdav.username ||
      !settings.webdav.password
    ) {
      return
    }

    setSettings((prev) => ({
      ...prev,
      webdavSync: {
        ...prev.webdavSync,
        lastSyncStatus: "syncing",
        lastSyncMessage: "正在同步...",
      },
    }))

    try {
      const res = await fetch("/api/webdav-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ webdav: settings.webdav }),
      })
      const data = await res.json()

      if (data.success) {
        setSettings((prev) => ({
          ...prev,
          webdavSync: {
            lastSyncTime: data.timestamp,
            lastSyncStatus: "success",
            lastSyncMessage: data.message,
          },
        }))
      } else {
        setSettings((prev) => ({
          ...prev,
          webdavSync: {
            ...prev.webdavSync,
            lastSyncStatus: "error",
            lastSyncMessage: data.message,
          },
        }))
      }
    } catch {
      setSettings((prev) => ({
        ...prev,
        webdavSync: {
          ...prev.webdavSync,
          lastSyncStatus: "error",
          lastSyncMessage: "同步请求失败",
        },
      }))
    }
  }
  const saveWorkspaceSettingsLater = useDebouncedCallback(
    (next: WorkspaceSettings) => {
      void saveWorkspaceSettings(next, false)
    },
    800
  )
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
  const effectiveContinuePrompt = workspaceSettings.prompts.continue

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDesktopApi(window.novelDesktop)
    }, 0)
    void loadWorkspaceState()
    void loadSettings()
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
      toast.error("请先在 AI 中配置上传接口和 API Key")
      return
    }

    const selectedIds = new Set(chapterIds)
    const chapters = project.chapters.filter((chapter) =>
      selectedIds.has(chapter.id)
    )
    if (chapters.length === 0) {
      toast.warning("请选择要上传的章节")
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
        toast.success(
          `已上传 ${index + 1}/${chapters.length}：${chapter.title}`
        )
      }
      if (uploadedIds.length > 0) {
        await saveProject(currentProject, false)
      }
    } catch (error) {
      if (uploadedIds.length > 0) {
        await saveProject(currentProject, false)
      }
      toast.error(
        error instanceof Error
          ? `${error.message}，已停止后续上传`
          : "章节上传失败，已停止后续上传"
      )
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

  async function analyzeChapters(chapterIds?: string[]) {
    if (!project || isAnalyzing) {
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
    const pending =
      selectedIds.size > 0
        ? sourceChapters.filter((chapter) => selectedIds.has(chapter.id))
        : sourceChapters.filter(
            (chapter) => !project.memory.analyzedChapterIds.includes(chapter.id)
          )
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
    retryAgentsRef.current = null
    retryProviderOverrideRef.current = undefined
    lastAnalyzeProviderOverrideRef.current = undefined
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
    let current = project
    let hasSkippedChapter = false
    let lastAutoCompactAnalyzeCount =
      Math.floor(current.memory.analyzedChapterIds.length / compactInterval) *
      compactInterval

    try {
      for (
        let batchStart = 0;
        batchStart < pending.length;
        batchStart += autoBatchCount
      ) {
        const batch = pending.slice(batchStart, batchStart + autoBatchCount)
        for (const [batchIndex, chapter] of batch.entries()) {
          const index = batchStart + batchIndex
          const wasAnalyzed = current.memory.analyzedChapterIds.includes(
            chapter.id
          )
          const nextProject = await analyzeChapterWithRetry(
            current,
            chapter,
            index,
            pending.length,
            retryDelayMs
          )
          if (nextProject) {
            current = nextProject
            const analyzedCount = current.memory.analyzedChapterIds.length
            if (
              !wasAnalyzed &&
              analyzedCount > 0 &&
              analyzedCount - lastAutoCompactAnalyzeCount >= compactInterval
            ) {
              current = await compactMemoryAndSave(current, "auto")
              lastAutoCompactAnalyzeCount =
                current.memory.analyzedChapterIds.length
            }
          } else if (!shouldStopAnalyzeRef.current) {
            hasSkippedChapter = true
          }
          setAnalysisProgress({ done: index + 1, total: pending.length })
          if (shouldStopAnalyzeRef.current) {
            setAnalysisActivity((activity) => ({
              ...activity,
              status: "stopping",
            }))
            toast("已暂停 AI 搜刮")
            break
          }
        }
        if (shouldStopAnalyzeRef.current) {
          break
        }
      }
      if (!shouldStopAnalyzeRef.current) {
        setAnalysisActivity((activity) => ({ ...activity, status: "done" }))
        toast.success(
          hasSkippedChapter ? "逐章搜刮完成，部分章节已跳过" : "逐章搜刮完成"
        )
        await triggerWebDAVSync()
      }
    } catch (error) {
      setAnalysisActivity((activity) => ({ ...activity, status: "done" }))
      toast.error(
        error instanceof Error ? error.message : "逐章搜刮失败，本章结果未保存"
      )
    } finally {
      setIsAnalyzing(false)
      setIsAnalyzeStopping(false)
      shouldStopAnalyzeRef.current = false
      retryNowRef.current = null
    }
  }

  async function analyzeChapterWithRetry(
    current: NovelProject,
    chapter: NovelProject["chapters"][number],
    index: number,
    total: number,
    retryDelayMs: number
  ) {
    const retryLimit = getAnalyzeRetryLimit(settings.providers)

    for (let retryCount = 0; retryCount <= retryLimit; retryCount += 1) {
      if (shouldStopAnalyzeRef.current) {
        return null
      }

      try {
        if (retryCount === 0) {
          analysisAgentsRef.current = []
          chapterAgentResultsRef.current = {}
          retryAgentsRef.current = null
          retryProviderOverrideRef.current = undefined
          lastAnalyzeProviderOverrideRef.current = undefined
        }
        setAnalysisError(null)
        setAnalysisProgress({ done: index, total })
        return await analyzeChapterAndSave(current, chapter)
      } catch (error) {
        const chapterLabel = getChapterLabel(chapter)
        const message = cleanChapterError(
          error instanceof Error ? error.message : "本章搜刮失败，结果未保存",
          chapter,
          chapterLabel
        )
        if (retryCount >= retryLimit) {
          setAnalysisError({
            chapterLabel,
            message,
            retryCount,
            maxRetries: retryLimit,
            nextRetryAt: 0,
            skipped: true,
          })
          markChapterSkipped(chapter.id)
          toast.error(`${chapterLabel} 重试 ${retryLimit} 次仍失败，已跳过`)
          if (total === 1) {
            throw new Error(
              `${chapterLabel} 重试 ${retryLimit} 次仍失败，本章结果未保存`
            )
          }
          return null
        }

        const autoRetryProviderId = getNextAutoRetryProviderId(
          analysisAgentsRef.current,
          settings.sceneProviderIds,
          settings.providers,
          lastAnalyzeProviderOverrideRef.current
        )
        retryProviderOverrideRef.current = autoRetryProviderId
        const autoRetryProviderName = autoRetryProviderId
          ? settings.providers.find(
              (provider) => provider.id === autoRetryProviderId
            )?.name
          : undefined
        const retryDelaySeconds = Math.ceil(retryDelayMs / 1000)
        const nextRetryAt = Date.now() + retryDelayMs
        setAnalysisError({
          chapterLabel,
          message,
          retryCount: retryCount + 1,
          maxRetries: retryLimit,
          nextRetryAt,
          skipped: false,
          autoRetryProviderName,
        })
        toast.error(
          `${chapterLabel} 搜刮失败，${retryDelaySeconds} 秒后自动重试`
        )
        await waitAnalyzeRetry(nextRetryAt)
        if (shouldStopAnalyzeRef.current) {
          return null
        }
      }
    }

    return null
  }

  function retryAnalyzeNow(providerOverrideId?: string) {
    retryProviderOverrideRef.current = providerOverrideId
    retryNowRef.current?.()
  }

  function waitAnalyzeRetry(nextRetryAt: number) {
    return new Promise<void>((resolve) => {
      const finish = () => {
        retryNowRef.current = null
        resolve()
      }
      const timeout = window.setTimeout(
        finish,
        Math.max(0, nextRetryAt - Date.now())
      )
      retryNowRef.current = () => {
        window.clearTimeout(timeout)
        finish()
      }
    })
  }

  function startChapterAttempt(
    chapter: NovelProject["chapters"][number],
    providerLabel: string
  ) {
    const attempt: AnalysisChapterAttempt = {
      id: `${chapter.id}-${Date.now()}`,
      providerLabel,
      status: "running",
      startedAt: Date.now(),
      finishedAt: 0,
      elapsedMs: 0,
      message: "运行中",
    }

    setAnalysisActivity((activity) => {
      const chapters = activity.chapters.some((item) => item.id === chapter.id)
        ? activity.chapters
        : [...activity.chapters, createChapterRun(chapter)]

      return {
        ...activity,
        chapters: chapters.map((item) =>
          item.id === chapter.id
            ? {
                ...item,
                status: "running",
                attempts: [...item.attempts, attempt],
              }
            : item
        ),
      }
    })

    return attempt.id
  }

  function finishChapterAttempt(
    chapterId: string,
    attemptId: string,
    status: "done" | "error",
    message: string
  ) {
    const finishedAt = Date.now()

    setAnalysisActivity((activity) => ({
      ...activity,
      chapters: activity.chapters.map((chapter) =>
        chapter.id === chapterId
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

  function markChapterSkipped(chapterId: string) {
    setAnalysisActivity((activity) => ({
      ...activity,
      chapters: activity.chapters.map((chapter) =>
        chapter.id === chapterId ? { ...chapter, status: "skipped" } : chapter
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

  async function analyzeChapterAndSave(
    current: NovelProject,
    chapter: NovelProject["chapters"][number]
  ) {
    const forcedRetryAgents = retryAgentsRef.current
    const providerOverrideId = retryProviderOverrideRef.current
    lastAnalyzeProviderOverrideRef.current = providerOverrideId
    retryAgentsRef.current = null
    retryProviderOverrideRef.current = undefined
    const failedAgents = getFailedAgentIds(analysisAgentsRef.current)
    const retryingAgents =
      forcedRetryAgents ?? (failedAgents.length > 0 ? failedAgents : undefined)
    const requestPayload = {
      mode: "chapterAnalyze",
      stream: true,
      agents: retryingAgents,
      agentResults: retryingAgents ? chapterAgentResultsRef.current : undefined,
      providerOverrideId,
      project: {
        id: current.id,
        name: current.name,
        memory: current.memory,
        chapter,
      },
    }
    const startedAt = Date.now()
    const inputTokens = estimateTokens(requestPayload)
    const nextAgents = retryingAgents
      ? markAgentsRetrying(analysisAgentsRef.current, retryingAgents)
      : []
    const attemptId = startChapterAttempt(
      chapter,
      getAnalyzeAttemptProviderLabel(
        providerOverrideId,
        retryingAgents,
        settings.sceneProviderIds,
        settings.providers
      )
    )
    analysisAgentsRef.current = nextAgents

    setAnalysisActivity((activity) => {
      return {
        ...activity,
        status: shouldStopAnalyzeRef.current ? "stopping" : "running",
        currentTitle: chapter.title,
        currentChapterIndex: chapter.index,
        chapterStartedAt: startedAt,
        inputTokens: activity.inputTokens + inputTokens,
        agents: nextAgents,
        logName: `${chapter.id}.json`,
      }
    })
    if (!retryingAgents) {
      chapterAgentResultsRef.current = {}
    }

    try {
      const response = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestPayload),
      })
      if (!response.ok) {
        const message = await readResponseError(response)
        throw new Error(
          cleanChapterError(
            message || `${getChapterLabel(chapter)} 搜刮失败，本章结果未保存`,
            chapter
          )
        )
      }
      if (!response.body) {
        throw new Error(
          `${getChapterLabel(chapter)} 搜刮结果为空，本章结果未保存`
        )
      }

      const data = await readAnalyzeStream(response, chapter)
      if (data.mode !== "chapterAnalyze" || !data.memory) {
        throw new Error(
          `${getChapterLabel(chapter)} 搜刮结果异常，本章结果未保存`
        )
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
        logName: `${chapter.id}.json`,
      }))
      const memory = mergeMemory(current.memory, {
        ...data.memory,
        analyzedChapterIds: [
          ...(data.memory?.analyzedChapterIds ?? []),
          chapter.id,
        ],
      })
      const saved = await saveProject({ ...current, memory }, false)
      finishChapterAttempt(chapter.id, attemptId, "done", "搜刮成功")

      return saved
    } catch (error) {
      finishChapterAttempt(
        chapter.id,
        attemptId,
        "error",
        error instanceof Error ? error.message : "搜刮失败"
      )
      throw error
    }
  }

  async function readAnalyzeStream(
    response: Response,
    chapter: NovelProject["chapters"][number]
  ) {
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    let buffer = ""
    let finalData: AiResponse | null = null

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
          const nextAgents = upsertAgentStatus(analysisAgentsRef.current, {
            id: event.agent ?? "",
            label: event.label ?? "Agent",
            description: event.description ?? "",
            status: "running",
            startedAt: Date.now(),
            finishedAt: 0,
            elapsedMs: 0,
            detail: "运行中",
          })
          analysisAgentsRef.current = nextAgents

          setAnalysisActivity((activity) => ({
            ...activity,
            agents: nextAgents,
          }))
        }
        if (event.type === "agentDone") {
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
            result: event.result,
          })
          analysisAgentsRef.current = nextAgents

          setAnalysisActivity((activity) => ({
            ...activity,
            agents: nextAgents,
          }))
        }
        if (event.type === "agentError") {
          const currentAgent = analysisAgentsRef.current.find(
            (agent) => agent.id === event.agent
          )
          const nextAgents = upsertAgentStatus(analysisAgentsRef.current, {
            id: event.agent ?? "",
            label: event.label ?? "Agent",
            description: currentAgent?.description ?? "",
            status: "error",
            startedAt: currentAgent?.startedAt ?? 0,
            finishedAt: Date.now(),
            elapsedMs: 0,
            detail: event.error ?? "执行失败",
          })
          analysisAgentsRef.current = nextAgents

          setAnalysisActivity((activity) => ({
            ...activity,
            agents: nextAgents,
          }))
        }
        if (event.type === "error") {
          const nextAgents = analysisAgentsRef.current.map((agent) =>
            agent.status === "running"
              ? {
                  ...agent,
                  status: "error" as const,
                  finishedAt: Date.now(),
                  detail: event.error ?? "执行失败",
                }
              : agent
          )
          analysisAgentsRef.current = nextAgents

          setAnalysisActivity((activity) => ({
            ...activity,
            agents: nextAgents,
          }))
          throw new Error(
            cleanChapterError(
              event.error || "本章搜刮失败，结果未保存",
              chapter
            )
          )
        }
        if (event.type === "done") {
          finalData = {
            ...(event as AiResponse),
            agentResults: chapterAgentResultsRef.current,
          }
        }
      }
    }

    if (!finalData) {
      throw new Error(
        `${getChapterLabel(chapter)} 搜刮结果为空，本章结果未保存`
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

  async function retryAgent(agentId: string, providerOverrideId?: string) {
    if (!project || isWriting || isCompacting || !isChapterAgentKey(agentId)) {
      return
    }

    if (isAnalyzing) {
      if (retryNowRef.current) {
        retryAgentsRef.current = [agentId]
        retryProviderOverrideRef.current = providerOverrideId
        retryNowRef.current()
        toast("已开始重试当前 Agent")
      }
      return
    }

    const chapter = project.chapters.find(
      (item) => item.index === analysisActivity.currentChapterIndex
    )
    if (!chapter) {
      toast.error("没有可重试的章节")
      return
    }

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
        chapter,
      },
    }
    const startedAt = Date.now()
    const inputTokens = estimateTokens(requestPayload)
    const nextAgents = markAgentsRetrying(analysisAgentsRef.current, [agentId])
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

      const data = await readAnalyzeStream(response, chapter)
      if (data.mode !== "chapterAnalyze" || !data.memory) {
        throw new Error("Agent 重试结果异常")
      }

      const outputTokens = estimateTokens(data)
      const memory = mergeMemory(project.memory, {
        ...data.memory,
        analyzedChapterIds: [
          ...(data.memory?.analyzedChapterIds ?? []),
          chapter.id,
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
        })
        analysisAgentsRef.current = nextAgents

        return {
          ...activity,
          status: "done",
          agents: nextAgents,
        }
      })
      toast.error(error instanceof Error ? error.message : "Agent 重试失败")
    }
  }

  async function compactMemoryAndSave(
    current: NovelProject,
    source: "auto" | "manual"
  ) {
    setIsCompacting(true)
    const startedAt = Date.now()
    const compactRunId = startCompactRun(current, source, startedAt)
    const requestPayload = {
      mode: "memoryCompact",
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
        description: source === "auto" ? "按间隔自动整理" : "手动整理当前记忆",
        status: "running",
        startedAt,
        finishedAt: 0,
        elapsedMs: 0,
        detail: "去重、压缩和校准长期记忆",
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
      finishCompactRun(compactRunId, "done", "记忆梳理完成")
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
          detail: "已整理项目记忆",
        }),
        lastHighlights: collectMemoryHighlights(data.memory),
        logName: "memory-compact.json",
      }))

      const memory = mergeMemory(current.memory, {
        ...data.memory,
        analyzedChapterIds: current.memory.analyzedChapterIds,
      })
      const saved = await saveProject({ ...current, memory }, false)
      toast.success(source === "auto" ? "已自动梳理记忆" : "记忆梳理完成")
      return saved
    } catch (error) {
      finishCompactRun(
        compactRunId,
        "error",
        error instanceof Error ? error.message : "记忆梳理失败"
      )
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
          detail: error instanceof Error ? error.message : "记忆梳理失败",
        }),
      }))
      toast.error(error instanceof Error ? error.message : "记忆梳理失败")
      return current
    } finally {
      setIsCompacting(false)
    }
  }

  function pauseAnalyze() {
    if (!isAnalyzing) {
      return
    }
    const nextStopping = !shouldStopAnalyzeRef.current
    shouldStopAnalyzeRef.current = nextStopping
    if (nextStopping) {
      retryNowRef.current?.()
    }
    setIsAnalyzeStopping(nextStopping)
    setAnalysisActivity((activity) => ({
      ...activity,
      status: nextStopping ? "stopping" : "running",
    }))
    toast(nextStopping ? "当前章节请求完成后暂停" : "已取消暂停，继续搜刮")
  }

  async function continueDraft() {
    if (!project || isWriting || !hasAnalyzedChapters) {
      return
    }

    setIsWriting(true)
    setChapterOrder("desc")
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

    try {
      for (let index = 0; index < total; index += 1) {
        const written = await writeNextChapter(current, index + 1, total)
        const saved = await saveProject(written.project, false)

        current = saved
        setProject(current)
        setAnalysisProgress({ done: index + 1, total })
      }

      setAnalysisActivity((activity) => ({ ...activity, status: "done" }))
      toast.success(`已续写 ${total} 章`)
      void triggerWebDAVSync()
    } catch {
      setAnalysisActivity((activity) => ({ ...activity, status: "done" }))
      toast.warning("AI 续写中断，已保存完成的章节")
    } finally {
      setIsWriting(false)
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

    if (!writingChapter) {
      throw new Error("missing writing chapter")
    }

    setProject(writingProject)
    setAnalysisActivity((activity) => ({
      ...activity,
      status: "running",
      currentTitle: `续写 ${chapterNumber}/${total}：${writingChapter.title}`,
      currentChapterIndex: writingChapter.index,
      chapterStartedAt: Date.now(),
      lastHighlights: [],
      logName: "",
    }))

    function syncWritingProject(next: NovelProject) {
      writingProject = next
      setProject(writingProject)
    }

    try {
      const activeCharacterIds = new Set(
        current.memory.characters
          .filter((character) => !character.disabled)
          .map((character) => character.id)
      )
      const requestPayload = {
        mode: "continue",
        stream: true,
        project: {
          name: current.name,
          targetWords: effectiveTargetWords,
          recentChapterCount: effectiveRecentChapterCount,
          continuePrompt: effectiveContinuePrompt,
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
      setAnalysisActivity((activity) => ({
        ...activity,
        inputTokens: activity.inputTokens + inputTokens,
      }))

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
      let title = writingChapter.title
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

          if (event.type === "title" && event.title) {
            title = event.title
            syncWritingProject(
              updateChapterContent(writingProject, writingChapter.id, {
                title,
              })
            )
          }
          if (event.type === "delta" && event.content) {
            hasDelta = true
            content = `${content}${event.content}`
            const deltaTokens = estimateTokens(event.content)
            outputTokens += deltaTokens
            setAnalysisActivity((activity) => ({
              ...activity,
              outputTokens: activity.outputTokens + deltaTokens,
            }))
            syncWritingProject(
              updateChapterContent(writingProject, writingChapter.id, {
                content,
              })
            )
          }
          if (event.type === "done" && event.draft) {
            title = event.draft.title || title
            content = event.draft.content || content
            if (!hasDelta) {
              const doneTokens = estimateTokens(event.draft?.content)
              outputTokens += doneTokens
              setAnalysisActivity((activity) => ({
                ...activity,
                outputTokens: activity.outputTokens + doneTokens,
              }))
            }
            syncWritingProject(
              updateChapterContent(writingProject, writingChapter.id, {
                title,
                content,
              })
            )
          }
        }
      }

      setAnalysisActivity((activity) => ({
        ...activity,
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
    } catch {
      const fallback = buildContinuation(current, content)
      syncWritingProject(
        updateChapterContent(writingProject, writingChapter.id, {
          title: fallback.title,
          content: fallback.content,
        })
      )
      setAnalysisActivity((activity) => ({
        ...activity,
        outputTokens: activity.outputTokens + estimateTokens(fallback.content),
      }))

      return {
        project: writingProject,
        chapterId: writingChapter.id,
        title: fallback.title,
      }
    }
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
    if (mainTab === "settings") {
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
    saveWorkspaceSettingsLater(next)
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

  function selectChapter(activeChapterId: string) {
    if (isWriting) {
      toast("AI 续写中，暂时不能切换章节")
      return
    }

    const nextActiveChapterId =
      project?.activeChapterId === activeChapterId ? "" : activeChapterId
    setMainTab("ai")
    updateProject({ activeChapterId: nextActiveChapterId })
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
            {mainTab === "settings" ? null : (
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
            {mainTab === "settings" ? null : (
              <>
                <Tabs
                  value={mainTab}
                  onValueChange={(value) => setMainTab(value as MainTab)}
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
                  onClick={() => setMainTab("settings")}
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
          settingsTab={settingsTab}
          isSaving={isSavingSettings}
          onTabChange={setSettingsTab}
          onChange={updateSettings}
          onWebDAVSyncChange={updateWebDAVSyncState}
          onSave={() => void saveSettings()}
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
              activeChapterId={project!.activeChapterId}
              selectedChapterIds={selectedChapterIds}
              order={chapterOrder}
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
              onOrderChange={setChapterOrder}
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
            <EditorPanel activeChapter={activeChapter} />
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
                analysisProgress={analysisProgress}
                analysisActivity={analysisActivity}
                analysisError={analysisError}
                canContinue={hasAnalyzedChapters}
                onAnalyze={() => void analyzeChapters()}
                onPauseAnalyze={pauseAnalyze}
                onContinue={() => void continueDraft()}
                onRetryAnalyzeNow={retryAnalyzeNow}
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
          </ResizablePanel>
        </ResizablePanelGroup>
      )}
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
  const visibleKeys = (Object.keys(visibility) as PanelKey[]).filter(
    (key) => visibility[key]
  )
  if (visibleKeys.length === 0) {
    return defaultPanelLayout
  }

  const total = visibleKeys.reduce((sum, key) => {
    return sum + Math.max(1, layout[key] || defaultPanelLayout[key])
  }, 0)

  const nextLayout: PanelLayout = {
    chapters: 0,
    editor: 0,
    memory: 0,
  }
  visibleKeys.forEach((key, index) => {
    const used = Object.values(nextLayout).reduce(
      (sum, value) => sum + value,
      0
    )
    nextLayout[key] =
      index === visibleKeys.length - 1
        ? 100 - used
        : Math.round((Math.max(1, layout[key]) / total) * 100)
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
  providerOverrideId: string | undefined,
  agentIds: ChapterAgentKey[] | undefined,
  sceneProviderIds: Record<SceneKey, string>,
  providers: AiProvider[]
) {
  if (providerOverrideId) {
    return (
      getProviderName(
        providers.find((provider) => provider.id === providerOverrideId) ?? {
          id: providerOverrideId,
          name: providerOverrideId,
          apiKey: "",
          baseUrl: "",
          model: "",
          enabled: true,
        }
      ) || providerOverrideId
    )
  }

  const targetAgentIds =
    agentIds && agentIds.length > 0 ? agentIds : chapterAgentKeys
  const providerNames = targetAgentIds
    .map((agentId) => getAgentProviderId(agentId, sceneProviderIds, providers))
    .map((providerId) =>
      providers.find((provider) => provider.id === providerId)
    )
    .filter(Boolean)
    .map((provider) => getProviderName(provider as AiProvider))
  const uniqueProviderNames = Array.from(new Set(providerNames))

  if (uniqueProviderNames.length === 0) {
    return "按当前绑定"
  }

  return uniqueProviderNames.join(" / ")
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
      type: "title" | "delta" | "done"
      title?: string
      content?: string
      draft?: { title: string; content: string }
      note?: string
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
      result?: unknown
      error?: string
      mode?: "chapterAnalyze"
      memory?: Memory
      note?: string
      agents?: Array<{ id: string; label: string; elapsedMs: number }>
    }
  } catch {
    throw new Error(`AI 搜刮流式返回非 JSON：${line.slice(0, 120)}`)
  }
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

  const value = result as Record<string, unknown>
  const parts = [
    getArrayCount(value.outline, "大纲"),
    getArrayCount(value.timeline, "时间线"),
    getArrayCount(value.characters, "角色"),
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

function getProviderName(provider: AiProvider) {
  return provider.name || provider.model || provider.id
}

function getAgentProviderId(
  agentId: ChapterAgentKey,
  sceneProviderIds: Record<SceneKey, string>,
  providers: AiProvider[]
) {
  const providerId = sceneProviderIds[getAgentSceneKey(agentId)]
  return providers.some((provider) => provider.id === providerId)
    ? providerId
    : providers[0]?.id
}

function getErrorRetryProvider(
  agents: AnalysisAgentStatus[],
  sceneProviderIds: Record<SceneKey, string>,
  providers: AiProvider[]
) {
  const failedProviderIds = getFailedAgentIds(agents)
    .map((agentId) => getAgentProviderId(agentId, sceneProviderIds, providers))
    .filter(Boolean)
  const uniqueProviderIds = Array.from(new Set(failedProviderIds))

  if (uniqueProviderIds.length === 1) {
    return {
      providerId: uniqueProviderIds[0],
      useCurrentBindings: false,
    }
  }

  return {
    providerId: providers[0]?.id,
    useCurrentBindings: uniqueProviderIds.length > 1,
  }
}

function getNextAutoRetryProviderId(
  agents: AnalysisAgentStatus[],
  sceneProviderIds: Record<SceneKey, string>,
  providers: AiProvider[],
  currentProviderId?: string
) {
  if (providers.length <= 1) {
    return undefined
  }

  const failedProviderId =
    currentProviderId ??
    getFailedAgentIds(agents)
      .map((agentId) =>
        getAgentProviderId(agentId, sceneProviderIds, providers)
      )
      .find(Boolean)
  const currentIndex = providers.findIndex(
    (provider) => provider.id === failedProviderId
  )
  const nextIndex = currentIndex >= 0 ? currentIndex + 1 : 0

  return providers[nextIndex % providers.length]?.id
}

function getAnalyzeRetryLimit(providers: AiProvider[]) {
  return Math.max(maxAnalyzeRetries, Math.max(0, providers.length - 1))
}

function getFailedAgentIds(agents: AnalysisAgentStatus[]) {
  return agents
    .filter((agent) => agent.status === "error" && isChapterAgentKey(agent.id))
    .map((agent) => agent.id as ChapterAgentKey)
}

function markAgentsRetrying(
  agents: AnalysisAgentStatus[],
  agentIds: ChapterAgentKey[]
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
        }
      : agent
  )
}

function formatAgentResult(agent: AnalysisAgentStatus) {
  if (agent.status === "error") {
    return agent.detail || "执行失败"
  }
  if (!agent.result) {
    return agent.detail || "暂无结果"
  }

  const text = JSON.stringify(agent.result, null, 2)
  return text.length > 900 ? `${text.slice(0, 900)}...` : text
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
  activeTab,
  isChapterSelectDisabled,
  isUploading,
  isDeletingChapters,
  onSelect,
  onSelectionChange,
  onUploadChapters,
  onDeleteChapters,
  onOrderChange,
  onOpenWorkspace,
  onOpenSettings,
}: {
  project: NovelProject
  activeChapterId: string
  selectedChapterIds: string[]
  order: "asc" | "desc"
  activeTab: MainTab
  isChapterSelectDisabled: boolean
  isUploading: boolean
  isDeletingChapters: boolean
  onSelect: (chapterId: string) => void
  onSelectionChange: (chapterIds: string[]) => void
  onUploadChapters: (chapterIds: string[]) => void
  onDeleteChapters: (chapterIds: string[]) => void
  onOrderChange: (order: "asc" | "desc") => void
  onOpenWorkspace: () => void
  onOpenSettings: () => void
}) {
  const [menu, setMenu] = useState<{
    x: number
    y: number
    chapterId: string
  } | null>(null)
  const wordCount = project.chapters.reduce(
    (sum, chapter) => sum + chapter.wordCount,
    0
  )
  const chapters =
    order === "asc" ? project.chapters : [...project.chapters].reverse()
  const selectedIds = new Set(selectedChapterIds)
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
        <Alert>
          <BookOpenIcon />
          <AlertTitle>项目状态</AlertTitle>
          <AlertDescription>
            {project.memory.summary || "等待 AI 搜刮后生成项目记忆。"}
          </AlertDescription>
        </Alert>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="flex items-center justify-between gap-2 border-b p-2">
          <Field orientation="horizontal">
            <FieldTitle>章节</FieldTitle>
            <FieldDescription>
              {order === "asc" ? "正序" : "倒序"}
            </FieldDescription>
          </Field>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onOrderChange(order === "asc" ? "desc" : "asc")}
          >
            {order === "asc" ? (
              <ArrowDownIcon data-icon="inline-start" />
            ) : (
              <ArrowUpIcon data-icon="inline-start" />
            )}
            {order === "asc" ? "倒序" : "正序"}
          </Button>
        </div>
        <div className="flex flex-col gap-1 p-2">
          {chapters.map((chapter) => {
            const isContinuedChapter = chapter.index > sourceChapterCount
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
                <span className="min-w-0 flex-1 truncate text-left">
                  {chapter.title}
                </span>
                <span className="ml-auto flex shrink-0 items-center gap-1 text-muted-foreground">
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

function EditorPanel({
  activeChapter,
}: {
  activeChapter?: NovelProject["chapters"][number]
}) {
  if (!activeChapter) {
    return <section className="h-full" />
  }

  return (
    <section className="h-full">
      <ScrollArea className="h-full">
        <article className="mx-auto flex max-w-3xl flex-col gap-5 p-6">
          <h2 className="text-base font-medium">{activeChapter.title}</h2>
          <p className="text-sm leading-7 whitespace-pre-wrap">
            {activeChapter.content}
          </p>
        </article>
      </ScrollArea>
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
  analysisProgress,
  analysisActivity,
  analysisError,
  canContinue,
  onAnalyze,
  onPauseAnalyze,
  onContinue,
  onRetryAnalyzeNow,
  onCompactMemory,
  providers,
  sceneProviderIds,
  onRetryAgent,
  onSettingsChange,
  onAnalyzeChapter,
  webDAVEnabled,
  syncState,
}: {
  project: NovelProject
  settings: WorkspaceSettings
  isAnalyzing: boolean
  isAnalyzeStopping: boolean
  isCompacting: boolean
  isWriting: boolean
  analysisProgress: { done: number; total: number }
  analysisActivity: AnalysisActivity
  analysisError: AnalysisError | null
  canContinue: boolean
  onAnalyze: () => void
  onPauseAnalyze: () => void
  onContinue: () => void
  onRetryAnalyzeNow: (providerId?: string) => void
  onCompactMemory: () => void
  providers: AiProvider[]
  sceneProviderIds: Record<SceneKey, string>
  onRetryAgent: (agentId: string, providerId?: string) => void
  onSettingsChange: (settings: WorkspaceSettings) => void
  onAnalyzeChapter: (chapterIds: string[]) => void
  webDAVEnabled: boolean
  syncState?: WebDAVSyncState
}) {
  const [openSettingsPanel, setOpenSettingsPanel] = useState<
    "" | "analyze" | "writing" | "prompt" | "upload"
  >("")
  const [showUploadKey, setShowUploadKey] = useState(false)
  const [showFocusCharacters, setShowFocusCharacters] = useState(false)
  const [showAnalyzeChapterSelect, setShowAnalyzeChapterSelect] =
    useState(false)
  const sourceChapters = project.chapters.slice(0, project.sourceChapterCount)
  const analyzedChapterIds = new Set(project.memory.analyzedChapterIds)
  const pendingChapters = sourceChapters.filter(
    (chapter) => !analyzedChapterIds.has(chapter.id)
  )
  const defaultAnalyzeChapterId =
    pendingChapters[0]?.id ?? sourceChapters[0]?.id
  const [analyzeChapterCount, setAnalyzeChapterCount] = useState(1)
  const [selectedAnalyzeChapterIds, setSelectedAnalyzeChapterIds] = useState<
    string[]
  >(() =>
    defaultAnalyzeChapterId
      ? selectChapterRange(sourceChapters, defaultAnalyzeChapterId, 1)
      : []
  )
  const selectedSourceChapterIds = selectedAnalyzeChapterIds.filter((id) =>
    sourceChapters.some((chapter) => chapter.id === id)
  )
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
    selectedSourceChapterIds.length === 0
  const analyzeChapterInputDisabled =
    isWriting || isAnalyzing || isCompacting || sourceChapters.length === 0

  useEffect(() => {
    setSelectedAnalyzeChapterIds(
      defaultAnalyzeChapterId
        ? selectChapterRange(
            sourceChapters,
            defaultAnalyzeChapterId,
            analyzeChapterCount
          )
        : []
    )
  }, [defaultAnalyzeChapterId, project.id])

  function updateAnalyzeChapterCount(value: number) {
    const anchorId = selectedSourceChapterIds[0] ?? defaultAnalyzeChapterId
    const anchorIndex = sourceChapters.findIndex(
      (chapter) => chapter.id === anchorId
    )
    const maxCount =
      anchorIndex >= 0
        ? sourceChapters.length - anchorIndex
        : sourceChapters.length
    const nextCount = Math.max(1, Math.min(value || 1, Math.max(1, maxCount)))

    setAnalyzeChapterCount(nextCount)
    setSelectedAnalyzeChapterIds(
      anchorId ? selectChapterRange(sourceChapters, anchorId, nextCount) : []
    )
  }

  function pickAnalyzeChapter(chapterId: string) {
    const anchorIndex = sourceChapters.findIndex(
      (chapter) => chapter.id === chapterId
    )
    const maxCount =
      anchorIndex >= 0
        ? sourceChapters.length - anchorIndex
        : analyzeChapterCount
    const nextCount = Math.max(
      1,
      Math.min(analyzeChapterCount, Math.max(1, maxCount))
    )

    setAnalyzeChapterCount(nextCount)
    setSelectedAnalyzeChapterIds(
      selectChapterRange(sourceChapters, chapterId, nextCount)
    )
  }

  function updateSelectedAnalyzeChapters(chapterIds: string[]) {
    setSelectedAnalyzeChapterIds(chapterIds)
    setAnalyzeChapterCount(chapterIds.length || 1)
  }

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
              disabled={isWriting || isCompacting || !canContinue}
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
            <ChapterAnalyzeSelect
              chapters={sourceChapters}
              analyzedChapterIds={analyzedChapterIds}
              selectedIds={selectedSourceChapterIds}
              open={showAnalyzeChapterSelect}
              disabled={analyzeChapterInputDisabled}
              onOpenChange={setShowAnalyzeChapterSelect}
              onChange={updateSelectedAnalyzeChapters}
              onPickChapter={pickAnalyzeChapter}
            />
            <div
              className={cn(
                "inline-flex h-8 shrink-0 items-center overflow-hidden rounded-lg border bg-background text-sm font-medium shadow-xs transition-colors [&_svg]:size-4 [&_svg]:shrink-0",
                analyzeChapterDisabled
                  ? "cursor-not-allowed opacity-50"
                  : "hover:bg-accent hover:text-accent-foreground"
              )}
            >
              <button
                type="button"
                className="flex h-full items-center gap-1.5 px-3 disabled:cursor-not-allowed"
                disabled={analyzeChapterDisabled}
                onClick={() => onAnalyzeChapter(selectedSourceChapterIds)}
              >
                <BotIcon data-icon="inline-start" />
                搜刮
              </button>
              <Input
                aria-label="搜刮章节数"
                className="h-6 w-9 rounded-none border-x border-y-0 px-1 text-center shadow-none focus-visible:ring-1"
                type="number"
                min={1}
                max={Math.max(1, sourceChapters.length)}
                value={analyzeChapterCount}
                disabled={analyzeChapterInputDisabled}
                onChange={(event) =>
                  updateAnalyzeChapterCount(Number(event.target.value) || 1)
                }
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !analyzeChapterDisabled) {
                    onAnalyzeChapter(selectedSourceChapterIds)
                  }
                }}
              />
              <button
                type="button"
                className="h-full px-3 disabled:cursor-not-allowed"
                disabled={analyzeChapterDisabled}
                onClick={() => onAnalyzeChapter(selectedSourceChapterIds)}
              >
                章
              </button>
            </div>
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
                  <CardDescription>
                    自动搜刮每次处理 {effectiveAnalyzeBatchCount} 章，每{" "}
                    {settings.memoryCompactChapterInterval} 章梳理记忆，失败后{" "}
                    {effectiveAnalyzeRetryDelaySeconds} 秒重试。
                  </CardDescription>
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
                  <CardDescription>
                    当前 {effectiveTargetWords.toLocaleString()} 字 / 最近{" "}
                    {effectiveRecentChapterCount} 章 / 续写{" "}
                    {effectiveContinueChapterCount} 章
                  </CardDescription>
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
                  <CardDescription>
                    当前工作目录会覆盖全局提示词。
                  </CardDescription>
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
                  <CardDescription>章节上传接口和 X-Api-Key。</CardDescription>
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
              progress={analysisProgress}
              activity={analysisActivity}
              error={analysisError}
              pendingCount={pendingChapters.length}
              onRetryNow={onRetryAnalyzeNow}
              providers={providers}
              sceneProviderIds={sceneProviderIds}
              onRetryAgent={onRetryAgent}
              webDAVEnabled={webDAVEnabled}
              syncState={syncState}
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
  progress,
  activity,
  error,
  pendingCount,
  onRetryNow,
  providers,
  sceneProviderIds,
  onRetryAgent,
  webDAVEnabled,
  syncState,
}: {
  project: NovelProject
  isAnalyzing: boolean
  isAnalyzeStopping: boolean
  isCompacting: boolean
  isWriting: boolean
  progress: { done: number; total: number }
  activity: AnalysisActivity
  error: AnalysisError | null
  pendingCount: number
  onRetryNow: (providerId?: string) => void
  providers: AiProvider[]
  sceneProviderIds: Record<SceneKey, string>
  onRetryAgent: (agentId: string, providerId?: string) => void
  webDAVEnabled: boolean
  syncState?: WebDAVSyncState
}) {
  const [now, setNow] = useState(Date.now())
  const active =
    isAnalyzing ||
    isCompacting ||
    isWriting ||
    activity.status === "stopping" ||
    Boolean(error?.nextRetryAt)
  const percent = progress.total
    ? Math.round((progress.done / progress.total) * 100)
    : 0
  const statusLabel = isWriting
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
  const retrySeconds =
    error?.nextRetryAt && error.nextRetryAt > now
      ? Math.ceil((error.nextRetryAt - now) / 1000)
      : 0
  const averageTokens = activity.runStats.count
    ? Math.round(activity.runStats.totalTokens / activity.runStats.count)
    : 0
  const averageMs = activity.runStats.count
    ? Math.round(activity.runStats.totalMs / activity.runStats.count)
    : 0
  const errorRetryProvider = getErrorRetryProvider(
    activity.agents,
    sceneProviderIds,
    providers
  )

  useEffect(() => {
    if (!active) {
      return
    }

    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [active])

  return (
    <Card className="min-h-72">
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
          />

          <AnalysisErrorPanel
            error={error}
            retrySeconds={retrySeconds}
            providers={providers}
            defaultProviderId={errorRetryProvider.providerId}
            useCurrentBindings={errorRetryProvider.useCurrentBindings}
            onRetryNow={onRetryNow}
          />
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

function ChapterAnalyzeSelect({
  chapters,
  analyzedChapterIds,
  selectedIds,
  open,
  disabled,
  onOpenChange,
  onChange,
  onPickChapter,
}: {
  chapters: NovelProject["chapters"]
  analyzedChapterIds: Set<string>
  selectedIds: string[]
  open: boolean
  disabled: boolean
  onOpenChange: (open: boolean) => void
  onChange: (chapterIds: string[]) => void
  onPickChapter: (chapterId: string) => void
}) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const selectedItemRef = useRef<HTMLButtonElement | null>(null)
  const [panelStyle, setPanelStyle] = useState({
    left: 0,
    top: 0,
    width: 320,
    maxHeight: 360,
  })
  const selectedSet = new Set(selectedIds)
  const selectedChapters = chapters.filter((chapter) =>
    selectedSet.has(chapter.id)
  )
  const firstSelectedChapterId = selectedChapters[0]?.id
  const pendingIds = chapters
    .filter((chapter) => !analyzedChapterIds.has(chapter.id))
    .map((chapter) => chapter.id)

  useCloseOnOutsideClick(open, rootRef, () => onOpenChange(false))

  useEffect(() => {
    if (!open) {
      return
    }

    function updatePanelRect() {
      const rect = buttonRef.current?.getBoundingClientRect()
      if (!rect) {
        return
      }

      const gap = 8
      const viewportPadding = 12
      const minWidth = Math.max(320, rect.width)
      const width = Math.min(minWidth, window.innerWidth - viewportPadding * 2)
      const left = Math.min(
        Math.max(viewportPadding, rect.left),
        window.innerWidth - width - viewportPadding
      )
      const below = window.innerHeight - rect.bottom - gap - viewportPadding
      const above = rect.top - gap - viewportPadding
      const openUp = below < 320 && above > below
      const availableHeight = openUp ? above : below
      const maxHeight = Math.min(360, Math.max(120, availableHeight - 104))
      const panelHeight = maxHeight + 104

      setPanelStyle({
        left,
        top: openUp
          ? Math.max(viewportPadding, rect.top - gap - panelHeight)
          : rect.bottom + gap,
        width,
        maxHeight,
      })
    }

    updatePanelRect()
    window.addEventListener("resize", updatePanelRect)
    window.addEventListener("scroll", updatePanelRect, true)

    return () => {
      window.removeEventListener("resize", updatePanelRect)
      window.removeEventListener("scroll", updatePanelRect, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) {
      return
    }

    window.requestAnimationFrame(() => {
      selectedItemRef.current?.scrollIntoView({
        block: "center",
      })
    })
  }, [open, selectedIds.join("|")])

  useEffect(() => {
    if (disabled && open) {
      onOpenChange(false)
    }
  }, [disabled, onOpenChange, open])

  return (
    <div ref={rootRef} className="relative shrink-0">
      <Button
        ref={buttonRef}
        type="button"
        variant="outline"
        className="h-8 w-[6.5rem] justify-between bg-background"
        disabled={disabled}
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
      >
        <span className="min-w-0 text-sm whitespace-nowrap">
          {selectedChapters[0]
            ? `第 ${selectedChapters[0].index} 章`
            : "选章节"}
        </span>
        {open ? (
          <ChevronDownIcon data-icon="inline-end" />
        ) : (
          <ChevronRightIcon data-icon="inline-end" />
        )}
      </Button>
      {open ? (
        <div
          className="fixed z-50 overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-xl"
          style={{
            left: panelStyle.left,
            top: panelStyle.top,
            width: panelStyle.width,
          }}
        >
          <div className="border-b p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">选择搜刮章节</div>
                <div className="truncate text-xs text-muted-foreground">
                  已搜刮灰色显示，当前选中高亮
                </div>
              </div>
              <Badge variant="secondary">
                {selectedChapters.length || 0} 章
              </Badge>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 border-b p-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onChange(pendingIds)}
            >
              未搜刮
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onChange(chapters.map((chapter) => chapter.id))}
            >
              全选
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onChange([])}
            >
              清空
            </Button>
          </div>
          <ScrollArea
            className="overflow-hidden"
            style={{ height: panelStyle.maxHeight }}
          >
            <div ref={listRef} className="flex flex-col gap-1 p-2">
              {chapters.map((chapter) => {
                const analyzed = analyzedChapterIds.has(chapter.id)
                const selected = selectedSet.has(chapter.id)

                return (
                  <button
                    key={chapter.id}
                    ref={
                      chapter.id === firstSelectedChapterId
                        ? selectedItemRef
                        : undefined
                    }
                    type="button"
                    className={cn(
                      "flex min-h-10 items-center gap-2 rounded-md border px-2.5 py-2 text-left text-sm transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
                      analyzed
                        ? "border-transparent text-muted-foreground"
                        : "border-transparent text-foreground",
                      selected
                        ? "border-primary/50 bg-primary/10 text-foreground shadow-sm"
                        : ""
                    )}
                    onClick={() => onPickChapter(chapter.id)}
                  >
                    <span
                      className={cn(
                        "flex size-5 shrink-0 items-center justify-center rounded-full border",
                        selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-muted-foreground/30"
                      )}
                    >
                      {selected ? (
                        <CheckCircle2Icon className="size-3.5" />
                      ) : null}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      第 {chapter.index} 章
                    </span>
                    <Badge variant={analyzed ? "outline" : "secondary"}>
                      {analyzed ? "已搜刮" : "未搜刮"}
                    </Badge>
                  </button>
                )
              })}
            </div>
          </ScrollArea>
        </div>
      ) : null}
    </div>
  )
}

function selectChapterRange(
  chapters: NovelProject["chapters"],
  anchorId: string,
  count: number
) {
  const startIndex = chapters.findIndex((chapter) => chapter.id === anchorId)
  if (startIndex < 0) {
    return []
  }

  return chapters
    .slice(startIndex, startIndex + Math.max(1, count))
    .map((chapter) => chapter.id)
}

function formatChapterPreview(chapters: NovelProject["chapters"]) {
  const preview = chapters
    .slice(0, 3)
    .map((chapter) => `第 ${chapter.index} 章`)
    .join("、")

  return chapters.length > 3 ? `${preview} ...` : preview
}

function AnalysisErrorPanel({
  error,
  retrySeconds,
  providers,
  defaultProviderId,
  useCurrentBindings,
  onRetryNow,
}: {
  error: AnalysisError | null
  retrySeconds: number
  providers: AiProvider[]
  defaultProviderId?: string
  useCurrentBindings: boolean
  onRetryNow: (providerId?: string) => void
}) {
  const defaultValue: RetryProviderValue =
    useCurrentBindings && providers.length > 1
      ? currentSceneProviderValue
      : (defaultProviderId ?? providers[0]?.id ?? currentSceneProviderValue)
  const [selectedProviderId, setSelectedProviderId] =
    useState<RetryProviderValue>(defaultValue)

  useEffect(() => {
    setSelectedProviderId(defaultValue)
  }, [defaultValue, error?.chapterLabel, error?.retryCount])

  if (!error) {
    return null
  }

  const retryProviderId =
    selectedProviderId === currentSceneProviderValue
      ? undefined
      : selectedProviderId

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
        {!error.skipped ? (
          <span className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {retrySeconds > 0
                ? `${retrySeconds} 秒后自动重试`
                : "正在准备重试"}
              {error.autoRetryProviderName
                ? ` · 自动使用 ${error.autoRetryProviderName}`
                : ""}
            </span>
            <span className="flex items-center gap-2">
              {providers.length > 1 ? (
                <Select
                  value={selectedProviderId}
                  onValueChange={(providerId) => {
                    if (typeof providerId === "string") {
                      setSelectedProviderId(providerId)
                    }
                  }}
                >
                  <SelectTrigger size="sm" className="w-40">
                    <SelectValue placeholder="选择模型" />
                  </SelectTrigger>
                  <SelectContent
                    side="top"
                    align="end"
                    className="max-w-80 min-w-56"
                  >
                    <SelectGroup>
                      {useCurrentBindings ? (
                        <SelectItem value={currentSceneProviderValue}>
                          按当前绑定
                        </SelectItem>
                      ) : null}
                      {providers.map((provider) => (
                        <SelectItem key={provider.id} value={provider.id}>
                          {getProviderName(provider)}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                onClick={() => onRetryNow(retryProviderId)}
              >
                <BotIcon data-icon="inline-start" />
                立即重试
              </Button>
            </span>
          </span>
        ) : null}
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
  const rootRef = useRef<HTMLDivElement | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const stats = getChapterRunStats(chapters)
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
            <MetricItem label="成功" value={String(stats.done)} />
            <MetricItem label="失败" value={String(stats.failed)} />
            <MetricItem label="运行" value={String(stats.running)} />
            <MetricItem label="梳理" value={String(compactions.length)} />
            <MetricItem label="总数" value={String(stats.total)} />
          </div>
          <ScrollArea className="max-h-96">
            <div className="flex flex-col gap-2 pr-2">
              {compactions.length > 0 ? (
                <div className="rounded-md border bg-background">
                  <div className="border-b px-2 py-1.5 text-xs font-medium">
                    记忆梳理
                  </div>
                  <div className="flex flex-col gap-1 px-2 py-2">
                    {compactions.map((compact, index) => (
                      <div
                        key={compact.id}
                        className="rounded-md bg-muted/50 p-2 text-xs leading-5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">
                            第 {index + 1} 次 ·{" "}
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
              {chapters.map((chapter) => {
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
                        {chapter.attempts.map((attempt, index) => (
                          <div
                            key={attempt.id}
                            className="rounded-md bg-muted/50 p-2 text-xs leading-5"
                          >
                            <span className="flex items-center justify-between gap-2">
                              <span className="font-medium">
                                第 {index + 1} 次 · {attempt.providerLabel}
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
  now,
  providers,
  sceneProviderIds,
  onRetryAgent,
  syncEnabled,
  syncWaiting,
  syncState,
}: {
  agents: AnalysisAgentStatus[]
  now: number
  providers: AiProvider[]
  sceneProviderIds: Record<SceneKey, string>
  onRetryAgent: (agentId: string, providerId?: string) => void
  syncEnabled: boolean
  syncWaiting: boolean
  syncState?: WebDAVSyncState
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
        const chapterAgentId =
          running && isChapterAgentKey(agent.id) ? agent.id : undefined
        const workingProvider = chapterAgentId
          ? providers.find(
              (provider) =>
                provider.id ===
                getAgentProviderId(chapterAgentId, sceneProviderIds, providers)
            )
          : undefined
        const workingModelName =
          workingProvider?.model ||
          (workingProvider ? getProviderName(workingProvider) : "")
        const workingText = workingModelName
          ? `${workingModelName} 模型工作中...`
          : "AI 模型工作中..."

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
                    running ? "sm:hidden" : ""
                  )}
                >
                  {running ? workingText : agent.detail || agent.description}
                </div>
              </div>
              {running ? (
                <div className="pointer-events-none absolute inset-x-24 top-1/2 hidden -translate-y-1/2 items-center justify-center gap-1 text-xs text-muted-foreground sm:flex">
                  <Loader2Icon className="size-3 shrink-0 motion-safe:animate-spin" />
                  <span className="truncate">{workingText}</span>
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
                    >
                      {getAgentStatusLabel(agent.status)} · {elapsed}
                    </Badge>
                  </button>
                  {agent.status !== "running" &&
                  openResultAgentId === agent.id ? (
                    <span className="absolute right-0 bottom-full z-50 mb-2 max-h-72 w-72 overflow-y-auto rounded-md border bg-popover p-3 text-left text-xs leading-5 whitespace-pre-wrap text-popover-foreground shadow-lg">
                      {formatAgentResult(agent)}
                    </span>
                  ) : null}
                </span>
                {agent.status === "error" && isChapterAgentKey(agent.id) ? (
                  <AgentRetryControl
                    agentId={agent.id}
                    providers={providers}
                    defaultProviderId={getAgentProviderId(
                      agent.id,
                      sceneProviderIds,
                      providers
                    )}
                    onRetryAgent={onRetryAgent}
                  />
                ) : null}
              </div>
            </div>
            {running ? (
              <div className="h-1 overflow-hidden bg-muted">
                <div className="h-full w-1/2 bg-primary motion-safe:animate-pulse" />
              </div>
            ) : null}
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
  providers,
  defaultProviderId,
  onRetryAgent,
}: {
  agentId: string
  providers: AiProvider[]
  defaultProviderId?: string
  onRetryAgent: (agentId: string, providerId?: string) => void
}) {
  const [selectedProviderId, setSelectedProviderId] = useState(
    defaultProviderId ?? providers[0]?.id ?? ""
  )

  useEffect(() => {
    setSelectedProviderId(defaultProviderId ?? providers[0]?.id ?? "")
  }, [defaultProviderId, providers])

  if (providers.length <= 1) {
    return (
      <Button variant="outline" size="sm" onClick={() => onRetryAgent(agentId)}>
        <BotIcon data-icon="inline-start" />
        重试
      </Button>
    )
  }

  return (
    <span className="flex items-center gap-2">
      <Select
        value={selectedProviderId}
        onValueChange={(providerId) => {
          if (typeof providerId === "string") {
            setSelectedProviderId(providerId)
          }
        }}
      >
        <SelectTrigger size="sm" className="w-40">
          <SelectValue placeholder="选择模型" />
        </SelectTrigger>
        <SelectContent side="top" align="end" className="max-w-80 min-w-56">
          <SelectGroup>
            {providers.map((provider) => (
              <SelectItem key={provider.id} value={provider.id}>
                {getProviderName(provider)}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <Button
        variant="outline"
        size="sm"
        onClick={() => onRetryAgent(agentId, selectedProviderId)}
      >
        <BotIcon data-icon="inline-start" />
        重试
      </Button>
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
            <ScrollArea className="max-h-52">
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
  return (
    <aside className="grid h-full grid-rows-[auto_minmax(0,1fr)]">
      <div className="border-b p-4">
        <h2 className="truncate text-sm font-medium">{title}</h2>
        <p className="truncate text-xs text-muted-foreground">{description}</p>
      </div>
      <div className="min-h-0 p-4">
        <MemoryList
          items={items}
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
    <div className="grid h-full min-h-0 grid-cols-[minmax(180px,0.85fr)_minmax(220px,1fr)] overflow-hidden rounded-lg border">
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
      <div className="min-h-0 p-3">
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
        <div className="grid min-h-0 grid-cols-[minmax(180px,0.8fr)_minmax(220px,1fr)]">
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
                      <div className="min-w-0">
                        <CardTitle className="truncate text-sm">
                          {character.name}
                        </CardTitle>
                        <CardDescription className="truncate">
                          {character.role || "角色"}
                        </CardDescription>
                      </div>
                      {character.disabled ? (
                        <Badge variant="outline" className="ml-auto">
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
                <EditableDescription
                  value={character.role}
                  placeholder="角色"
                  onSave={(value) => updateText("role", value)}
                />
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
  settingsTab,
  isSaving,
  onTabChange,
  onChange,
  onWebDAVSyncChange,
  onSave,
}: {
  settings: AppSettings
  settingsTab: SettingsTab
  isSaving: boolean
  onTabChange: (tab: SettingsTab) => void
  onChange: (settings: AppSettings) => void
  onWebDAVSyncChange: (syncState: WebDAVSyncState) => void
  onSave: () => void
}) {
  const [editingProviderId, setEditingProviderId] = useState(
    settings.providers[0]?.id ?? ""
  )
  const [showProviderKey, setShowProviderKey] = useState(false)
  const [testingProviderId, setTestingProviderId] = useState("")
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
  }

  async function testProvider(provider: AiProvider) {
    if (testingProviderId) {
      return
    }

    setTestingProviderId(provider.id)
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

      if (response.ok && data?.success) {
        toast.success(data.message || "模型可用")
      } else {
        if (data?.rawResponse) {
          console.error("[HandyNovel] 模型测试原始响应：", data.rawResponse)
        }
        const message = getProviderTestErrorMessage(data)
        if (provider.enabled) {
          updateProvider(provider.id, { enabled: false })
          toast.error(`${message}，已关闭该模型`)
        } else {
          toast.error(message)
        }
      }
    } catch {
      if (provider.enabled) {
        updateProvider(provider.id, { enabled: false })
        toast.error("模型测试请求失败，已关闭该模型")
      } else {
        toast.error("模型测试请求失败")
      }
    } finally {
      setTestingProviderId("")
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
          <div className="mt-auto border-t p-2">
            <Button className="w-full" disabled={isSaving} onClick={onSave}>
              {isSaving ? (
                <Loader2Icon data-icon="inline-start" />
              ) : (
                <CheckCircle2Icon data-icon="inline-start" />
              )}
              {isSaving ? "自动保存中" : "已自动保存"}
            </Button>
          </div>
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
                    return (
                      <div
                        key={item.id}
                        className={cn(
                          "flex items-center gap-2 rounded-md border p-4",
                          active ? "bg-secondary" : "bg-background"
                        )}
                      >
                        <Button
                          variant="ghost"
                          className="h-auto flex-1 items-start justify-start p-0 whitespace-normal"
                          onClick={() => setEditingProviderId(item.id)}
                        >
                          <span className="flex min-w-0 flex-1 items-start gap-3">
                            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-muted text-sm font-medium">
                              {item.name.trim().slice(0, 1) || "模"}
                            </span>
                            <span className="flex min-w-0 flex-col items-start gap-1">
                              <span className="text-left text-sm leading-5 font-medium break-all whitespace-normal">
                                {item.name || "未命名模型"}
                              </span>
                              <span className="text-left text-xs leading-5 break-all whitespace-normal text-muted-foreground">
                                {item.baseUrl || "未配置 Base URL"}
                              </span>
                            </span>
                          </span>
                          <span className="flex max-w-56 shrink-0 items-start gap-2">
                            <span className="rounded-4xl border border-border px-2 py-0.5 text-left text-xs leading-5 font-medium break-all whitespace-normal text-foreground">
                              {item.model}
                            </span>
                            {active ? (
                              <CheckCircle2Icon data-icon="inline-end" />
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
                      disabled={!provider || Boolean(testingProviderId)}
                      onClick={() => provider && void testProvider(provider)}
                    >
                      {provider && testingProviderId === provider.id ? (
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
                      应用全场景
                    </Button>
                    <Button
                      variant="destructive"
                      disabled={
                        !provider ||
                        settings.providers.length <= 1 ||
                        testingProviderId === provider?.id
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
                  <CardDescription>不同功能可以使用不同模型。</CardDescription>
                </CardHeader>
                <CardContent>
                  <FieldGroup>
                    {modelSceneOptions.map((scene) => (
                      <SceneSelect
                        key={scene.key}
                        label={scene.label}
                        description={scene.description}
                        value={settings.sceneProviderIds[scene.key]}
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
                  <CardDescription>系统级默认提示词。</CardDescription>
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
                  <CardDescription>系统级默认搜刮参数。</CardDescription>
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
                  <CardDescription>系统级默认续写参数。</CardDescription>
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
  providers,
  onChange,
}: {
  label: string
  description?: string
  value: string
  providers: AiProvider[]
  onChange: (value: string) => void
}) {
  const selectedProvider = providers.find((provider) => provider.id === value)

  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      {description ? <FieldDescription>{description}</FieldDescription> : null}
      <Select
        value={value}
        onValueChange={(next) => {
          if (next) {
            onChange(next)
          }
        }}
      >
        <SelectTrigger className="w-full">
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
  return (
    <FieldGroup>
      {promptOptions.map((prompt) => (
        <Field key={prompt.key}>
          <FieldLabel htmlFor={`${idPrefix}-${prompt.key}-prompt`}>
            {prompt.label}
          </FieldLabel>
          <FieldDescription>{prompt.description}</FieldDescription>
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
        </Field>
      ))}
    </FieldGroup>
  )
}
