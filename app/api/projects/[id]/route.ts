import { NextResponse } from "next/server"

import { loadProject } from "@/lib/workspace"

export async function GET(
  _request: Request,
  context: RouteContext<"/api/projects/[id]">
) {
  const { id } = await context.params
  const project = await loadProject(id)

  if (!project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 })
  }

  return NextResponse.json({ project })
}
