"use client"

import { useState } from "react"
import {
  BotIcon,
  FileTextIcon,
  Loader2Icon,
  PauseIcon,
  SparklesIcon,
} from "lucide-react"

import {
  QuickSettings,
  QuickSettingsNav,
  type QuickSettingsPanel,
} from "@/components/novel-workbench/ai-quick-settings"
import { AiRunPanel } from "@/components/novel-workbench/ai-run-panel"
import type {
  AnalysisActivity,
  AnalysisError,
} from "@/components/novel-workbench/analysis-types"
import { isMemoryEmpty } from "@/components/novel-workbench/memory-utils"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { ScrollArea } from "@/components/ui/scroll-area"
import type {
  AiProvider,
  SceneKey,
  WebDAVSyncState,
  WorkspaceSettings,
} from "@/lib/app-settings"
import type { ModelAnalysisStat } from "@/lib/model-stats"
import type { NovelProject } from "@/lib/novel"

type AiPanelProps = {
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
}

export function AiPanel(props: AiPanelProps) {
  const {
    project,
    settings,
    analysisProgress,
    analysisActivity,
    analysisError,
    modelStats,
    providers,
    sceneProviderIds,
    webDAVEnabled,
    syncState,
    formatOriginalContents,
    onRestoreFormat,
    onShowDiff,
    onRetryAgent,
    onSettingsChange,
  } = props
  const [settingsPanel, setSettingsPanel] = useState<QuickSettingsPanel>("")
  const sourceChapters = project.chapters.slice(0, project.sourceChapterCount)
  const analyzedChapterIds = new Set(project.memory.analyzedChapterIds)
  const pendingChapters = sourceChapters.filter(
    (chapter) => !analyzedChapterIds.has(chapter.id)
  )
  const manualAnalyzeChapters = pendingChapters.slice(
    0,
    Math.max(1, settings.analyzeChapterBatchCount)
  )

  return (
    <aside className="flex h-full flex-col">
      <AiHeader
        {...props}
        pendingCount={pendingChapters.length}
        manualAnalyzeChapters={manualAnalyzeChapters}
        settingsPanel={settingsPanel}
        onSettingsPanelChange={(panel) =>
          setSettingsPanel((current) => (current === panel ? "" : panel))
        }
      />
      <div className="min-h-0 flex-1 p-4">
        <ScrollArea className="h-full">
          <div className="flex flex-col gap-3">
            <QuickSettings
              panel={settingsPanel}
              project={project}
              settings={settings}
              onChange={onSettingsChange}
            />
            <AiRunPanel
              project={project}
              isAnalyzing={props.isAnalyzing}
              isAnalyzeStopping={props.isAnalyzeStopping}
              isCompacting={props.isCompacting}
              isWriting={props.isWriting}
              isFormatting={props.isFormatting}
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

function AiHeader({
  project,
  settings,
  isAnalyzing,
  isAnalyzeStopping,
  isCompacting,
  isWriting,
  isFormatting,
  analysisProgress,
  canContinue,
  isLoadingFactsAnalysis,
  onAnalyze,
  onAnalyzeFacts,
  onPauseAnalyze,
  onContinue,
  onCompactMemory,
  onAnalyzeChapter,
  pendingCount,
  manualAnalyzeChapters,
  settingsPanel,
  onSettingsPanelChange,
}: AiPanelProps & {
  pendingCount: number
  manualAnalyzeChapters: NovelProject["chapters"]
  settingsPanel: QuickSettingsPanel
  onSettingsPanelChange: (panel: Exclude<QuickSettingsPanel, "">) => void
}) {
  const memoryEmpty = isMemoryEmpty(project.memory)
  const analyzeDisabled =
    isWriting ||
    isAnalyzing ||
    isCompacting ||
    manualAnalyzeChapters.length === 0
  const manualAnalyzeCount =
    manualAnalyzeChapters.length || settings.analyzeChapterBatchCount

  return (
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
              {isAnalyzeStopping ? <BotIcon /> : <PauseIcon />}
              {isAnalyzeStopping ? "继续" : "暂停"}
            </Button>
          ) : (
            <Button
              variant="outline"
              disabled={isWriting || isCompacting || pendingCount === 0}
              onClick={onAnalyze}
            >
              <BotIcon />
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
              !memoryEmpty
            }
            onClick={onAnalyzeFacts}
            title={
              memoryEmpty
                ? "合并全部事实并重新生成记忆"
                : "仅无记忆时可以使用事实分析"
            }
          >
            {isLoadingFactsAnalysis ? <Loader2Icon /> : <FileTextIcon />}
            事实分析
          </Button>
          <Button
            disabled={isAnalyzing || isWriting || isCompacting || !canContinue}
            onClick={onContinue}
          >
            {isWriting ? <Loader2Icon /> : <SparklesIcon />}
            续写 {settings.continueChapterCount} 章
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
            {isCompacting ? <Loader2Icon /> : <SparklesIcon />}
            梳理记忆
          </Button>
          <Button
            variant="outline"
            disabled={analyzeDisabled}
            onClick={() =>
              onAnalyzeChapter(
                manualAnalyzeChapters.map((chapter) => chapter.id)
              )
            }
          >
            <BotIcon />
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
      <QuickSettingsNav
        active={settingsPanel}
        onChange={onSettingsPanelChange}
      />
    </div>
  )
}
