"use client"

import type { ComponentProps, RefObject } from "react"
import {
  ArrowLeftIcon,
  ChartColumnIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  DownloadIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  SettingsIcon,
  SquareSplitVerticalIcon,
} from "lucide-react"
import dynamic from "next/dynamic"
import Image from "next/image"
import type { GroupImperativeHandle } from "react-resizable-panels"

import { AiPanel } from "@/components/novel-workbench/ai-panel"
import { AnalysisOverviewPanel } from "@/components/novel-workbench/analysis-overview-panel"
import { EditorPanel } from "@/components/novel-workbench/editor-panel"
import {
  CharacterPanel,
  MemorySectionPanel,
} from "@/components/novel-workbench/memory-panels"
import { ProjectPanel } from "@/components/novel-workbench/project-panel"
import { SettingsPanel } from "@/components/novel-workbench/settings-panel"
import type {
  MemoryItemKey,
  useProjectEditor,
} from "@/components/novel-workbench/use-project-editor"
import type {
  PanelKey,
  PanelLayout,
  PanelVisibility,
} from "@/components/novel-workbench/workbench-layout"
import {
  WorkspaceDetailPanel,
  WorkspaceLibrary,
} from "@/components/novel-workbench/workspace-panels"
import { Button } from "@/components/ui/button"
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { NovelProject } from "@/lib/novel"

const FileExplorerPanel = dynamic(() =>
  import("@/components/novel-workbench/file-explorer-panel").then(
    (module) => module.FileExplorerPanel
  )
)
const DiffViewDialog = dynamic(() =>
  import("@/components/novel-workbench/diff-view-dialog").then(
    (module) => module.DiffViewDialog
  )
)

export type MainTab =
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

type HeaderProps = {
  project: NovelProject | null
  subtitle: string
  mainTab: MainTab
  isMainNavExpanded: boolean
  panelVisibility: PanelVisibility
  onTogglePanel: (panel: PanelKey) => void
  onTabChange: (tab: MainTab) => void
  onToggleMainNav: () => void
  onExport: () => void
  onBack: () => void
}

type MemoryEditor = Pick<
  ReturnType<typeof useProjectEditor>,
  "removeMemoryItem" | "updateMemoryItem" | "patchMemoryItem"
>

type WorkbenchPanelsProps = {
  project: NovelProject
  mainTab: MainTab
  panelLayout: PanelLayout
  panelVisibility: PanelVisibility
  panelGroupRef: RefObject<GroupImperativeHandle | null>
  onLayoutChanged: (layout: Record<string, number>) => void
  projectPanelProps: ComponentProps<typeof ProjectPanel>
  editorPanelProps: ComponentProps<typeof EditorPanel>
  aiPanelProps: ComponentProps<typeof AiPanel>
  characterPanelProps: ComponentProps<typeof CharacterPanel>
  memoryEditor: MemoryEditor
}

export type NovelWorkbenchViewProps = {
  header: HeaderProps
  workspaceReady: boolean
  workspaceLibraryProps: ComponentProps<typeof WorkspaceLibrary>
  workspaceDetailProps: ComponentProps<typeof WorkspaceDetailPanel>
  settingsPanelProps: ComponentProps<typeof SettingsPanel>
  analysisPanelProps: ComponentProps<typeof AnalysisOverviewPanel>
  panels: WorkbenchPanelsProps | null
  diff: ComponentProps<typeof DiffViewDialog>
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
    { value: "logs", label: "日志", compact: false },
    { value: "facts", label: "事实", compact: false },
  ]

const memorySections: Array<{
  key: MemoryItemKey
  title: string
  description: string
}> = [
  {
    key: "outline",
    title: "大纲",
    description: "长期有效的主线、阶段目标与剧情节点",
  },
  {
    key: "style",
    title: "风格",
    description: "叙事节奏、语言习惯、视角与文本特征",
  },
  {
    key: "timeline",
    title: "时间线",
    description: "事件顺序、角色状态变化与关键节点",
  },
  {
    key: "unresolved",
    title: "伏笔",
    description: "未解悬念、未回收线索与后续需要呼应的剧情点",
  },
  {
    key: "goldenFinger",
    title: "金手指",
    description: "核心能力、系统、特殊资源与使用边界",
  },
  {
    key: "worldbuilding",
    title: "世界观",
    description: "势力、地点、规则、背景与运行逻辑",
  },
  {
    key: "constraints",
    title: "约束",
    description: "续写必须遵守的边界、禁忌与一致性规则",
  },
]

export function NovelWorkbenchView(props: NovelWorkbenchViewProps) {
  return (
    <main className="flex h-svh flex-col overflow-hidden bg-background">
      <WorkbenchHeader {...props.header} />
      <WorkbenchContent {...props} />
      <DiffViewDialog {...props.diff} />
    </main>
  )
}

function WorkbenchHeader(props: HeaderProps) {
  return (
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
            {props.subtitle}
          </p>
        </div>
      </div>
      {props.project ? <WorkbenchActions {...props} /> : null}
    </header>
  )
}

function WorkbenchActions({
  mainTab,
  isMainNavExpanded,
  panelVisibility,
  onTogglePanel,
  onTabChange,
  onToggleMainNav,
  onExport,
  onBack,
}: HeaderProps) {
  const detailView = mainTab === "settings" || mainTab === "analysis"
  const visibleItems = isMainNavExpanded
    ? mainNavItems
    : mainNavItems.filter((item) => item.compact)

  return (
    <div className="flex min-w-0 items-center gap-2">
      {!detailView ? (
        <div className="flex items-center gap-1">
          <Button
            variant={panelVisibility.chapters ? "secondary" : "ghost"}
            size="icon-sm"
            title="切换左栏"
            aria-label="切换左栏"
            onClick={() => onTogglePanel("chapters")}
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
            onClick={() => onTogglePanel("editor")}
          >
            <SquareSplitVerticalIcon data-icon="inline-start" />
          </Button>
          <Button
            variant={panelVisibility.memory ? "secondary" : "ghost"}
            size="icon-sm"
            title="切换右栏"
            aria-label="切换右栏"
            onClick={() => onTogglePanel("memory")}
          >
            {panelVisibility.memory ? (
              <PanelRightCloseIcon data-icon="inline-start" />
            ) : (
              <PanelRightOpenIcon data-icon="inline-start" />
            )}
          </Button>
        </div>
      ) : null}
      {detailView ? (
        <>
          <Button
            variant={mainTab === "analysis" ? "secondary" : "ghost"}
            disabled={mainTab === "analysis"}
            onClick={() => onTabChange("analysis")}
          >
            <ChartColumnIcon data-icon="inline-start" />
            分析
          </Button>
          <Button
            variant={mainTab === "settings" ? "secondary" : "ghost"}
            disabled={mainTab === "settings"}
            onClick={() => onTabChange("settings")}
          >
            <SettingsIcon data-icon="inline-start" />
            设置
          </Button>
        </>
      ) : (
        <>
          <Tabs
            value={mainTab}
            onValueChange={(value) => onTabChange(value as MainTab)}
          >
            <TabsList>
              {visibleItems.map((item) => (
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
            onClick={onToggleMainNav}
          >
            {isMainNavExpanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
          </Button>
          <Button variant="ghost" onClick={onExport}>
            <DownloadIcon data-icon="inline-start" />
            导出
          </Button>
          <Button variant="ghost" onClick={() => onTabChange("analysis")}>
            <ChartColumnIcon data-icon="inline-start" />
            分析
          </Button>
          <Button variant="ghost" onClick={() => onTabChange("settings")}>
            <SettingsIcon data-icon="inline-start" />
            设置
          </Button>
        </>
      )}
      <Button variant="outline" onClick={onBack}>
        <ArrowLeftIcon data-icon="inline-start" />
        返回
      </Button>
    </div>
  )
}

function WorkbenchContent(props: NovelWorkbenchViewProps) {
  const { project, mainTab } = props.header
  if (!project && !props.workspaceReady) {
    return (
      <section className="flex min-h-0 flex-1 flex-col gap-6 overflow-auto p-6">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-medium">工作区</h2>
          <p className="truncate text-xs text-muted-foreground">
            选择一个工作目录，或新增一个工作区
          </p>
        </div>
        <WorkspaceLibrary {...props.workspaceLibraryProps} />
      </section>
    )
  }
  if (!project) {
    return (
      <section className="flex min-h-0 flex-1 overflow-hidden">
        <WorkspaceDetailPanel {...props.workspaceDetailProps} />
      </section>
    )
  }
  if (mainTab === "settings") {
    return <SettingsPanel {...props.settingsPanelProps} />
  }
  if (mainTab === "analysis") {
    return <AnalysisOverviewPanel {...props.analysisPanelProps} />
  }
  return props.panels ? <WorkbenchPanels {...props.panels} /> : null
}

function WorkbenchPanels(props: WorkbenchPanelsProps) {
  return (
    <ResizablePanelGroup
      orientation="horizontal"
      className="min-h-0 flex-1"
      groupRef={props.panelGroupRef}
      onLayoutChanged={(layout, meta) => {
        if (meta.isUserInteraction) {
          props.onLayoutChanged(layout)
        }
      }}
    >
      <ResizablePanel
        id="chapters"
        defaultSize={props.panelLayout.chapters}
        minSize={0}
        collapsedSize={0}
        collapsible
      >
        <ProjectPanel {...props.projectPanelProps} />
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel
        id="editor"
        defaultSize={props.panelLayout.editor}
        minSize={0}
        collapsedSize={0}
        collapsible
      >
        <EditorPanel
          key={props.editorPanelProps.activeChapter?.id}
          {...props.editorPanelProps}
        />
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel
        id="memory"
        defaultSize={props.panelLayout.memory}
        minSize={0}
        collapsedSize={0}
        collapsible
      >
        <WorkbenchMemoryPanel {...props} />
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}

function WorkbenchMemoryPanel(props: WorkbenchPanelsProps) {
  if (props.mainTab === "ai") {
    return <AiPanel {...props.aiPanelProps} />
  }
  if (props.mainTab === "characters") {
    return <CharacterPanel {...props.characterPanelProps} />
  }
  const section = memorySections.find((item) => item.key === props.mainTab)
  if (section) {
    const key = section.key
    return (
      <MemorySectionPanel
        title={section.title}
        description={section.description}
        items={props.project.memory[key]}
        onRemove={(index) => props.memoryEditor.removeMemoryItem(key, index)}
        onChange={(index, value) =>
          props.memoryEditor.updateMemoryItem(key, index, value)
        }
        onPatch={(index, patch) =>
          props.memoryEditor.patchMemoryItem(key, index, patch)
        }
      />
    )
  }
  if (props.mainTab === "logs") {
    return (
      <FileExplorerPanel
        title="日志"
        description="查看搜刮和续写的详细日志"
        apiPath="/api/logs"
      />
    )
  }
  if (props.mainTab === "facts") {
    return (
      <FileExplorerPanel
        title="事实"
        description="查看抽取的章节事实数据"
        apiPath="/api/facts"
      />
    )
  }
  return null
}
