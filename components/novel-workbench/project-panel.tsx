"use client"

import { useEffect, useState, type MouseEvent } from "react"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckCircle2Icon,
  EyeIcon,
  EyeOffIcon,
  FolderOpenIcon,
  Loader2Icon,
  PenLineIcon,
  SettingsIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import type { NovelProject } from "@/lib/novel"
import { cn } from "@/lib/utils"

type ProjectPanelProps = {
  project: NovelProject
  activeChapterId: string
  selectedChapterIds: string[]
  order: "asc" | "desc"
  showChapterTitle: boolean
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
}

type ChapterMenu = {
  x: number
  y: number
  chapterIds: string[]
}

export function ProjectPanel({
  project,
  activeChapterId,
  selectedChapterIds,
  order,
  showChapterTitle,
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
}: ProjectPanelProps) {
  const [menu, setMenu] = useState<ChapterMenu | null>(null)
  const [chapterSearch, setChapterSearch] = useState("")
  const selectedIds = new Set(selectedChapterIds)
  const filteredChapters = chapterSearch.trim()
    ? project.chapters.filter((chapter) =>
        chapter.title.toLowerCase().includes(chapterSearch.toLowerCase())
      )
    : project.chapters
  const chapters =
    order === "asc" ? filteredChapters : [...filteredChapters].reverse()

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

  function selectChapter(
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

    // 再次点击已选章节时仅取消批量选择，活动章节保持不变。
    onSelectionChange(
      selectedIds.has(chapterId)
        ? selectedChapterIds.filter((id) => id !== chapterId)
        : [chapterId]
    )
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
    }
    setMenu({
      x: event.clientX,
      y: event.clientY,
      chapterIds: selectedIds.has(chapterId)
        ? sortChapterIds(project, selectedChapterIds)
        : [chapterId],
    })
  }

  function runMenuAction(action: (chapterIds: string[]) => void) {
    if (!menu) {
      return
    }
    setMenu(null)
    action(menu.chapterIds)
  }

  return (
    <aside className="flex h-full flex-col">
      <ProjectHeader project={project} onOpenWorkspace={onOpenWorkspace} />
      <ChapterToolbar
        search={chapterSearch}
        order={order}
        showChapterTitle={showChapterTitle}
        onSearchChange={setChapterSearch}
        onOrderChange={onOrderChange}
        onShowChapterTitleChange={onShowChapterTitleChange}
      />
      <ChapterList
        chapters={chapters}
        project={project}
        activeChapterId={activeChapterId}
        selectedIds={selectedIds}
        showChapterTitle={showChapterTitle}
        disabled={isChapterSelectDisabled}
        onSelect={selectChapter}
        onOpenMenu={openChapterMenu}
      />
      {menu ? (
        <ChapterContextMenu
          menu={menu}
          isUploading={isUploading}
          isDeleting={isDeletingChapters}
          onUpload={() => runMenuAction(onUploadChapters)}
          onDelete={() => runMenuAction(onDeleteChapters)}
        />
      ) : null}
      <div className="border-t p-2">
        <Button
          variant="ghost"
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

function ProjectHeader({
  project,
  onOpenWorkspace,
}: {
  project: NovelProject
  onOpenWorkspace: () => void
}) {
  const wordCount = project.chapters.reduce(
    (sum, chapter) => sum + chapter.wordCount,
    0
  )

  return (
    <div className="flex flex-col gap-3 border-b p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-medium">{project.name}</h2>
          <p className="text-xs text-muted-foreground tabular-nums">
            {project.chapters.length} 章 / {wordCount.toLocaleString()} 字
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 text-muted-foreground"
          onClick={onOpenWorkspace}
        >
          <FolderOpenIcon data-icon="inline-start" />
          工作区
        </Button>
      </div>
    </div>
  )
}

function ChapterToolbar({
  search,
  order,
  showChapterTitle,
  onSearchChange,
  onOrderChange,
  onShowChapterTitleChange,
}: {
  search: string
  order: "asc" | "desc"
  showChapterTitle: boolean
  onSearchChange: (value: string) => void
  onOrderChange: (order: "asc" | "desc") => void
  onShowChapterTitleChange: (show: boolean) => void
}) {
  return (
    <div className="flex items-center gap-1 border-b p-2">
      <Input
        placeholder="搜索章节"
        value={search}
        onChange={(event) => onSearchChange(event.target.value)}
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
  )
}

function ChapterList({
  chapters,
  project,
  activeChapterId,
  selectedIds,
  showChapterTitle,
  disabled,
  onSelect,
  onOpenMenu,
}: {
  chapters: NovelProject["chapters"]
  project: NovelProject
  activeChapterId: string
  selectedIds: Set<string>
  showChapterTitle: boolean
  disabled: boolean
  onSelect: (chapterId: string, event: MouseEvent<HTMLButtonElement>) => void
  onOpenMenu: (chapterId: string, event: MouseEvent<HTMLButtonElement>) => void
}) {
  const analyzedIds = new Set(project.memory.analyzedChapterIds)
  const sourceChapterCount =
    project.sourceChapterCount ?? project.chapters.length

  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex flex-col gap-1 p-2">
        {chapters.map((chapter) => {
          const displayTitle = showChapterTitle
            ? chapter.title
            : chapter.title.match(
                /^(第[零〇一二两三四五六七八九十百千万\d]+[章节回卷集部篇])/
              )?.[1] || chapter.title
          const isActive = chapter.id === activeChapterId
          const isSelected = selectedIds.has(chapter.id)

          return (
            <Button
              key={chapter.id}
              variant="ghost"
              className={cn(
                "relative h-9 justify-start rounded-md px-2.5",
                isActive && "bg-secondary",
                isSelected &&
                  !isActive &&
                  "bg-muted ring-1 ring-border ring-inset"
              )}
              disabled={disabled}
              onClick={(event) => onSelect(chapter.id, event)}
              onContextMenu={(event) => onOpenMenu(chapter.id, event)}
            >
              {isActive ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-primary"
                />
              ) : null}
              <span
                className="min-w-0 flex-1 truncate text-left"
                title={chapter.title}
              >
                {displayTitle}
              </span>
              <span className="ml-auto flex shrink-0 items-center gap-1 text-muted-foreground">
                {analyzedIds.has(chapter.id) ? (
                  <span
                    role="img"
                    aria-label="已分析"
                    title="已分析"
                    className="flex size-4 shrink-0 items-center justify-center rounded-[3px] border border-primary/60 font-reading text-[11px] leading-none text-primary"
                  >
                    析
                  </span>
                ) : null}
                {chapter.index > sourceChapterCount ? (
                  <PenLineIcon aria-label="续写章节" className="size-3.5" />
                ) : null}
                {chapter.uploadedAt ? (
                  <CheckCircle2Icon aria-label="已上传" className="size-3.5" />
                ) : null}
              </span>
            </Button>
          )
        })}
      </div>
    </ScrollArea>
  )
}

function ChapterContextMenu({
  menu,
  isUploading,
  isDeleting,
  onUpload,
  onDelete,
}: {
  menu: ChapterMenu
  isUploading: boolean
  isDeleting: boolean
  onUpload: () => void
  onDelete: () => void
}) {
  return (
    <div
      className="fixed z-50 min-w-32 rounded-lg border bg-popover p-1 shadow-md"
      style={{ left: menu.x, top: menu.y }}
      onClick={(event) => event.stopPropagation()}
    >
      <Button
        variant="ghost"
        size="sm"
        className="w-full justify-start"
        disabled={isUploading || isDeleting}
        onClick={onUpload}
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
        disabled={isUploading || isDeleting}
        onClick={onDelete}
      >
        {isDeleting ? (
          <Loader2Icon data-icon="inline-start" />
        ) : (
          <Trash2Icon data-icon="inline-start" />
        )}
        删除
      </Button>
    </div>
  )
}

function sortChapterIds(project: NovelProject, chapterIds: string[]) {
  const selectedIds = new Set(chapterIds)
  return project.chapters
    .filter((chapter) => selectedIds.has(chapter.id))
    .map((chapter) => chapter.id)
}
