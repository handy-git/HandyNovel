/** 按服务端约定逐行读取 NDJSON，保留跨数据块的半行直到下个数据块。 */
export async function* readResponseLines(response: Response) {
  if (!response.body) {
    throw new Error("响应内容为空")
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""

  while (true) {
    const { done, value } = await reader.read()
    if (done) {
      return
    }

    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split("\n")
    buffer = lines.pop() ?? ""
    for (const line of lines) {
      if (line.trim()) {
        yield line
      }
    }
  }
}

export async function readResponseError(response: Response) {
  const text = await response.text()
  if (!text.trim()) {
    return ""
  }

  try {
    const data = JSON.parse(text) as { error?: string; message?: string }
    return data.error || data.message || text.slice(0, 200)
  } catch {
    return text.slice(0, 200)
  }
}
