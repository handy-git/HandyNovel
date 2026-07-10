"use client"

import { useState } from "react"
import { toast } from "sonner"
import {
  CheckCircle2Icon,
  EyeIcon,
  EyeOffIcon,
  Loader2Icon,
  PowerIcon,
  RefreshCwIcon,
  XCircleIcon,
} from "lucide-react"
import type {
  AppSettings,
  WebDAVConfig,
  WebDAVSyncState,
} from "@/lib/app-settings"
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
import { cn } from "@/lib/utils"

type WebDAVSettingsProps = {
  settings: AppSettings
  onChange: (settings: AppSettings) => void
  onSyncStateChange: (syncState: WebDAVSyncState) => void
}

export function WebDAVSettings({
  settings,
  onChange,
  onSyncStateChange,
}: WebDAVSettingsProps) {
  const [isTesting, setIsTesting] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [testResult, setTestResult] = useState<boolean | null>(null)
  const [showPassword, setShowPassword] = useState(false)

  const webdav = settings.webdav
  const syncState = settings.webdavSync

  function updateWebDAV(patch: Partial<WebDAVConfig>) {
    onChange({
      ...settings,
      webdav: { ...webdav, ...patch },
    })
  }

  async function testConnection() {
    if (!hasWebDAVConfig(webdav)) {
      toast.error("请先填写 WebDAV 配置")
      return
    }

    setIsTesting(true)
    setTestResult(null)

    try {
      const res = await fetch("/api/webdav-sync/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ webdav: getWebDAVRequestConfig(webdav) }),
      })
      const data = await res.json()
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

  const [syncProgress, setSyncProgress] = useState<{ fileName: string; fileCount: number } | null>(null)

  async function startSync() {
    if (!hasWebDAVConfig(webdav)) {
      toast.error("请先配置 WebDAV")
      return
    }

    setIsSyncing(true)
    setSyncProgress(null)

    try {
      const res = await fetch("/api/webdav-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ webdav: getWebDAVRequestConfig(webdav) }),
      })

      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.message || "同步失败")
      }

      if (!res.body) {
        throw new Error("empty stream")
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split("\n")
        buffer = lines.pop() ?? ""

        for (const line of lines) {
          if (!line.trim()) continue

          try {
            const event = JSON.parse(line)

            if (event.type === "progress") {
              setSyncProgress({
                fileName: event.fileName,
                fileCount: event.fileCount,
              })
            }

            if (event.type === "done") {
              toast.success(event.message)
              onSyncStateChange({
                lastSyncTime: event.timestamp,
                lastSyncStatus: "success",
                lastSyncMessage: event.message,
              })
            }

            if (event.type === "error") {
              throw new Error(event.message || "同步失败")
            }
          } catch (e) {
            if (e instanceof SyntaxError) continue
            throw e
          }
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

  function formatTime(timestamp: number) {
    if (!timestamp) return "从未同步"
    return new Date(timestamp).toLocaleString("zh-CN")
  }

  function getStatusIcon(status: WebDAVSyncState["lastSyncStatus"]) {
    switch (status) {
      case "syncing":
        return <Loader2Icon className="size-4 animate-spin" />
      case "success":
        return <CheckCircle2Icon className="size-4 text-green-500" />
      case "error":
        return <XCircleIcon className="size-4 text-red-500" />
      default:
        return null
    }
  }

  return (
    <div className="max-w-2xl p-5">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">WebDAV 同步</CardTitle>
          <CardDescription>
            配置 WebDAV 服务，点击立即同步手动同步工作目录到云端。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="webdav-url">服务器地址</FieldLabel>
              <Input
                id="webdav-url"
                placeholder="https://dav.example.com/dav/"
                value={webdav.url}
                onChange={(e) => updateWebDAV({ url: e.target.value })}
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="webdav-username">用户名</FieldLabel>
              <Input
                id="webdav-username"
                placeholder="username"
                value={webdav.username}
                onChange={(e) => updateWebDAV({ username: e.target.value })}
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
                  onChange={(e) => updateWebDAV({ password: e.target.value })}
                />
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={showPassword ? "隐藏密码" : "显示密码"}
                  onClick={() => setShowPassword((current) => !current)}
                >
                  {showPassword ? (
                    <EyeOffIcon data-icon="inline-start" />
                  ) : (
                    <EyeIcon data-icon="inline-start" />
                  )}
                </Button>
              </div>
            </Field>

            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={testConnection}
                disabled={isTesting}
              >
                {isTesting ? (
                  <Loader2Icon className="mr-2 size-4 animate-spin" />
                ) : testResult === true ? (
                  <CheckCircle2Icon className="mr-2 size-4 text-green-500" />
                ) : testResult === false ? (
                  <XCircleIcon className="mr-2 size-4 text-red-500" />
                ) : null}
                测试连接
              </Button>
            </div>

            <div className="border-t pt-4">
              <h4 className="text-sm font-medium">同步状态</h4>
              <div className="mt-2 flex flex-col gap-2 text-sm text-muted-foreground">
                <div className="flex items-center gap-2">
                  {getStatusIcon(syncState.lastSyncStatus)}
                  <span>上次同步：{formatTime(syncState.lastSyncTime)}</span>
                </div>
                {syncState.lastSyncMessage && (
                  <span className="text-xs">{syncState.lastSyncMessage}</span>
                )}
              </div>

              <Button
                className="mt-4"
                onClick={startSync}
                disabled={isSyncing || !hasWebDAVConfig(webdav)}
              >
                {isSyncing ? (
                  <Loader2Icon className="mr-2 size-4 animate-spin" />
                ) : (
                  <RefreshCwIcon className="mr-2 size-4" />
                )}
                {isSyncing ? "正在同步..." : "立即同步"}
              </Button>

              {isSyncing && syncProgress && (
                <div className="mt-2 rounded-md border bg-muted/50 p-3 text-sm">
                  <div className="flex items-center gap-2">
                    <Loader2Icon className="size-4 animate-spin" />
                    <span>正在同步... ({syncProgress.fileCount} 文件)</span>
                  </div>
                  <div className="mt-1 truncate text-xs text-muted-foreground">
                    当前：{syncProgress.fileName}
                  </div>
                </div>
              )}
            </div>
          </FieldGroup>
        </CardContent>
      </Card>
    </div>
  )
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
