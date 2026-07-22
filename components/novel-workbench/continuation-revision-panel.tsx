"use client"

import { useState, type FormEvent, type KeyboardEvent } from "react"
import {
  ArrowUpIcon,
  Loader2Icon,
  MessageSquareTextIcon,
  Redo2Icon,
  SaveIcon,
  SquareIcon,
  SquareSplitVerticalIcon,
  Trash2Icon,
  Undo2Icon,
} from "lucide-react"

import {
  getActiveRevision,
  type ContinuationRevisionSession,
} from "@/components/novel-workbench/continuation-revision"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Separator } from "@/components/ui/separator"
import { Textarea } from "@/components/ui/textarea"

type ContinuationRevisionPanelProps = {
  session: ContinuationRevisionSession
  onSubmit: (instruction: string) => Promise<boolean>
  onStop: () => void
  onPrevious: () => void
  onNext: () => void
  onShowDiff: () => void
  onSave: () => void
  onDiscard: () => void
}

export function ContinuationRevisionPanel({
  session,
  onSubmit,
  onStop,
  onPrevious,
  onNext,
  onShowDiff,
  onSave,
  onDiscard,
}: ContinuationRevisionPanelProps) {
  const [instruction, setInstruction] = useState("")
  const active = getActiveRevision(session)
  const busy = session.status !== "ready"
  const recentInstructions = session.versions
    .filter((version) => version.instruction)
    .slice(-3)

  async function submit(event?: FormEvent) {
    event?.preventDefault()
    if (!instruction.trim() || busy) return
    if (await onSubmit(instruction)) setInstruction("")
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key === "Enter" &&
      (event.metaKey || event.ctrlKey) &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault()
      void submit()
    }
  }

  function discard() {
    if (window.confirm("放弃当前候选稿和全部人工修订记录？")) onDiscard()
  }

  return (
    <section className="shrink-0 bg-background">
      <Separator />
      <form className="flex flex-col gap-3 p-4" onSubmit={submit}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <MessageSquareTextIcon className="size-4 shrink-0" />
            <div className="min-w-0">
              <h3 className="truncate text-sm font-medium">人工修订</h3>
              <p className="truncate text-xs text-muted-foreground">
                {session.status === "revising"
                  ? `${session.providerText || "AI"} 正在修改候选稿`
                  : session.status === "saving"
                    ? "正在保存最终版本"
                    : `当前第 ${active?.version ?? 1} 版`}
              </p>
            </div>
          </div>
          <Badge variant={busy ? "default" : "secondary"}>
            {session.status === "revising"
              ? "修订中"
              : session.status === "saving"
                ? "保存中"
                : "等待确认"}
          </Badge>
        </div>

        {recentInstructions.length > 0 ? (
          <div className="flex max-h-24 flex-col gap-1.5 overflow-y-auto">
            {recentInstructions.map((version) => (
              <div
                key={version.version}
                className="rounded-md bg-muted px-2.5 py-2 text-xs leading-5"
              >
                <span className="mr-2 text-muted-foreground">
                  第 {version.version} 版
                </span>
                {version.instruction}
              </div>
            ))}
          </div>
        ) : null}

        {session.error ? (
          <Alert variant="destructive">
            <AlertTitle>修订失败</AlertTitle>
            <AlertDescription>{session.error}</AlertDescription>
          </Alert>
        ) : null}

        <FieldGroup className="gap-2">
          <Field data-disabled={busy || undefined}>
            <FieldLabel htmlFor="continuation-revision" className="sr-only">
              人工修订要求
            </FieldLabel>
            <Textarea
              id="continuation-revision"
              value={instruction}
              maxLength={4000}
              rows={3}
              disabled={busy}
              placeholder="输入本次修订要求"
              className="max-h-40 resize-none"
              onChange={(event) => setInstruction(event.target.value)}
              onKeyDown={handleKeyDown}
            />
          </Field>
        </FieldGroup>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={busy}
              title="放弃候选稿"
              aria-label="放弃候选稿"
              onClick={discard}
            >
              <Trash2Icon />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={busy || session.activeVersionIndex === 0}
              title="恢复上一版"
              aria-label="恢复上一版"
              onClick={onPrevious}
            >
              <Undo2Icon />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={
                busy ||
                session.activeVersionIndex >= session.versions.length - 1
              }
              title="恢复下一版"
              aria-label="恢复下一版"
              onClick={onNext}
            >
              <Redo2Icon />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={busy || session.activeVersionIndex === 0}
              title="查看版本差异"
              aria-label="查看版本差异"
              onClick={onShowDiff}
            >
              <SquareSplitVerticalIcon />
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={onSave}
            >
              <SaveIcon data-icon="inline-start" />
              保存章节
            </Button>
            {session.status === "revising" ? (
              <Button type="button" variant="outline" onClick={onStop}>
                <SquareIcon data-icon="inline-start" />
                停止
              </Button>
            ) : (
              <Button type="submit" disabled={busy || !instruction.trim()}>
                {session.status === "saving" ? (
                  <Loader2Icon
                    className="motion-safe:animate-spin"
                    data-icon="inline-start"
                  />
                ) : (
                  <ArrowUpIcon data-icon="inline-start" />
                )}
                按意见修订
              </Button>
            )}
          </div>
        </div>
      </form>
    </section>
  )
}
