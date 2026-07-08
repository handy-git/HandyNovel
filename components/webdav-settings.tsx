"use client"

import { useState } from "react"
import { toast } from "sonner"
import { Loader2Icon, RefreshCwIcon, CheckCircle2Icon, XCircleIcon } from "lucide-react"
import type { AppSettings, WebDAVConfig, WebDAVSyncState } from "@/lib/app-settings"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

type WebDAVSettingsProps = {
  settings: AppSettings
  onChange: (settings: AppSettings) => void
}

export function WebDAVSettings({ settings, onChange }: WebDAVSettingsProps) {
  const [isTesting, setIsTesting] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [testResult, setTestResult] = useState<boolean | null>(null)

  const webdav = settings.webdav
  const syncState = settings.webdavSync

  function updateWebDAV(patch: Partial<WebDAVConfig>) {
    onChange({
      ...settings,
      webdav: { ...webdav, ...patch },
    })
  }

  async function testConnection() {
    if (!webdav.url || !webdav.username || !webdav.password) {
      toast.error("请先填写 WebDAV 配置")
      return
    }

    setIsTesting(true)
    setTestResult(null)

    try {
      const res = await fetch("/api/webdav-sync")
      const data = await res.json()
      setTestResult(data.connected)
      toast(data.connected ? "连接成功" : "连接失败", {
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
    if (!webdav.url || !webdav.username || !webdav.password) {
      toast.error("请先配置 WebDAV")
      return
    }

    setIsSyncing(true)

    try {
      const res = await fetch("/api/webdav-sync", { method: "POST" })
      const data = await res.json()

      if (data.success) {
        toast.success(data.message)
        onChange({
          ...settings,
          webdavSync: {
            lastSyncTime: data.timestamp,
            lastSyncStatus: "success",
            lastSyncMessage: data.message,
          },
        })
      } else {
        toast.error(data.message)
        onChange({
          ...settings,
          webdavSync: {
            ...syncState,
            lastSyncStatus: "error",
            lastSyncMessage: data.message,
          },
        })
      }
    } catch {
      toast.error("同步失败")
      onChange({
        ...settings,
        webdavSync: {
          ...syncState,
          lastSyncStatus: "error",
          lastSyncMessage: "同步请求失败",
        },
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
    <div className="flex flex-col gap-6 p-5">
      <div>
        <h3 className="text-sm font-medium">WebDAV 同步</h3>
        <p className="text-xs text-muted-foreground">
          配置 WebDAV 服务，自动同步工作目录到云端
        </p>
      </div>

      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="webdav-url">服务器地址</Label>
          <Input
            id="webdav-url"
            placeholder="https://dav.example.com/dav/"
            value={webdav.url}
            onChange={(e) => updateWebDAV({ url: e.target.value })}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="webdav-username">用户名</Label>
          <Input
            id="webdav-username"
            placeholder="username"
            value={webdav.username}
            onChange={(e) => updateWebDAV({ username: e.target.value })}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="webdav-password">密码</Label>
          <Input
            id="webdav-password"
            type="password"
            placeholder="password"
            value={webdav.password}
            onChange={(e) => updateWebDAV({ password: e.target.value })}
          />
        </div>

        <div className="flex gap-2">
          <Button variant="outline" onClick={testConnection} disabled={isTesting}>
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
          disabled={isSyncing || !webdav.url || !webdav.username || !webdav.password}
        >
          {isSyncing ? (
            <Loader2Icon className="mr-2 size-4 animate-spin" />
          ) : (
            <RefreshCwIcon className="mr-2 size-4" />
          )}
          {isSyncing ? "正在同步..." : "立即同步"}
        </Button>
      </div>
    </div>
  )
}
