"use client"

import {
  FileTextIcon,
  Loader2Icon,
  PlusIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Field, FieldDescription, FieldTitle } from "@/components/ui/field"
import type { ProjectSummary } from "@/lib/workspace"
import { getWorkspaceName } from "@/components/novel-workbench/workspace-utils"

export type WorkspaceCard = {
  workspacePath: string
  title: string
  sourceName?: string
}

export function WorkspaceLibrary({
  workspaces,
  isChoosing,
  onOpen,
  onAdd,
  onRemove,
}: {
  workspaces: WorkspaceCard[]
  isChoosing: boolean
  onOpen: (workspacePath: string) => void
  onAdd: () => void
  onRemove: (workspacePath: string) => void
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {workspaces.map((workspace) => (
        <Card
          key={workspace.workspacePath}
          className="relative cursor-pointer transition-colors hover:bg-muted/50"
          onClick={() => onOpen(workspace.workspacePath)}
        >
          <Button
            variant="ghost"
            size="icon-sm"
            className="absolute top-2 right-2"
            onClick={(event) => {
              event.stopPropagation()
              onRemove(workspace.workspacePath)
            }}
          >
            <Trash2Icon data-icon="inline-start" />
          </Button>
          <CardHeader>
            <CardTitle className="truncate text-sm">
              {workspace.title}
            </CardTitle>
            <CardDescription className="truncate">
              {workspace.workspacePath}
            </CardDescription>
          </CardHeader>
          <CardFooter>
            <Badge variant="secondary">
              {workspace.sourceName ? "已选择 TXT" : "工作区"}
            </Badge>
          </CardFooter>
        </Card>
      ))}
      <Card
        className="cursor-pointer border-dashed transition-colors hover:bg-muted/50"
        onClick={onAdd}
      >
        <CardHeader className="items-center text-center">
          <div className="flex size-12 items-center justify-center rounded-lg border bg-muted">
            {isChoosing ? <Loader2Icon /> : <PlusIcon />}
          </div>
          <CardTitle className="text-sm">新增工作区</CardTitle>
          <CardDescription>选择一个新的小说工作目录</CardDescription>
        </CardHeader>
      </Card>
    </div>
  )
}

export function WorkspaceDetailPanel({
  workspacePath,
  projects,
  onChooseTxt,
}: {
  workspacePath: string
  projects: ProjectSummary[]
  onChooseTxt: () => void
}) {
  const hasProject = projects.length > 0

  return (
    <>
      <aside className="flex w-72 shrink-0 flex-col border-r">
        <div className="flex flex-col gap-2 border-b p-4">
          <h2 className="truncate text-sm font-medium">
            {getWorkspaceName(workspacePath)}
          </h2>
          <p className="truncate text-xs text-muted-foreground">
            {workspacePath}
          </p>
        </div>
        <div className="flex flex-col gap-3 p-3">
          <Field>
            <FieldTitle>章节目录</FieldTitle>
            <FieldDescription>
              {hasProject ? "正在打开已绑定 TXT" : "选择 TXT 后显示章节树"}
            </FieldDescription>
          </Field>
          {!hasProject ? (
            <Button onClick={onChooseTxt}>
              <UploadIcon data-icon="inline-start" />
              选择 TXT
            </Button>
          ) : null}
        </div>
      </aside>
      <section className="min-w-0 flex-1 p-5">
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              {hasProject ? <Loader2Icon /> : <FileTextIcon />}
            </EmptyMedia>
            <EmptyTitle>
              {hasProject ? "正在打开已绑定 TXT" : "还没有 TXT 项目"}
            </EmptyTitle>
            {hasProject ? (
              <EmptyDescription>
                稍等一下，会直接进入章节列表。
              </EmptyDescription>
            ) : null}
          </EmptyHeader>
          {!hasProject ? (
            <EmptyContent>
              <Button onClick={onChooseTxt}>
                <UploadIcon data-icon="inline-start" />
                选择 TXT
              </Button>
            </EmptyContent>
          ) : null}
        </Empty>
      </section>
    </>
  )
}
