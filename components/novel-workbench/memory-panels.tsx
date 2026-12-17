"use client"

import { useEffect, useRef, useState, type Ref } from "react"
import { BanIcon, FileTextIcon, Trash2Icon, UserIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { Toggle } from "@/components/ui/toggle"
import {
  characterRoles,
  type CharacterProfile,
  type MemoryItem,
  type MemoryItemStatus,
} from "@/lib/novel"
import { cn } from "@/lib/utils"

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

const characterRoleOptions = characterRoles.map((role) => ({
  value: role,
  label: role,
}))

export function MemorySectionPanel({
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
  const [statusFilter, setStatusFilter] = useState<MemoryItemStatus | "all">(
    "all"
  )

  const statusCounts = {
    all: items.length,
    进行中: items.filter((item) => (item.status ?? "进行中") === "进行中")
      .length,
    已解决: items.filter((item) => item.status === "已解决").length,
    已废弃: items.filter((item) => item.status === "已废弃").length,
  }

  const filteredItems =
    statusFilter === "all"
      ? items
      : items.filter((item) => (item.status ?? "进行中") === statusFilter)

  return (
    <aside className="grid h-full grid-rows-[auto_minmax(0,1fr)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-medium">{title}</h2>
          <p className="truncate text-xs text-muted-foreground">
            {description}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {(
            [
              ["all", "全部", statusCounts.all],
              ["进行中", "进行中", statusCounts["进行中"]],
              ["已解决", "已解决", statusCounts["已解决"]],
              ["已废弃", "已废弃", statusCounts["已废弃"]],
            ] as const
          ).map(([value, label, count]) => {
            const active = statusFilter === value
            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(value)}
                className={cn(
                  "rounded-md px-2 py-1 text-xs whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  active
                    ? "bg-secondary font-medium text-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                {label}
                <span className="ml-1 tabular-nums opacity-70">{count}</span>
              </button>
            )
          })}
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
          <EmptyDescription>生成记忆后会自动沉淀到这里</EmptyDescription>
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
              <span className="line-clamp-2 text-[13px] leading-5">
                {item.text}
              </span>
              <span className="mt-1 flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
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

export function CharacterPanel({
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
            <EmptyDescription>生成记忆后会创建角色卡片</EmptyDescription>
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
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-secondary font-reading text-base text-secondary-foreground">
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
              <div className="flex size-12 items-center justify-center rounded-lg bg-secondary font-reading text-xl text-secondary-foreground">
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

function toLines(value: string) {
  return value
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean)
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
