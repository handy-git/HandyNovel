import { NextResponse } from "next/server"

import {
  getValidFactChapterIds,
  listFactFiles,
  listProjects,
  loadProject,
  readJsonFile,
  readMergedChapterFacts,
} from "@/lib/workspace"

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const filePath = searchParams.get("path")
  const merged = searchParams.get("merged") === "1"
  const status = searchParams.get("status") === "1"

  try {
    if (merged || status) {
      const [summary] = await listProjects()
      const project = summary ? await loadProject(summary.id) : null
      if (!project) {
        return NextResponse.json({ error: "项目不存在" }, { status: 404 })
      }
      const chapters = project.chapters.slice(0, project.sourceChapterCount)
      if (status) {
        return NextResponse.json({
          chapterIds: await getValidFactChapterIds(chapters),
        })
      }
      return NextResponse.json({
        data: await readMergedChapterFacts(chapters),
      })
    }
    if (filePath) {
      const data = await readJsonFile(`事实/${filePath}`)
      return NextResponse.json({ data })
    }

    const files = await listFactFiles()
    return NextResponse.json({ files })
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Failed to read facts",
      },
      { status: 500 }
    )
  }
}
