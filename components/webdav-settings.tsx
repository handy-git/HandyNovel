"use client"

import { useState } from "react"
import { toast } from "sonner"
import {
  CheckCircle2Icon,
  EyeIcon,
  EyeOffIcon,
  Loader2Icon,
  RefreshCwIcon,
  XCircleIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import type {
  AppSettings,
  WebDAVConfig,
  WebDAVSyncState,
} from "@/lib/app-settings"
import { readResponseLines } from "@/lib/response-lines"

type WebDAVSettingsProps = {
  settings: AppSettings
  onChange: (settings: AppSettings) => void
  onSyncStateChange: (syncState: WebDAVSyncState) => void
}

type SyncProgress = { fileName: string; fileCount: number }

export function WebDAVSettings({
  settings,
  onChange,
  onSyncStateChange,
}: WebDAVSettingsProps) {
  const [showPassword, setShowPassword] = useState(false)
  const actions = useWebDAVActions(
    settings.webdav,
    settings.webdavSync,
    onSyncStateChange
  )
  const updateWebDAV = (patch: Partial<WebDAVConfig>) =>
    onChange({
      ...settings,
      webdav: { ...settings.webdav, ...patch },
    })

  return (
    <div className="max-w-2xl p-5">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">WebDAV 同步</CardTitle>
          <CardDescription>
            配置 WebDAV 服务，点击立即同步手动同步工作目录到云端
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <ConnectionFields
              webdav={settings.webdav}
              showPassword={showPassword}
              onShowPasswordChange={setShowPassword}
              onChange={updateWebDAV}
            />
            <Button
              variant="outline"
              onClick={() => void actions.testConnection()}
              disabled={actions.isTesting}
            >
              <TestStatusIcon
                testing={actions.isTesting}
                result={actions.testResult}
              />
              测试连接
            </Button>
            <SyncSection
              webdav={settings.webdav}
              syncState={settings.webdavSync}
              actions={actions}
            />
          </FieldGroup>
        </CardContent>
      </Card>
    </div>
  )
}

function ConnectionFields({
  webdav,
  showPassword,
  onShowPasswordChange,
  onChange,
}: {
  webdav: WebDAVConfig
  showPassword: boolean
  onShowPasswordChange: (show: boolean) => void
  onChange: (patch: Partial<WebDAVConfig>) => void
}) {
  return (
    <>
      <Field>
        <FieldLabel htmlFor="webdav-url">服务器地址</FieldLabel>
        <Input
          id="webdav-url"
          placeholder="https://dav.example.com/dav/"
          value={webdav.url}
          onChange={(event) => onChange({ url: event.target.value })}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="webdav-username">用户名</FieldLabel>
        <Input
          id="webdav-username"
          placeholder="username"
          value={webdav.username}
          onChange={(event) => onChange({ username: event.target.value })}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="webdav-password">密码</FieldLabel>
        <div className="flex gap-2">
          <Input
            id="webdav-password"
            type={showPassword ? "text" : "password"}
            placeholder="password"
            value={webdav.password}
            onChange={(event) => onChange({ password: event.target.value })}
          />
          <Button
            variant="outline"
            size="icon"
            aria-label={showPassword ? "隐藏密码" : "显示密码"}
            onClick={() => onShowPasswordChange(!showPassword)}
          >
            {showPassword ? <EyeOffIcon /> : <EyeIcon />}
          </Button>
        </div>
      </Field>
    </>
  )
}

function SyncSection({
  webdav,
  syncState,
  actions,
}: {
  webdav: WebDAVConfig
  syncState: WebDAVSyncState
  actions: ReturnType<typeof useWebDAVActions>
}) {
  return (
    <div className="border-t pt-4">
      <h4 className="text-sm font-medium">同步状态</h4>
      <div className="mt-2 flex flex-col gap-2 text-sm text-muted-foreground">
        <div className="flex items-center gap-2">
          <StatusIcon status={syncState.lastSyncStatus} />
          <span>
            上次同步：
            {syncState.lastSyncTime
              ? new Date(syncState.lastSyncTime).toLocaleString("zh-CN")
              : "从未同步"}
          </span>
        </div>
        {syncState.lastSyncMessage ? (
          <span className="text-xs">{syncState.lastSyncMessage}</span>
        ) : null}
      </div>
      <Button
        className="mt-4"
        onClick={() => void actions.startSync()}
        disabled={actions.isSyncing || !hasWebDAVConfig(webdav)}
      >
        {actions.isSyncing ? <Loader2Icon /> : <RefreshCwIcon />}
        {actions.isSyncing ? "正在同步" : "立即同步"}
      </Button>
      {actions.isSyncing && actions.syncProgress ? (
        <div className="mt-2 rounded-md border bg-muted/50 p-3 text-sm">
          <div className="flex items-center gap-2">
            <Loader2Icon className="size-4 animate-spin" />
            <span>正在同步 ({actions.syncProgress.fileCount} 文件)</span>
          </div>
          <div className="mt-1 truncate text-xs text-muted-foreground">
            当前：{actions.syncProgress.fileName}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function useWebDAVActions(
  webdav: WebDAVConfig,
  syncState: WebDAVSyncState,
  onSyncStateChange: (syncState: WebDAVSyncState) => void
) {
  const [isTesting, setIsTesting] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [testResult, setTestResult] = useState<boolean | null>(null)
  const [syncProgress, setSyncProgress] = useState<SyncProgress | null>(null)

  async function testConnection() {
    if (!hasWebDAVConfig(webdav)) {
      toast.error("请先填写 WebDAV 配置")
      return
    }
    setIsTesting(true)
    setTestResult(null)
    try {
      const response = await fetch("/api/webdav-sync/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ webdav: getWebDAVRequestConfig(webdav) }),
      })
      const data = (await response.json()) as {
        connected: boolean
        message?: string
      }
      setTestResult(data.connected)
      toast(data.message ?? (data.connected ? "连接成功" : "连接失败"), {
        icon: data.connected ? "✅" : "❌",
      })
    } catch {
      setTestResult(false)
      toast.error("连接测试失败")
    } finally {
      setIsTesting(false)
    }
  }

  async function startSync() {
    if (!hasWebDAVConfig(webdav)) {
      toast.error("请先配置 WebDAV")
      return
    }
    setIsSyncing(true)
    setSyncProgress(null)
    try {
      const response = await fetch("/api/webdav-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ webdav: getWebDAVRequestConfig(webdav) }),
      })
      if (!response.ok) {
        const data = (await response.json()) as { message?: string }
        throw new Error(data.message || "同步失败")
      }
      if (!response.body) {
        throw new Error("empty stream")
      }

      for await (const line of readResponseLines(response)) {
        let event: {
          type: "progress" | "done" | "error"
          fileName?: string
          fileCount?: number
          message?: string
          timestamp?: number
        }
        try {
          event = JSON.parse(line)
        } catch {
          continue
        }
        if (event.type === "progress") {
          setSyncProgress({
            fileName: event.fileName ?? "",
            fileCount: event.fileCount ?? 0,
          })
        } else if (event.type === "done") {
          const message = event.message ?? "同步完成"
          toast.success(message)
          onSyncStateChange({
            lastSyncTime: event.timestamp ?? Date.now(),
            lastSyncStatus: "success",
            lastSyncMessage: message,
          })
        } else {
          throw new Error(event.message || "同步失败")
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "同步失败"
      toast.error(message)
      onSyncStateChange({
        ...syncState,
        lastSyncStatus: "error",
        lastSyncMessage: message,
      })
    } finally {
      setIsSyncing(false)
      setSyncProgress(null)
    }
  }

  return {
    isTesting,
    isSyncing,
    testResult,
    syncProgress,
    testConnection,
    startSync,
  }
}

function TestStatusIcon({
  testing,
  result,
}: {
  testing: boolean
  result: boolean | null
}) {
  if (testing) {
    return <Loader2Icon className="size-4 animate-spin" />
  }
  if (result === true) {
    return <CheckCircle2Icon className="size-4 text-muted-foreground" />
  }
  if (result === false) {
    return <XCircleIcon className="size-4 text-destructive" />
  }
  return null
}

function StatusIcon({ status }: { status: WebDAVSyncState["lastSyncStatus"] }) {
  if (status === "syncing") {
    return <Loader2Icon className="size-4 animate-spin" />
  }
  if (status === "success") {
    return <CheckCircle2Icon className="size-4 text-muted-foreground" />
  }
  if (status === "error") {
    return <XCircleIcon className="size-4 text-destructive" />
  }
  return null
}

function hasWebDAVConfig(webdav: WebDAVConfig) {
  return Boolean(webdav.url.trim() && webdav.username.trim() && webdav.password)
}

function getWebDAVRequestConfig(webdav: WebDAVConfig) {
  return {
    ...webdav,
    url: webdav.url.trim(),
    username: webdav.username.trim(),
  }
}
