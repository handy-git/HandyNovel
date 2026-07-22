"use client"

import * as diff from "diff"
import { XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"

export function DiffViewDialog({
  open,
  onClose,
  original,
  formatted,
  title = "格式对比",
  originalLabel = "原文",
  formattedLabel = "整理后",
}: {
  open: boolean
  onClose: () => void
  original: string
  formatted: string
  title?: string
  originalLabel?: string
  formattedLabel?: string
}) {
  if (!open) {
    return null
  }

  const changes = diff.diffLines(original, formatted)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="flex h-[80vh] w-[90vw] max-w-6xl flex-col rounded-lg border bg-background shadow-lg">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="text-lg font-medium">{title}</h2>
          <Button variant="ghost" size="icon" onClick={onClose}>
            <XIcon className="size-4" />
          </Button>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-2 divide-x overflow-hidden">
          <DiffColumn title={originalLabel} changes={changes} side="original" />
          <DiffColumn
            title={formattedLabel}
            changes={changes}
            side="formatted"
          />
        </div>
      </div>
    </div>
  )
}

function DiffColumn({
  title,
  changes,
  side,
}: {
  title: string
  changes: ReturnType<typeof diff.diffLines>
  side: "original" | "formatted"
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-col">
      <div className="border-b bg-muted/50 px-4 py-2 text-sm font-medium">
        {title}
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <pre className="p-4 text-sm leading-7 whitespace-pre-wrap">
          {changes.map((part, index) => {
            if (
              (side === "original" && part.added) ||
              (side === "formatted" && part.removed)
            ) {
              return null
            }
            const changed = side === "original" ? part.removed : part.added
            return (
              <span
                key={index}
                className={
                  changed
                    ? side === "original"
                      ? "bg-red-500/20 text-red-700 dark:text-red-400"
                      : "bg-green-500/20 text-green-700 dark:text-green-400"
                    : ""
                }
              >
                {part.value}
              </span>
            )
          })}
        </pre>
      </ScrollArea>
    </div>
  )
}
