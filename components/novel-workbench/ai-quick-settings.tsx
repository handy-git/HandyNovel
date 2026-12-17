"use client"

import { useMemo, useState, type ReactNode } from "react"
import {
  ChevronDownIcon,
  ChevronRightIcon,
  EyeIcon,
  EyeOffIcon,
  XIcon,
} from "lucide-react"

import { PromptFields } from "@/components/novel-workbench/prompt-fields"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import type { WorkspaceSettings } from "@/lib/app-settings"
import type { CharacterProfile, NovelProject } from "@/lib/novel"
import { cn } from "@/lib/utils"

export type QuickSettingsPanel =
  "" | "analyze" | "writing" | "prompt" | "upload"

export function QuickSettingsNav({
  active,
  onChange,
}: {
  active: QuickSettingsPanel
  onChange: (panel: Exclude<QuickSettingsPanel, "">) => void
}) {
  const items = [
    ["analyze", "事实设置"],
    ["writing", "续写设置"],
    ["prompt", "提示词设置"],
    ["upload", "上传设置"],
  ] as const

  return (
    <div className="-ml-2 flex flex-wrap items-center gap-1">
      {items.map(([value, label]) => (
        <Button
          key={value}
          variant="ghost"
          size="sm"
          className={cn(
            "h-7 px-2 text-xs text-muted-foreground",
            active === value && "bg-secondary text-foreground"
          )}
          aria-expanded={active === value}
          onClick={() => onChange(value)}
        >
          {active === value ? (
            <ChevronDownIcon className="size-3.5" />
          ) : (
            <ChevronRightIcon className="size-3.5" />
          )}
          {label}
        </Button>
      ))}
    </div>
  )
}

export function QuickSettings({
  panel,
  project,
  settings,
  onChange,
}: {
  panel: QuickSettingsPanel
  project: NovelProject
  settings: WorkspaceSettings
  onChange: (settings: WorkspaceSettings) => void
}) {
  if (panel === "analyze") {
    return <AnalyzeQuickSettings settings={settings} onChange={onChange} />
  }
  if (panel === "writing") {
    return (
      <WritingQuickSettings
        project={project}
        settings={settings}
        onChange={onChange}
      />
    )
  }
  if (panel === "prompt") {
    return (
      <SettingsCard title="提示词设置">
        <PromptFields
          idPrefix="ai-project"
          prompts={settings.prompts}
          onChange={(prompts) => onChange({ ...settings, prompts })}
        />
      </SettingsCard>
    )
  }
  if (panel === "upload") {
    return <UploadQuickSettings settings={settings} onChange={onChange} />
  }
  return null
}

function AnalyzeQuickSettings({
  settings,
  onChange,
}: {
  settings: WorkspaceSettings
  onChange: (settings: WorkspaceSettings) => void
}) {
  return (
    <SettingsCard title="事实提取设置">
      <FieldGroup>
        <NumberField
          id="ai-project-fact-count"
          label="每批章节数"
          min={1}
          value={settings.factExtractChapterCount}
          onChange={(factExtractChapterCount) =>
            onChange({ ...settings, factExtractChapterCount })
          }
        />
        <NumberField
          id="ai-project-fact-concurrency"
          label="并行提取 Agent 数"
          min={1}
          value={settings.factExtractConcurrency}
          onChange={(factExtractConcurrency) =>
            onChange({ ...settings, factExtractConcurrency })
          }
        />
        <NumberField
          id="ai-project-retry-delay"
          label="自动重试倒计时"
          min={1}
          value={settings.analyzeRetryDelaySeconds}
          onChange={(analyzeRetryDelaySeconds) =>
            onChange({ ...settings, analyzeRetryDelaySeconds })
          }
        />
      </FieldGroup>
    </SettingsCard>
  )
}

function WritingQuickSettings({
  project,
  settings,
  onChange,
}: {
  project: NovelProject
  settings: WorkspaceSettings
  onChange: (settings: WorkspaceSettings) => void
}) {
  const [openCharacters, setOpenCharacters] = useState(false)
  const characters = project.memory.characters.filter(
    (character) => !character.disabled
  )
  const availableIds = new Set(characters.map((character) => character.id))
  const selectedIds = (settings.focusCharacterIds ?? []).filter((id) =>
    availableIds.has(id)
  )

  return (
    <SettingsCard title="续写设置">
      <FieldGroup>
        <NumberField
          id="ai-project-recent"
          label="最近章节数"
          min={1}
          value={settings.recentChapterCount}
          onChange={(recentChapterCount) =>
            onChange({ ...settings, recentChapterCount })
          }
        />
        <NumberField
          id="ai-project-target"
          label="目标字数"
          min={200}
          value={settings.targetWords}
          onChange={(targetWords) => onChange({ ...settings, targetWords })}
        />
        <Field>
          <FieldTitle>重点出场角色</FieldTitle>
          <FocusCharacterSelect
            characters={characters}
            selectedIds={selectedIds}
            open={openCharacters}
            onOpenChange={setOpenCharacters}
            onChange={(focusCharacterIds) =>
              onChange({ ...settings, focusCharacterIds })
            }
          />
        </Field>
      </FieldGroup>
    </SettingsCard>
  )
}

function UploadQuickSettings({
  settings,
  onChange,
}: {
  settings: WorkspaceSettings
  onChange: (settings: WorkspaceSettings) => void
}) {
  const [showKey, setShowKey] = useState(false)

  return (
    <SettingsCard title="上传设置">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="ai-upload-url">上传接口</FieldLabel>
          <Input
            id="ai-upload-url"
            value={settings.upload.url}
            placeholder="https://txt.handyplus.cn/api/book/.../chapters"
            onChange={(event) =>
              onChange({
                ...settings,
                upload: { ...settings.upload, url: event.target.value },
              })
            }
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="ai-upload-key">API Key</FieldLabel>
          <div className="flex gap-2">
            <Input
              id="ai-upload-key"
              type={showKey ? "text" : "password"}
              value={settings.upload.apiKey}
              onChange={(event) =>
                onChange({
                  ...settings,
                  upload: { ...settings.upload, apiKey: event.target.value },
                })
              }
            />
            <Button
              variant="outline"
              size="icon"
              aria-label={showKey ? "隐藏 API Key" : "显示 API Key"}
              onClick={() => setShowKey((current) => !current)}
            >
              {showKey ? <EyeOffIcon /> : <EyeIcon />}
            </Button>
          </div>
        </Field>
      </FieldGroup>
    </SettingsCard>
  )
}

function NumberField({
  id,
  label,
  description,
  min,
  value,
  onChange,
}: {
  id: string
  label: string
  description?: string
  min: number
  value: number
  onChange: (value: number) => void
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {description ? <FieldDescription>{description}</FieldDescription> : null}
      <Input
        id={id}
        type="number"
        min={min}
        value={value}
        onChange={(event) => onChange(Number(event.target.value) || min)}
      />
    </Field>
  )
}

function SettingsCard({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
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
    onChange(
      normalizedIds.includes(characterId)
        ? normalizedIds.filter((id) => id !== characterId)
        : [...normalizedIds, characterId]
    )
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
