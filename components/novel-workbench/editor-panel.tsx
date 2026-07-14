"use client"

import { useState } from "react"
import {
  CopyIcon,
  FileTextIcon,
  Loader2Icon,
  RefreshCwIcon,
  SparklesIcon,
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

  function copyContent() {
    if (!displayedChapter) {
      return
    }
    void navigator.clipboard
      .writeText(displayedChapter.content)
      .then(() => toast.success("已复制到剪贴板"))
  }

  function toggleEditing() {
    if (isEditing) {
      if (activeChapter && onContentChange) {
        onContentChange(activeChapter.id, editContent)
      }
      setIsEditing(false)
      return
    }

    setEditContent(activeChapter?.content ?? "")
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
            disabled={isFormatting || Boolean(continuationPreview)}
            title="整理格式"
          >
            {isFormatting ? (
              <Loader2Icon className="size-4 animate-spin" />
            ) : (
              <SparklesIcon className="size-4" />
            )}
          </Button>
          {hasOriginalContent && activeChapter ? (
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
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            className="size-8"
            onClick={copyContent}
            title="复制内容"
          >
            <CopyIcon className="size-4" />
          </Button>
          <Button
            size="icon"
            variant={isEditing ? "secondary" : "ghost"}
            className="size-8"
            onClick={toggleEditing}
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
          onChange={(event) => setEditContent(event.target.value)}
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
