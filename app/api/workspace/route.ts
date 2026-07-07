import { z } from "zod"
import { NextResponse } from "next/server"

import {
  getWorkspaceState,
  removeWorkspacePath,
  setWorkspacePath,
} from "@/lib/desktop-settings"

const workspaceSchema = z.object({
  workspacePath: z.string().min(1),
})

export async function GET() {
  return NextResponse.json(await getWorkspaceState())
}

export async function POST(request: Request) {
  const json = await readJson(request)
  const parsed = workspaceSchema.safeParse(json)

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid workspace path" },
      { status: 400 }
    )
  }

  try {
    return NextResponse.json(await setWorkspacePath(parsed.data.workspacePath))
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Workspace locked" },
      { status: 409 }
    )
  }
}

export async function DELETE(request: Request) {
  const json = await readJson(request)
  const parsed = workspaceSchema.safeParse(json)

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid workspace path" },
      { status: 400 }
    )
  }

  try {
    return NextResponse.json(
      await removeWorkspacePath(parsed.data.workspacePath)
    )
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Workspace locked" },
      { status: 409 }
    )
  }
}

async function readJson(request: Request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}
