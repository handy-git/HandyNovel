"use client"

import { useEffect, useEffectEvent, useRef, useState } from "react"
import { toast } from "sonner"

import type {
  AppSettings,
  WorkspaceSettings,
  WorkspaceUiSettings,
} from "@/lib/app-settings"
import type { ModelAnalysisStat } from "@/lib/model-stats"

export function useWorkbenchSettings({
  defaultSettings,
  defaultWorkspaceSettings,
  onWorkspaceUi,
}: {
  defaultSettings: AppSettings
  defaultWorkspaceSettings: WorkspaceSettings
  onWorkspaceUi: (ui: WorkspaceUiSettings) => void
}) {
  const [settings, setSettings] = useState(defaultSettings)
  const [workspaceSettings, setWorkspaceSettings] = useState(
    defaultWorkspaceSettings
  )
  const [modelStats, setModelStats] = useState<
    Record<string, ModelAnalysisStat>
  >({})
  const onWorkspaceUiRef = useRef(onWorkspaceUi)
  const loadInitialSettings = useEffectEvent(async () => {
    await Promise.all([
      loadSettings(),
      loadModelStats(),
      loadWorkspaceSettings(),
    ])
  })

  useEffect(() => {
    onWorkspaceUiRef.current = onWorkspaceUi
  }, [onWorkspaceUi])

  useEffect(() => {
    void loadInitialSettings()
  }, [])

  async function loadSettings() {
    const response = await fetch("/api/settings")
    if (response.ok) {
      setSettings((await response.json()) as AppSettings)
    }
  }

  async function loadModelStats() {
    const response = await fetch("/api/model-stats")
    setModelStats(
      response.ok
        ? ((await response.json()) as Record<string, ModelAnalysisStat>)
        : {}
    )
  }

  async function loadWorkspaceSettings() {
    const response = await fetch("/api/workspace-settings")
    const next = response.ok
      ? ((await response.json()) as WorkspaceSettings)
      : defaultWorkspaceSettings
    setWorkspaceSettings(next)
    onWorkspaceUiRef.current(next.ui)
  }

  async function saveSettings(next = settings, showToast = true) {
    try {
      const response = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      })
      if (!response.ok) {
        throw new Error("settings save failed")
      }
      const saved = (await response.json()) as AppSettings
      if (showToast) {
        setSettings(saved)
        toast.success("设置已保存到全局配置")
      }
    } catch {
      toast.error("设置保存失败")
    }
  }

  async function saveWorkspaceSettings(
    next = workspaceSettings,
    showToast = true
  ) {
    try {
      const response = await fetch("/api/workspace-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      })
      if (!response.ok) {
        throw new Error("workspace settings save failed")
      }
      setWorkspaceSettings((await response.json()) as WorkspaceSettings)
      if (showToast) {
        toast.success("设置已保存到工作目录")
      }
    } catch {
      toast.error("工作目录设置保存失败")
    }
  }

  return {
    settings,
    setSettings,
    workspaceSettings,
    setWorkspaceSettings,
    modelStats,
    setModelStats,
    loadSettings,
    loadModelStats,
    loadWorkspaceSettings,
    saveSettings,
    saveWorkspaceSettings,
  }
}
