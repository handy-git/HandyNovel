import { NextResponse } from "next/server"

import { listFactFiles, readJsonFile } from "@/lib/workspace"

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const filePath = searchParams.get("path")

  try {
    if (filePath) {
      const data = await readJsonFile(`事实/${filePath}`)
      return NextResponse.json({ data })
    }

    const files = await listFactFiles()
    return NextResponse.json({ files })
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to read facts",
      },
      { status: 500 }
    )
  }
}
