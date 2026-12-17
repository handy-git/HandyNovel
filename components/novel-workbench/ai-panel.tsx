"use client"

import { useState } from "react"
import {
  BookMarkedIcon,
  FileTextIcon,
  Loader2Icon,
  PauseIcon,
  PenLineIcon,
  PlayIcon,
} from "lucide-react"

import {
  QuickSettings,
  QuickSettingsNav,
  type QuickSettingsPanel,
} from "@/components/novel-workbench/ai-quick-settings"
import { AiRunPanel } from "@/components/novel-workbench/ai-run-panel"
import { ContinuationRevisionPanel } from "@/components/novel-workbench/continuation-revision-panel"
import type { ContinuationRevisionSession } from "@/components/novel-workbench/continuation-revision"
import type {
  AnalysisActivity,
  AnalysisError,
} from "@/components/novel-workbench/analysis-types"
import { Button } from "@/components/ui/button"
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
  isExtractingFacts: boolean
  isFactExtractionPauseRequested: boolean
  isFactExtractionPaused: boolean
  isWriting: boolean
  isGeneratingContinuation: boolean
  isFormatting: boolean
  analysisProgress: { done: number; total: number }
  analysisActivity: AnalysisActivity
  analysisError: AnalysisError | null
  modelStats: Record<string, ModelAnalysisStat>
  canContinue: boolean
  isLoadingFactsAnalysis: boolean
  validFactCount: number
  pendingFactCount: number
  onExtractFacts: () => void
  onPauseFactExtraction: () => void
  onContinueFactExtraction: () => void
  onAnalyzeFacts: () => void
  onContinue: () => void
  revisionSession: ContinuationRevisionSession | null
  onSubmitRevision: (instruction: string) => Promise<boolean>
  onStopRevision: () => void
  onPreviousRevision: () => void
  onNextRevision: () => void
  onShowRevisionDiff: () => void
  onSaveRevision: () => void
  onDiscardRevision: () => void
  providers: AiProvider[]
  sceneProviderIds: Record<SceneKey, string>
  onRetryAgent: (agentId: string, providerId?: string) => void
  onSettingsChange: (settings: WorkspaceSettings) => void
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

  return (
    <aside className="flex h-full flex-col">
      <AiHeader
        {...props}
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
              isAnalyzing={props.isAnalyzing}
              isGeneratingContinuation={props.isGeneratingContinuation}
              revisionStatus={props.revisionSession?.status}
              isFormatting={props.isFormatting}
              progress={analysisProgress}
              activity={analysisActivity}
              error={analysisError}
              modelStats={modelStats}
              processedCount={props.validFactCount}
              pendingCount={props.pendingFactCount}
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
      {props.revisionSession ? (
        <ContinuationRevisionPanel
          session={props.revisionSession}
          onSubmit={props.onSubmitRevision}
          onStop={props.onStopRevision}
          onPrevious={props.onPreviousRevision}
          onNext={props.onNextRevision}
          onShowDiff={props.onShowRevisionDiff}
          onSave={props.onSaveRevision}
          onDiscard={props.onDiscardRevision}
        />
      ) : null}
    </aside>
  )
}

function AiHeader({
  isAnalyzing,
  isExtractingFacts,
  isFactExtractionPauseRequested,
  isFactExtractionPaused,
  isWriting,
  isGeneratingContinuation,
  isFormatting,
  canContinue,
  isLoadingFactsAnalysis,
  pendingFactCount,
  onExtractFacts,
  onPauseFactExtraction,
  onContinueFactExtraction,
  onAnalyzeFacts,
  onContinue,
  revisionSession,
  settingsPanel,
  onSettingsPanelChange,
}: AiPanelProps & {
  settingsPanel: QuickSettingsPanel
  onSettingsPanelChange: (panel: Exclude<QuickSettingsPanel, "">) => void
}) {
  const isContinuationRunning =
    isGeneratingContinuation ||
    revisionSession?.status === "revising" ||
    revisionSession?.status === "saving"

  return (
    <div className="flex flex-col gap-3 border-b p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-medium">AI</h2>
          <p className="truncate text-xs text-muted-foreground">
            从章节提取事实，生成长期记忆并续写下一章
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            disabled={
              isExtractingFacts
                ? isFactExtractionPauseRequested
                : isAnalyzing ||
                  isWriting ||
                  isFormatting ||
                  pendingFactCount === 0
            }
            onClick={
              isExtractingFacts
                ? onPauseFactExtraction
                : isFactExtractionPaused
                  ? onContinueFactExtraction
                  : onExtractFacts
            }
          >
            {isFactExtractionPauseRequested ? (
              <Loader2Icon />
            ) : isExtractingFacts ? (
              <PauseIcon />
            ) : isFactExtractionPaused ? (
              <PlayIcon />
            ) : (
              <FileTextIcon />
            )}
            {isFactExtractionPauseRequested
              ? "暂停中"
              : isExtractingFacts
                ? "暂停"
                : isFactExtractionPaused
                  ? "继续提取"
                  : "提取事实"}
          </Button>
          <Button
            variant="outline"
            disabled={
              isAnalyzing ||
              isWriting ||
              isFormatting ||
              isLoadingFactsAnalysis ||
              pendingFactCount > 0
            }
            onClick={onAnalyzeFacts}
            title="根据全部有效事实重新生成长期记忆"
          >
            {isLoadingFactsAnalysis ? <Loader2Icon /> : <BookMarkedIcon />}
            生成记忆
          </Button>
          <Button
            disabled={isAnalyzing || isWriting || !canContinue}
            onClick={onContinue}
          >
            {isContinuationRunning ? (
              <Loader2Icon className="motion-safe:animate-spin" />
            ) : (
              <PenLineIcon />
            )}
            {revisionSession
              ? revisionSession.status === "ready"
                ? "候选稿待确认"
                : revisionSession.status === "saving"
                  ? "保存中"
                  : "人工修订中"
              : isWriting
                ? "续写中"
                : "续写 1 章"}
          </Button>
        </div>
      </div>
      <QuickSettingsNav
        active={settingsPanel}
        onChange={onSettingsPanelChange}
      />
    </div>
  )
}
