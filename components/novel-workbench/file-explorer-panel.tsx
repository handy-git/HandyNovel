"use client"

import { useEffect, useState } from "react"
import dynamic from "next/dynamic"
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  Loader2Icon,
} from "lucide-react"
import { toast } from "sonner"

import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable"
import { ScrollArea } from "@/components/ui/scroll-area"
import { cn } from "@/lib/utils"

const JsonDataView = dynamic(() =>
  import("./json-data-view").then((module) => module.JsonDataView)
)

type FileEntry = {
  name: string
  path: string
  isDirectory: boolean
  size?: number
}

type FileListProps = {
  files: FileEntry[]
  selectedFile: string
  expandedDirs: Set<string>
  onSelect: (path: string) => void
  onToggleDir: (path: string) => void
}

function FileButton({
  file,
  selected,
  onSelect,
}: {
  file: FileEntry
  selected: boolean
  onSelect: (path: string) => void
}) {
  return (
    <button
      type="button"
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-muted",
        selected && "bg-muted font-medium"
      )}
      onClick={() => onSelect(file.path)}
    >
      <span className="min-w-0 flex-1 truncate">{file.name}</span>
      <span className="shrink-0 text-muted-foreground">
        {formatFileSizeKb(file.size)}
      </span>
    </button>
  )
}

function FileList({
  files,
  selectedFile,
  expandedDirs,
  onSelect,
  onToggleDir,
}: FileListProps) {
  const directories = files.filter((file) => file.isDirectory)
  const rootFiles = files.filter((file) => !file.isDirectory)

  return (
    <ScrollArea className="h-full">
      <div className="p-2">
        {directories.map((directory) => {
          const directoryFiles = rootFiles.filter((file) =>
            file.path.startsWith(`${directory.path}/`)
          )
          const isExpanded = expandedDirs.has(directory.path)

          return (
            <div key={directory.path}>
              <button
                type="button"
                className="flex w-full items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted"
                onClick={() => onToggleDir(directory.path)}
              >
                {isExpanded ? (
                  <ChevronDownIcon className="size-3 shrink-0" />
                ) : (
                  <ChevronRightIcon className="size-3 shrink-0" />
                )}
                {directory.name}
              </button>
              {isExpanded ? (
                <div className="ml-4">
                  {directoryFiles.map((file) => (
                    <FileButton
                      key={file.path}
                      file={file}
                      selected={selectedFile === file.path}
                      onSelect={onSelect}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          )
        })}
        {directories.length === 0
          ? rootFiles.map((file) => (
              <FileButton
                key={file.path}
                file={file}
                selected={selectedFile === file.path}
                onSelect={onSelect}
              />
            ))
          : null}
      </div>
    </ScrollArea>
  )
}

function FileContent({
  selectedFile,
  selectedEntry,
  fileData,
  loading,
}: {
  selectedFile: string
  selectedEntry?: FileEntry
  fileData: unknown
  loading: boolean
}) {
  const [expanded, setExpanded] = useState(false)

  function copyToClipboard() {
    const text = fileData ? JSON.stringify(fileData, null, 2) : ""
    void navigator.clipboard.writeText(text).then(() => {
      toast.success("已复制到剪贴板")
    })
  }

  if (!selectedFile) {
    return (
      <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
        选择文件查看内容
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b px-4 py-2">
        <span className="min-w-0 truncate text-xs font-medium">
          {selectedFile}
          <span className="ml-2 text-muted-foreground">
            {formatFileSizeKb(selectedEntry?.size)}
          </span>
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="rounded px-1.5 py-0.5 text-xs hover:bg-muted"
            onClick={() => setExpanded((current) => !current)}
          >
            {expanded ? "收起" : "展开"}
          </button>
          <button
            type="button"
            className="rounded p-1 hover:bg-muted"
            onClick={copyToClipboard}
            title="复制"
          >
            <CopyIcon className="size-3" />
          </button>
        </div>
      </div>
      <ScrollArea className="flex-1 p-4">
        {loading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2Icon className="size-6 animate-spin text-muted-foreground" />
          </div>
        ) : fileData ? (
          <JsonDataView data={fileData} expanded={expanded} />
        ) : (
          <div className="text-xs text-muted-foreground">无数据</div>
        )}
      </ScrollArea>
    </div>
  )
}

export function FileExplorerPanel({
  title,
  description,
  apiPath,
}: {
  title: string
  description: string
  apiPath: string
}) {
  const [files, setFiles] = useState<FileEntry[]>([])
  const [selectedFile, setSelectedFile] = useState("")
  const [fileData, setFileData] = useState<unknown>(null)
  const [loading, setLoading] = useState(false)
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set())

  useEffect(() => {
    async function loadFiles() {
      try {
        const response = await fetch(apiPath)
        const data = (await response.json()) as { files?: FileEntry[] }
        setFiles(data.files ?? [])
      } catch {
        setFiles([])
      }
    }

    void loadFiles()
  }, [apiPath])

  async function loadFileContent(filePath: string) {
    setLoading(true)
    setSelectedFile(filePath)
    setFileData(null)

    try {
      const response = await fetch(
        `${apiPath}?path=${encodeURIComponent(filePath)}`
      )
      const data = (await response.json()) as { data?: unknown }
      setFileData(data.data ?? null)
    } catch {
      setFileData(null)
    } finally {
      setLoading(false)
    }
  }

  function toggleDirectory(directoryPath: string) {
    setExpandedDirs((current) => {
      const next = new Set(current)
      if (next.has(directoryPath)) {
        next.delete(directoryPath)
      } else {
        next.add(directoryPath)
      }
      return next
    })
  }

  return (
    <div className="flex h-full flex-col">
      <div className="border-b p-4">
        <h3 className="text-sm font-medium">{title}</h3>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <ResizablePanelGroup orientation="horizontal" className="flex-1">
        <ResizablePanel defaultSize={20} minSize={15}>
          <FileList
            files={files}
            selectedFile={selectedFile}
            expandedDirs={expandedDirs}
            onSelect={(path) => void loadFileContent(path)}
            onToggleDir={toggleDirectory}
          />
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel defaultSize={80}>
          <FileContent
            selectedFile={selectedFile}
            selectedEntry={files.find((file) => file.path === selectedFile)}
            fileData={fileData}
            loading={loading}
          />
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  )
}

function formatFileSizeKb(size?: number) {
  return `${((size ?? 0) / 1024).toFixed(1)} KB`
}
