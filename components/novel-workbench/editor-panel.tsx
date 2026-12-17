"use client"

import { useState } from "react"
import {
  AlignLeftIcon,
  CheckIcon,
  CopyIcon,
  Loader2Icon,
  PenLineIcon,
  RefreshCwIcon,
  SquareSplitVerticalIcon,
} from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Textarea } from "@/components/ui/textarea"
import type { NovelProject } from "@/lib/novel"
import { useContinuationPreviewStore } from "@/lib/novel-store"

export function EditorPanel({
  activeChapter,
  isFormatting,
  onFormat,
  onRestore,
  onShowDiff,
  hasOriginalContent,
  isSaving,
  draftContent,
  onDraftChange,
  onSave,
}: {
  activeChapter?: NovelProject["chapters"][number]
  isFormatting: boolean
  onFormat: (chapterId: string) => void
  onRestore?: (chapterId: string) => void
  onShowDiff?: (chapterId: string) => void
  hasOriginalContent?: boolean
  isSaving: boolean
  draftContent?: string
  onDraftChange: (chapterId: string, content: string) => void
  onSave: (chapterId: string) => Promise<boolean>
}) {
  const continuationPreview = useContinuationPreviewStore(
    (state) => state.preview
  )
  const [isEditing, setIsEditing] = useState(false)
  const displayedChapter = continuationPreview?.chapter ?? activeChapter

  function copyContent() {
    if (!displayedChapter) {
      return
    }
    void navigator.clipboard
      .writeText(displayedChapter.content)
      .then(() => toast.success("已复制到剪贴板"))
  }

  async function toggleEditing() {
    if (isEditing) {
      if (!activeChapter) {
        return
      }
      const saved = await onSave(activeChapter.id)
      if (saved) {
        setIsEditing(false)
      }
      return
    }

    setIsEditing(true)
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
            disabled={isFormatting || Boolean(continuationPreview) || isEditing}
            title="整理格式"
            aria-label="整理格式"
          >
            {isFormatting ? (
              <Loader2Icon className="size-4 animate-spin" />
            ) : (
              <AlignLeftIcon className="size-4" />
            )}
          </Button>
          {hasOriginalContent && activeChapter ? (
            <>
              <Button
                size="icon"
                variant="ghost"
                className="size-8"
                onClick={() => onRestore?.(activeChapter.id)}
                disabled={isEditing || isSaving}
                title="还原格式"
                aria-label="还原格式"
              >
                <RefreshCwIcon className="size-4" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="size-8"
                onClick={() => onShowDiff?.(activeChapter.id)}
                title="对比差异"
                aria-label="对比差异"
              >
                <SquareSplitVerticalIcon className="size-4" />
              </Button>
            </>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            className="size-8"
            onClick={copyContent}
            title="复制内容"
            aria-label="复制内容"
          >
            <CopyIcon className="size-4" />
          </Button>
          <Button
            variant={isEditing ? "secondary" : "ghost"}
            className="h-8"
            onClick={() => void toggleEditing()}
            disabled={Boolean(continuationPreview) || isSaving}
            title={
              isSaving ? "正在保存" : isEditing ? "保存并预览" : "编辑正文"
            }
          >
            {isSaving ? (
              <Loader2Icon className="size-4 animate-spin" />
            ) : isEditing ? (
              <CheckIcon className="size-4" />
            ) : (
              <PenLineIcon className="size-4" />
            )}
            {isSaving ? "正在保存" : isEditing ? "保存" : "编辑"}
          </Button>
        </div>
      </div>
      {isEditing ? (
        <Textarea
          className="flex-1 resize-none rounded-none border-0 p-8 font-reading text-base leading-8 focus-visible:ring-0"
          value={draftContent ?? activeChapter?.content ?? ""}
          disabled={isSaving}
          onChange={(event) => {
            if (activeChapter) {
              onDraftChange(activeChapter.id, event.target.value)
            }
          }}
        />
      ) : (
        <ScrollArea className="flex-1">
          <article className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-8 py-8">
            <div className="flex items-center gap-2">
              <h2 className="min-w-0 flex-1 truncate font-reading text-xl leading-snug font-medium">
                {displayedChapter.title}
              </h2>
              {continuationPreview ? (
                <Badge variant="secondary">
                  {
                    {
                      draft: "续写预览",
                      revise: "自动修订预览",
                      candidate: "候选稿",
                      manual: "人工修订预览",
                    }[continuationPreview.phase]
                  }
                </Badge>
              ) : null}
            </div>
            <p className="font-reading text-base leading-8 whitespace-pre-wrap">
              {displayedChapter.content}
            </p>
          </article>
        </ScrollArea>
      )}
    </section>
  )
}
