import type { AiProvider } from "@/lib/app-settings"

type ProviderTestData = {
  success?: boolean
  message?: string
  rawResponse?: string
}

type ProviderTestResult = {
  success: boolean
  elapsedMs: number
  message: string
  shouldDisable: boolean
}

export async function requestProviderTest(
  provider: AiProvider
): Promise<ProviderTestResult> {
  const startedAt = Date.now()

  try {
    const response = await fetch("/api/ai/test-provider", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider }),
    })
    const data = (await response
      .json()
      .catch(() => null)) as ProviderTestData | null
    const elapsedMs = Date.now() - startedAt

    if (response.ok && data?.success) {
      return {
        success: true,
        elapsedMs,
        message: data.message || "模型可用",
        shouldDisable: false,
      }
    }

    if (data?.rawResponse) {
      console.error("[HandyNovel] 模型测试原始响应：", data.rawResponse)
    }
    return {
      success: false,
      elapsedMs,
      message: getProviderTestErrorMessage(data),
      shouldDisable: provider.enabled,
    }
  } catch {
    return {
      success: false,
      elapsedMs: Date.now() - startedAt,
      message: "模型测试请求失败",
      shouldDisable: provider.enabled,
    }
  }
}

function getProviderTestErrorMessage(data: ProviderTestData | null) {
  const message = data?.message || "模型测试失败"
  if (!data?.rawResponse) {
    return message
  }

  const preview = data.rawResponse.trim().replace(/\s+/g, " ").slice(0, 180)
  return `${message}，原始响应已输出到控制台：${preview}`
}
