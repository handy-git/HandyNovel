"use client"

import { saveAs } from "file-saver"
import {
  BookOpenIcon,
  BotIcon,
  ArrowLeftIcon,
  ArrowDownIcon,
  ArrowUpIcon,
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
  SettingsIcon,
  SparklesIcon,
  SquareSplitVerticalIcon,
  UploadIcon,
  UserIcon,
} from "lucide-react"
import Image from "next/image"
import { useEffect, useMemo, useRef, useState } from "react"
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
  type NovelProject,
  type ProjectAiOverrides,
} from "@/lib/novel"
import { useNovelStore } from "@/lib/novel-store"
import type { AiProvider, AppSettings } from "@/lib/app-settings"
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

type ProjectSummary = {
  id: string
  name: string
  sourceName: string
  workspacePath: string
  chapterCount: number
  updatedAt: string
}

type AiResponse = {
  mode: "chapterAnalyze" | "continue"
  memory?: Memory
  draft?: { title: string; content: string }
  note?: string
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
  | "worldbuilding"
  | "constraints"
  | "settings"
type SettingsTab = "models" | "scenes" | "prompts" | "writing"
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
  startedAt: number
  chapterStartedAt: number
  inputTokens: number
  outputTokens: number
  lastHighlights: string[]
  logName: string
}

const defaultPanelLayout: PanelLayout = {
  chapters: 20,
  editor: 40,
  memory: 40,
}

const panelLayoutStorageKey = "handy-novel-panel-layout"
const panelVisibilityStorageKey = "handy-novel-panel-visibility"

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
    { value: "unresolved", label: "伏笔金手指", compact: false },
    { value: "worldbuilding", label: "世界观", compact: false },
    { value: "constraints", label: "约束", compact: false },
  ]

const defaultSettings: AppSettings = {
  providers: [
    {
      id: "默认模型",
      name: "默认 OpenAI",
      apiKey: "",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
    },
  ],
  sceneProviderIds: {
    chapterAnalyze: "默认模型",
    continue: "默认模型",
  },
  prompts: {
    chapterAnalyze:
      "逐章分析当前章节，只保留能长期影响续写的核心信息。更新大纲、角色、金手指、伏笔、世界观、限制条件。输出 JSON，不要解释。",
    continue:
      "根据项目沉淀设定和最近章节续写下一章。保持当前项目风格，承接伏笔与角色状态，不突然引入未铺垫设定。",
  },
  recentChapterCount: 3,
  targetWords: 3000,
  continueChapterCount: 1,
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
  const [chapterOrder, setChapterOrder] = useState<"asc" | "desc">("asc")
  const [settings, setSettings] = useState<AppSettings>(defaultSettings)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [isAnalyzeStopping, setIsAnalyzeStopping] = useState(false)
  const [analysisProgress, setAnalysisProgress] = useState({
    done: 0,
    total: 0,
  })
  const [analysisActivity, setAnalysisActivity] = useState<AnalysisActivity>({
    status: "idle",
    currentTitle: "",
    startedAt: 0,
    chapterStartedAt: 0,
    inputTokens: 0,
    outputTokens: 0,
    lastHighlights: [],
    logName: "",
  })
  const shouldStopAnalyzeRef = useRef(false)
  const [isWriting, setIsWriting] = useState(false)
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
  const effectiveTargetWords =
    project?.aiOverrides?.targetWords ?? settings.targetWords
  const effectiveRecentChapterCount =
    project?.aiOverrides?.recentChapterCount ?? settings.recentChapterCount
  const effectiveContinueChapterCount =
    project?.aiOverrides?.continueChapterCount ??
    settings.continueChapterCount ??
    1
  const effectiveContinuePrompt =
    project?.aiOverrides?.continuePrompt || settings.prompts.continue

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDesktopApi(window.novelDesktop)
    }, 0)
    void loadWorkspaceState()
    void loadSettings()

    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    const savedVisibility = readPanelVisibility()
    const savedLayout = readSavedPanelLayout()
    const nextLayout = savedLayout ?? defaultPanelLayout
    const nextVisibility = savedVisibility ?? defaultPanelVisibility

    setPanelLayout(nextLayout)
    setPanelVisibility(nextVisibility)
    window.requestAnimationFrame(() => {
      applyPanelLayout(normalizePanelLayout(nextLayout, nextVisibility))
    })
  }, [])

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
        body: JSON.stringify({
          txtPath,
          targetWords: settings.targetWords,
          recentChapterCount: settings.recentChapterCount,
        }),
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
      setSettings(data)
      if (showToast) {
        toast.success("设置已保存到全局配置")
      }
    } catch {
      toast.error("设置保存失败")
    } finally {
      setIsSavingSettings(false)
    }
  }

  async function analyzeChapters(chapterId?: string) {
    if (!project || isAnalyzing) {
      return
    }

    const sourceChapters = project.chapters.slice(0, project.sourceChapterCount)
    const pending = chapterId
      ? sourceChapters.filter((chapter) => chapter.id === chapterId)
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
    setAnalysisActivity({
      status: "running",
      currentTitle: pending[0]?.title ?? "",
      startedAt: Date.now(),
      chapterStartedAt: Date.now(),
      inputTokens: 0,
      outputTokens: 0,
      lastHighlights: [],
      logName: "",
    })
    let current = project

    try {
      for (const [index, chapter] of pending.entries()) {
        current = await analyzeChapterAndSave(current, chapter)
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
      if (!shouldStopAnalyzeRef.current) {
        setAnalysisActivity((activity) => ({ ...activity, status: "done" }))
        toast.success("逐章搜刮完成")
      }
    } catch {
      setAnalysisActivity((activity) => ({ ...activity, status: "done" }))
      toast.error("逐章搜刮中断，已保留已完成章节")
    } finally {
      setIsAnalyzing(false)
      setIsAnalyzeStopping(false)
      shouldStopAnalyzeRef.current = false
    }
  }

  async function analyzeChapterAndSave(
    current: NovelProject,
    chapter: NovelProject["chapters"][number]
  ) {
    const requestPayload = {
      mode: "chapterAnalyze",
      project: {
        id: current.id,
        name: current.name,
        memory: current.memory,
        chapter,
      },
    }
    setAnalysisActivity((activity) => ({
      ...activity,
      status: shouldStopAnalyzeRef.current ? "stopping" : "running",
      currentTitle: chapter.title,
      chapterStartedAt: Date.now(),
      inputTokens: activity.inputTokens + estimateTokens(requestPayload),
      logName: `${chapter.id}.json`,
    }))

    const response = await fetch("/api/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestPayload),
    })
    const data = (await response.json()) as AiResponse
    setAnalysisActivity((activity) => ({
      ...activity,
      outputTokens: activity.outputTokens + estimateTokens(data),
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

    return saveProject({ ...current, memory }, false)
  }

  function pauseAnalyze() {
    if (!isAnalyzing) {
      return
    }
    const nextStopping = !shouldStopAnalyzeRef.current
    shouldStopAnalyzeRef.current = nextStopping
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
      startedAt: Date.now(),
      chapterStartedAt: Date.now(),
      inputTokens: 0,
      outputTokens: 0,
      lastHighlights: [],
      logName: "",
    })
    let current = project

    try {
      for (let index = 0; index < total; index += 1) {
        const written = await writeNextChapter(current, index + 1, total)
        const saved = await saveProject(written.project, false)
        const writtenChapter =
          saved.chapters.find((chapter) => chapter.id === written.chapterId) ??
          saved.chapters.at(-1)

        if (!writtenChapter) {
          throw new Error("missing written chapter")
        }

        setAnalysisActivity((activity) => ({
          ...activity,
          status: "running",
          currentTitle: `搜刮：${writtenChapter.title}`,
          chapterStartedAt: Date.now(),
          lastHighlights: [],
          logName: `${writtenChapter.id}.json`,
        }))
        current = await analyzeChapterAndSave(saved, writtenChapter)
        setProject(current)
        setAnalysisProgress({ done: index + 1, total })
      }

      setAnalysisActivity((activity) => ({ ...activity, status: "done" }))
      toast.success(`已续写并沉淀 ${total} 章`)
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
      chapterStartedAt: Date.now(),
      lastHighlights: [],
      logName: "",
    }))

    function syncWritingProject(next: NovelProject) {
      writingProject = next
      setProject(writingProject)
    }

    try {
      const requestPayload = {
        mode: "continue",
        stream: true,
        project: {
          name: current.name,
          targetWords: effectiveTargetWords,
          recentChapterCount: effectiveRecentChapterCount,
          continuePrompt: effectiveContinuePrompt,
          memory: current.memory,
          recentChapters: current.chapters.slice(-effectiveRecentChapterCount),
          currentDraft: {
            title: writingChapter.title,
            content: "",
          },
        },
      }
      setAnalysisActivity((activity) => ({
        ...activity,
        inputTokens: activity.inputTokens + estimateTokens(requestPayload),
      }))

      const response = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestPayload),
      })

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
          const event = JSON.parse(line) as {
            type: "title" | "delta" | "done"
            title?: string
            content?: string
            draft?: { title: string; content: string }
            note?: string
          }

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
            setAnalysisActivity((activity) => ({
              ...activity,
              outputTokens:
                activity.outputTokens + estimateTokens(event.content),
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
              setAnalysisActivity((activity) => ({
                ...activity,
                outputTokens:
                  activity.outputTokens + estimateTokens(event.draft?.content),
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
    if (!nextExpanded && !["ai", "characters"].includes(mainTab)) {
      setMainTab("ai")
    }
  }

  function updateSettings(next: AppSettings) {
    setSettings(next)
    saveSettingsLater(next)
  }

  function updateAndQueueSave(patch: Partial<NovelProject>) {
    if (!project) {
      return
    }
    const next = { ...project, ...patch, updatedAt: new Date().toISOString() }
    updateProject(patch)
    saveDraftLater(next)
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
    savePanelVisibility(nextVisibility)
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
            <Button variant="outline" onClick={() => setMainTab("settings")}>
              <SettingsIcon data-icon="inline-start" />
              设置
            </Button>
            <Button variant="outline" onClick={exportTxt}>
              <DownloadIcon data-icon="inline-start" />
              导出
            </Button>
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
              order={chapterOrder}
              activeTab={mainTab}
              isChapterSelectDisabled={isWriting}
              onSelect={selectChapter}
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
                settings={settings}
                isAnalyzing={isAnalyzing}
                isAnalyzeStopping={isAnalyzeStopping}
                isWriting={isWriting}
                analysisProgress={analysisProgress}
                analysisActivity={analysisActivity}
                canContinue={hasAnalyzedChapters}
                onAnalyze={() => void analyzeChapters()}
                onPauseAnalyze={pauseAnalyze}
                onContinue={() => void continueDraft()}
                onProjectOverridesChange={(aiOverrides) =>
                  updateAndQueueSave({ aiOverrides })
                }
                onAnalyzeChapter={(chapterId) =>
                  void analyzeChapters(chapterId)
                }
              />
            ) : null}
            {mainTab === "characters" ? (
              <CharacterPanel
                characters={project!.memory.characters}
                selectedCharacter={selectedCharacter}
                onSelect={setSelectedCharacterId}
              />
            ) : null}
            {mainTab === "outline" ? (
              <MemorySectionPanel
                title="大纲"
                description="长期有效的主线、阶段目标与剧情节点"
                items={project!.memory.outline}
              />
            ) : null}
            {mainTab === "style" ? (
              <MemorySectionPanel
                title="风格"
                description="叙事节奏、语言习惯、视角与文本特征"
                items={project!.memory.style}
              />
            ) : null}
            {mainTab === "timeline" ? (
              <MemorySectionPanel
                title="时间线"
                description="事件顺序、角色状态变化与关键节点"
                items={project!.memory.timeline}
              />
            ) : null}
            {mainTab === "unresolved" ? (
              <MemorySectionPanel
                title="伏笔金手指"
                description="未解悬念、特殊能力、系统、资源与限制"
                items={[
                  ...project!.memory.unresolved.map((item) => `伏笔：${item}`),
                  ...project!.memory.goldenFinger.map(
                    (item) => `金手指：${item}`
                  ),
                ]}
              />
            ) : null}
            {mainTab === "worldbuilding" ? (
              <MemorySectionPanel
                title="世界观"
                description="势力、地点、规则、背景与运行逻辑"
                items={project!.memory.worldbuilding}
              />
            ) : null}
            {mainTab === "constraints" ? (
              <MemorySectionPanel
                title="约束"
                description="续写必须遵守的边界、禁忌与一致性规则"
                items={project!.memory.constraints}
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

function readPanelVisibility(): PanelVisibility | null {
  try {
    const raw = window.localStorage.getItem(panelVisibilityStorageKey)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as Partial<PanelVisibility>
    if (
      typeof parsed.chapters !== "boolean" ||
      typeof parsed.editor !== "boolean" ||
      typeof parsed.memory !== "boolean"
    ) {
      return null
    }
    if (!parsed.chapters && !parsed.editor && !parsed.memory) {
      return defaultPanelVisibility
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

function savePanelVisibility(visibility: PanelVisibility) {
  try {
    window.localStorage.setItem(
      panelVisibilityStorageKey,
      JSON.stringify(visibility)
    )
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

function estimateTokens(value: unknown) {
  const text = typeof value === "string" ? value : JSON.stringify(value)
  return Math.max(0, Math.ceil((text?.length ?? 0) / 1.8))
}

function formatElapsed(startedAt: number, now: number) {
  if (!startedAt) {
    return "--"
  }

  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000))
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
  highlights.push(...memory.outline.slice(0, 2).map((item) => `大纲：${item}`))
  highlights.push(
    ...memory.characters
      .slice(0, 2)
      .map((item) => `角色：${item.name} ${item.summary || item.role}`)
  )
  highlights.push(
    ...memory.unresolved.slice(0, 1).map((item) => `伏笔：${item}`)
  )
  highlights.push(
    ...memory.goldenFinger.slice(0, 1).map((item) => `金手指：${item}`)
  )
  highlights.push(
    ...memory.worldbuilding.slice(0, 1).map((item) => `世界观：${item}`)
  )
  highlights.push(
    ...memory.constraints.slice(0, 1).map((item) => `约束：${item}`)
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
  order,
  activeTab,
  isChapterSelectDisabled,
  onSelect,
  onOrderChange,
  onOpenWorkspace,
  onOpenSettings,
}: {
  project: NovelProject
  activeChapterId: string
  order: "asc" | "desc"
  activeTab: MainTab
  isChapterSelectDisabled: boolean
  onSelect: (chapterId: string) => void
  onOrderChange: (order: "asc" | "desc") => void
  onOpenWorkspace: () => void
  onOpenSettings: () => void
}) {
  const wordCount = project.chapters.reduce(
    (sum, chapter) => sum + chapter.wordCount,
    0
  )
  const chapters =
    order === "asc" ? project.chapters : [...project.chapters].reverse()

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
          {chapters.map((chapter) => (
            <Button
              key={chapter.id}
              variant={chapter.id === activeChapterId ? "secondary" : "ghost"}
              className="justify-start"
              disabled={isChapterSelectDisabled}
              onClick={() => onSelect(chapter.id)}
            >
              <span className="truncate">{chapter.title}</span>
            </Button>
          ))}
        </div>
      </ScrollArea>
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
  isWriting,
  analysisProgress,
  analysisActivity,
  canContinue,
  onAnalyze,
  onPauseAnalyze,
  onContinue,
  onProjectOverridesChange,
  onAnalyzeChapter,
}: {
  project: NovelProject
  settings: AppSettings
  isAnalyzing: boolean
  isAnalyzeStopping: boolean
  isWriting: boolean
  analysisProgress: { done: number; total: number }
  analysisActivity: AnalysisActivity
  canContinue: boolean
  onAnalyze: () => void
  onPauseAnalyze: () => void
  onContinue: () => void
  onProjectOverridesChange: (overrides?: ProjectAiOverrides) => void
  onAnalyzeChapter: (chapterId: string) => void
}) {
  const [showWritingSettings, setShowWritingSettings] = useState(false)
  const [showPromptSettings, setShowPromptSettings] = useState(false)
  const sourceChapters = project.chapters.slice(0, project.sourceChapterCount)
  const analyzedChapterIds = new Set(project.memory.analyzedChapterIds)
  const pendingChapters = sourceChapters.filter(
    (chapter) => !analyzedChapterIds.has(chapter.id)
  )
  const [selectedChapterId, setSelectedChapterId] = useState(
    pendingChapters[0]?.id ?? ""
  )
  const activeAnalyzeChapterId = pendingChapters.some(
    (chapter) => chapter.id === selectedChapterId
  )
    ? selectedChapterId
    : pendingChapters[0]?.id || ""
  const overrides = project.aiOverrides ?? {}
  const effectiveTargetWords = overrides.targetWords ?? settings.targetWords
  const effectiveRecentChapterCount =
    overrides.recentChapterCount ?? settings.recentChapterCount
  const effectiveContinueChapterCount =
    overrides.continueChapterCount ?? settings.continueChapterCount ?? 1

  function updateProjectOverrides(patch: ProjectAiOverrides) {
    const next = {
      ...overrides,
      ...patch,
    }
    const cleaned: ProjectAiOverrides = {}

    if (next.continuePrompt?.trim()) {
      cleaned.continuePrompt = next.continuePrompt
    }
    if (next.targetWords && next.targetWords > 0) {
      cleaned.targetWords = next.targetWords
    }
    if (next.recentChapterCount && next.recentChapterCount > 0) {
      cleaned.recentChapterCount = next.recentChapterCount
    }
    if (next.continueChapterCount && next.continueChapterCount > 0) {
      cleaned.continueChapterCount = next.continueChapterCount
    }

    onProjectOverridesChange(
      Object.keys(cleaned).length > 0 ? cleaned : undefined
    )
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
          <div className="flex shrink-0 gap-2">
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
                disabled={isWriting || pendingChapters.length === 0}
                onClick={onAnalyze}
              >
                <BotIcon data-icon="inline-start" />
                AI 搜刮
              </Button>
            )}
            <Button disabled={isWriting || !canContinue} onClick={onContinue}>
              {isWriting ? (
                <Loader2Icon data-icon="inline-start" />
              ) : (
                <SparklesIcon data-icon="inline-start" />
              )}
              续写 {effectiveContinueChapterCount} 章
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
          <Select
            value={activeAnalyzeChapterId}
            onValueChange={(value) => value && setSelectedChapterId(value)}
            disabled={isWriting || isAnalyzing || pendingChapters.length === 0}
          >
            <SelectTrigger className="min-w-0 flex-1">
              <SelectValue placeholder="选择章节" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {pendingChapters.map((chapter) => (
                  <SelectItem key={chapter.id} value={chapter.id}>
                    {chapter.title}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            disabled={isWriting || isAnalyzing || !activeAnalyzeChapterId}
            onClick={() => onAnalyzeChapter(activeAnalyzeChapterId)}
          >
            <BotIcon data-icon="inline-start" />
            搜刮本章
          </Button>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => setShowWritingSettings((current) => !current)}
          >
            {showWritingSettings ? (
              <ChevronDownIcon data-icon="inline-start" />
            ) : (
              <ChevronRightIcon data-icon="inline-start" />
            )}
            续写设置
          </Button>
          <Button
            variant="outline"
            onClick={() => setShowPromptSettings((current) => !current)}
          >
            {showPromptSettings ? (
              <ChevronDownIcon data-icon="inline-start" />
            ) : (
              <ChevronRightIcon data-icon="inline-start" />
            )}
            提示词设置
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 p-4">
        <ScrollArea className="h-full">
          <div className="flex flex-col gap-3">
            {showWritingSettings ? (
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
                        placeholder={String(settings.recentChapterCount)}
                        value={overrides.recentChapterCount ?? ""}
                        onChange={(event) =>
                          updateProjectOverrides({
                            recentChapterCount: event.target.value
                              ? Number(event.target.value)
                              : undefined,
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
                        placeholder={String(settings.targetWords)}
                        value={overrides.targetWords ?? ""}
                        onChange={(event) =>
                          updateProjectOverrides({
                            targetWords: event.target.value
                              ? Number(event.target.value)
                              : undefined,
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
                        placeholder={String(settings.continueChapterCount)}
                        value={overrides.continueChapterCount ?? ""}
                        onChange={(event) =>
                          updateProjectOverrides({
                            continueChapterCount: event.target.value
                              ? Number(event.target.value)
                              : undefined,
                          })
                        }
                      />
                    </Field>
                  </FieldGroup>
                </CardContent>
              </Card>
            ) : null}
            {showPromptSettings ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">提示词设置</CardTitle>
                </CardHeader>
                <CardContent>
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="ai-project-continue">
                        续写提示词
                      </FieldLabel>
                      <Textarea
                        id="ai-project-continue"
                        className="min-h-28"
                        placeholder={settings.prompts.continue}
                        value={overrides.continuePrompt ?? ""}
                        onChange={(event) =>
                          updateProjectOverrides({
                            continuePrompt: event.target.value || undefined,
                          })
                        }
                      />
                    </Field>
                  </FieldGroup>
                </CardContent>
              </Card>
            ) : null}
            <AiRunPanel
              project={project}
              isAnalyzing={isAnalyzing}
              isAnalyzeStopping={isAnalyzeStopping}
              isWriting={isWriting}
              progress={analysisProgress}
              activity={analysisActivity}
              pendingCount={pendingChapters.length}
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
  isWriting,
  progress,
  activity,
  pendingCount,
}: {
  project: NovelProject
  isAnalyzing: boolean
  isAnalyzeStopping: boolean
  isWriting: boolean
  progress: { done: number; total: number }
  activity: AnalysisActivity
  pendingCount: number
}) {
  const [now, setNow] = useState(Date.now())
  const active = isAnalyzing || isWriting || activity.status === "stopping"
  const percent = progress.total
    ? Math.round((progress.done / progress.total) * 100)
    : 0
  const statusLabel = isWriting
    ? "续写中"
    : isAnalyzeStopping || activity.status === "stopping"
      ? "暂停中"
      : isAnalyzing
        ? "搜刮中"
        : activity.status === "done"
          ? "已完成"
          : "待命"
  const currentTitle = isWriting
    ? getActiveChapter(project)?.title || "新章节"
    : activity.currentTitle || "暂无任务"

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
              {currentTitle}
            </CardDescription>
          </div>
          <Badge variant={active ? "default" : "secondary"}>
            {statusLabel}
          </Badge>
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

          <div className="grid gap-2 sm:grid-cols-2">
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
          </div>

          {activity.logName ? (
            <div className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
              日志：{activity.logName}
            </div>
          ) : null}

          <div className="flex flex-col gap-2">
            <FieldTitle>最近沉淀</FieldTitle>
            {activity.lastHighlights.length ? (
              <div className="flex flex-col gap-2">
                {activity.lastHighlights.map((item) => (
                  <div
                    key={item}
                    className="rounded-md border bg-background p-3 text-sm motion-safe:animate-in motion-safe:fade-in"
                  >
                    {item}
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                开始搜刮后，这里会显示本章新增的角色、大纲、伏笔和世界观。
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

function MetricItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-sm font-medium">{value}</div>
    </div>
  )
}

function MemorySectionPanel({
  title,
  description,
  items,
}: {
  title: string
  description: string
  items: string[]
}) {
  return (
    <aside className="grid h-full grid-rows-[auto_minmax(0,1fr)]">
      <div className="border-b p-4">
        <h2 className="truncate text-sm font-medium">{title}</h2>
        <p className="truncate text-xs text-muted-foreground">{description}</p>
      </div>
      <div className="min-h-0 p-4">
        <MemoryList items={items} />
      </div>
    </aside>
  )
}

function MemoryList({ items }: { items: string[] }) {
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
    <ScrollArea className="h-full">
      <div className="flex flex-col gap-3 py-2">
        {items.map((item, index) => (
          <Card key={`${item}-${index}`}>
            <CardHeader>
              <CardTitle className="text-sm">#{index + 1}</CardTitle>
            </CardHeader>
            <CardContent>
              <CardDescription>{item}</CardDescription>
            </CardContent>
          </Card>
        ))}
      </div>
    </ScrollArea>
  )
}

function CharacterPanel({
  characters,
  selectedCharacter,
  onSelect,
}: {
  characters: CharacterProfile[]
  selectedCharacter?: CharacterProfile
  onSelect: (id: string) => void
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
                      selectedCharacter?.id === character.id ? "bg-muted" : ""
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
                    </CardHeader>
                  </Card>
                </button>
              ))}
            </div>
          </ScrollArea>
          <CharacterDetail character={selectedCharacter} />
        </div>
      )}
    </aside>
  )
}

function CharacterDetail({ character }: { character?: CharacterProfile }) {
  if (!character) {
    return null
  }

  return (
    <ScrollArea className="min-h-0">
      <div className="flex flex-col gap-3 p-4">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-3">
              <div className="flex size-12 items-center justify-center rounded-full bg-primary text-base font-medium text-primary-foreground">
                {character.name.slice(0, 1) || "人"}
              </div>
              <div className="min-w-0">
                <CardTitle className="truncate">{character.name}</CardTitle>
                <CardDescription>{character.role || "角色"}</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <DetailItem title="人物设定" value={character.summary} />
            <DetailItem title="外貌" value={character.appearance} />
            <DetailItem title="性格" value={character.personality} />
            <DetailItem title="动机" value={character.motivation} />
            <DetailItem title="当前状态" value={character.status} />
            <DetailList title="别名" items={character.aliases} />
            <DetailList title="关系" items={character.relationships} />
            <DetailList title="能力/资源" items={character.abilities} />
            <DetailList title="备注" items={character.notes} />
            <div className="flex flex-wrap gap-2">
              <Badge variant="outline">
                首次：{character.firstSeen || "待补充"}
              </Badge>
              <Badge variant="outline">
                最近：{character.lastSeen || "待补充"}
              </Badge>
            </div>
          </CardContent>
        </Card>
      </div>
    </ScrollArea>
  )
}

function DetailItem({ title, value }: { title: string; value: string }) {
  return (
    <Field>
      <FieldTitle>{title}</FieldTitle>
      <FieldDescription>{value || "待补充"}</FieldDescription>
    </Field>
  )
}

function DetailList({ title, items }: { title: string; items: string[] }) {
  return (
    <Field>
      <FieldTitle>{title}</FieldTitle>
      <div className="flex flex-wrap gap-2">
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
    </Field>
  )
}

function SettingsPanel({
  settings,
  settingsTab,
  isSaving,
  onTabChange,
  onChange,
  onSave,
}: {
  settings: AppSettings
  settingsTab: SettingsTab
  isSaving: boolean
  onTabChange: (tab: SettingsTab) => void
  onChange: (settings: AppSettings) => void
  onSave: () => void
}) {
  const [editingProviderId, setEditingProviderId] = useState(
    settings.providers[0]?.id ?? ""
  )
  const [showProviderKey, setShowProviderKey] = useState(false)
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
        },
      ],
    })
  }

  function addOllamaProvider() {
    const id = "Ollama本地"
    const nextId = settings.providers.some((item) => item.id === id)
      ? `Ollama本地${Date.now()}`
      : id
    setEditingProviderId(nextId)
    onChange({
      ...settings,
      providers: [
        ...settings.providers,
        {
          id: nextId,
          name: "Ollama 本地",
          apiKey: "",
          baseUrl: "http://127.0.0.1:11434/v1",
          model: "qwen2.5:7b",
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
      sceneProviderIds: {
        chapterAnalyze:
          settings.sceneProviderIds.chapterAnalyze === id
            ? fallbackId
            : settings.sceneProviderIds.chapterAnalyze,
        continue:
          settings.sceneProviderIds.continue === id
            ? fallbackId
            : settings.sceneProviderIds.continue,
      },
    })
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
            <TabsTrigger value="writing" className="h-10 justify-start">
              <SparklesIcon data-icon="inline-start" />
              续写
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
                  <Button variant="outline" onClick={addOllamaProvider}>
                    <BotIcon data-icon="inline-start" />
                    添加 Ollama
                  </Button>
                </div>
              </div>

              <div className="grid min-h-0 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
                <div className="flex flex-col gap-3">
                  {settings.providers.map((item) => {
                    const active = item.id === provider?.id
                    return (
                      <Button
                        key={item.id}
                        variant={active ? "secondary" : "outline"}
                        className="h-auto justify-start p-4"
                        onClick={() => setEditingProviderId(item.id)}
                      >
                        <span className="flex min-w-0 flex-1 items-center gap-3">
                          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-muted text-sm font-medium">
                            {item.name.trim().slice(0, 1) || "模"}
                          </span>
                          <span className="flex min-w-0 flex-col items-start gap-1">
                            <span className="truncate text-sm font-medium">
                              {item.name || "未命名模型"}
                            </span>
                            <span className="truncate text-xs text-muted-foreground">
                              {item.baseUrl || "未配置 Base URL"}
                            </span>
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          <Badge
                            variant="outline"
                            className="max-w-36 truncate"
                          >
                            {item.model}
                          </Badge>
                          {active ? (
                            <CheckCircle2Icon data-icon="inline-end" />
                          ) : null}
                        </span>
                      </Button>
                    )
                  })}
                </div>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm">编辑模型</CardTitle>
                    <CardDescription>
                      Ollama 可不填 API Key，本地地址会自动使用 /v1。
                    </CardDescription>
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
                  <CardFooter>
                    <Button
                      variant="destructive"
                      disabled={!provider || settings.providers.length <= 1}
                      onClick={() => provider && removeProvider(provider.id)}
                    >
                      <Trash2Icon data-icon="inline-start" />
                      删除模型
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
                    <SceneSelect
                      label="逐章搜刮"
                      value={settings.sceneProviderIds.chapterAnalyze}
                      providers={settings.providers}
                      onChange={(value) =>
                        onChange({
                          ...settings,
                          sceneProviderIds: {
                            ...settings.sceneProviderIds,
                            chapterAnalyze: value,
                          },
                        })
                      }
                    />
                    <SceneSelect
                      label="续写"
                      value={settings.sceneProviderIds.continue}
                      providers={settings.providers}
                      onChange={(value) =>
                        onChange({
                          ...settings,
                          sceneProviderIds: {
                            ...settings.sceneProviderIds,
                            continue: value,
                          },
                        })
                      }
                    />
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
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="settings-analyze-prompt">
                        搜刮提示词
                      </FieldLabel>
                      <Textarea
                        id="settings-analyze-prompt"
                        className="min-h-32"
                        value={settings.prompts.chapterAnalyze}
                        onChange={(event) =>
                          onChange({
                            ...settings,
                            prompts: {
                              ...settings.prompts,
                              chapterAnalyze: event.target.value,
                            },
                          })
                        }
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="settings-continue-prompt">
                        续写提示词
                      </FieldLabel>
                      <Textarea
                        id="settings-continue-prompt"
                        className="min-h-32"
                        value={settings.prompts.continue}
                        onChange={(event) =>
                          onChange({
                            ...settings,
                            prompts: {
                              ...settings.prompts,
                              continue: event.target.value,
                            },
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
      </Tabs>
    </section>
  )
}

function SceneSelect({
  label,
  value,
  providers,
  onChange,
}: {
  label: string
  value: string
  providers: AiProvider[]
  onChange: (value: string) => void
}) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Select
        value={value}
        onValueChange={(next) => {
          if (next) {
            onChange(next)
          }
        }}
      >
        <SelectTrigger className="w-full">
          <SelectValue placeholder="选择模型" />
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
