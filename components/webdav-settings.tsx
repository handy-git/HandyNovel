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

  async function startSync() {
    if (!webdav.enabled) {
      toast("WebDAV 同步已禁用")
      return
    }

    if (!hasWebDAVConfig(webdav)) {
      toast.error("请先配置 WebDAV")
      return
    }

    setIsSyncing(true)

    try {
      const res = await fetch("/api/webdav-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ webdav: getWebDAVRequestConfig(webdav) }),
      })
      const data = await res.json()

      if (data.success) {
        toast.success(data.message)
        onSyncStateChange({
          lastSyncTime: data.timestamp,
          lastSyncStatus: "success",
          lastSyncMessage: data.message,
        })
      } else {
        toast.error(data.message)
        onSyncStateChange({
          ...syncState,
          lastSyncStatus: "error",
          lastSyncMessage: data.message,
        })
      }
    } catch {
      toast.error("同步失败")
      onSyncStateChange({
        ...syncState,
        lastSyncStatus: "error",
        lastSyncMessage: "同步请求失败",
      })
    } finally {
      setIsSyncing(false)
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
            配置 WebDAV 服务，启用后自动同步工作目录到云端。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="flex items-center justify-between gap-3 rounded-md border p-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">启用同步</div>
                <div className="truncate text-xs text-muted-foreground">
                  关闭后不会自动同步，也不能手动立即同步。
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={webdav.enabled}
                className={cn(
                  "inline-flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5 transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  webdav.enabled
                    ? "border-primary bg-primary"
                    : "border-input bg-muted"
                )}
                onClick={() => updateWebDAV({ enabled: !webdav.enabled })}
              >
                <span
                  className={cn(
                    "flex size-5 items-center justify-center rounded-full bg-background text-muted-foreground shadow-sm transition-transform",
                    webdav.enabled ? "translate-x-5" : "translate-x-0"
                  )}
                >
                  <PowerIcon className="size-3" />
                </span>
              </button>
            </div>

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
                disabled={
                  isSyncing || !webdav.enabled || !hasWebDAVConfig(webdav)
                }
              >
                {isSyncing ? (
                  <Loader2Icon className="mr-2 size-4 animate-spin" />
                ) : (
                  <RefreshCwIcon className="mr-2 size-4" />
                )}
                {isSyncing ? "正在同步..." : "立即同步"}
              </Button>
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
