import { NextResponse } from "next/server"
import { z } from "zod"

import { testConnection } from "@/lib/webdav"

const webdavSchema = z.object({
  enabled: z.boolean().optional().default(true),
  url: z.string(),
  username: z.string(),
  password: z.string(),
})

export async function POST(request: Request) {
  const json = await readJson(request)
  const parsed = webdavSchema.safeParse(json?.webdav)

  if (!parsed.success) {
    return NextResponse.json(
      { connected: false, message: "WebDAV 配置格式不正确" },
      { status: 400 }
    )
  }

  const webdav = normalizeWebDAV(parsed.data)

  if (!hasWebDAVConfig(webdav)) {
    return NextResponse.json(
      { connected: false, message: "请先填写 WebDAV 配置" },
      { status: 400 }
    )
  }

  const connected = await testConnection(webdav)

  return NextResponse.json({
    connected,
    message: connected ? "连接成功" : "连接失败",
  })
}

async function readJson(request: Request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}

function normalizeWebDAV(webdav: z.infer<typeof webdavSchema>) {
  return {
    ...webdav,
    url: webdav.url.trim(),
    username: webdav.username.trim(),
  }
}

function hasWebDAVConfig(webdav: z.infer<typeof webdavSchema>) {
  return Boolean(webdav.url.trim() && webdav.username.trim() && webdav.password)
}
