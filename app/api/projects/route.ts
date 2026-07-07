import { z } from "zod"
import { NextResponse } from "next/server"

import path from "node:path"
import fs from "fs-extra"

import { createProject } from "@/lib/novel"
import { getWorkspaceState } from "@/lib/desktop-settings"
import { listProjects, saveProject } from "@/lib/workspace"

const projectSchema = z.object({
  id: z.string(),
  name: z.string(),
  sourceName: z.string(),
  workspacePath: z.string().optional(),
  importedAt: z.string(),
  updatedAt: z.string(),
  chapters: z.array(
    z.object({
      id: z.string(),
      index: z.number(),
      title: z.string(),
      content: z.string(),
      wordCount: z.number(),
    })
  ),
  sourceChapterCount: z.number().optional(),
  activeChapterId: z.string(),
  memory: z.object({
    summary: z.string(),
    outline: z.array(z.string()),
    characters: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        aliases: z.array(z.string()),
        role: z.string(),
        summary: z.string(),
        appearance: z.string(),
        personality: z.string(),
        motivation: z.string(),
        relationships: z.array(z.string()),
        abilities: z.array(z.string()),
        status: z.string(),
        firstSeen: z.string(),
        lastSeen: z.string(),
        notes: z.array(z.string()),
      })
    ),
    style: z.array(z.string()),
    timeline: z.array(z.string()),
    unresolved: z.array(z.string()),
    goldenFinger: z.array(z.string()),
    worldbuilding: z.array(z.string()),
    constraints: z.array(z.string()),
    analyzedChapterIds: z.array(z.string()),
  }),
  draft: z.object({
    title: z.string(),
    content: z.string(),
  }),
  targetWords: z.number(),
  recentChapterCount: z.number().optional(),
  aiOverrides: z
    .object({
      continuePrompt: z.string().optional(),
      targetWords: z.number().optional(),
      recentChapterCount: z.number().optional(),
      continueChapterCount: z.number().optional(),
    })
    .optional(),
})

const importSchema = z.object({
  txtPath: z.string().min(1),
  targetWords: z.number().optional(),
  recentChapterCount: z.number().optional(),
})

export async function GET() {
  return NextResponse.json({ projects: await listProjects() })
}

export async function POST(request: Request) {
  const json = await readJson(request)
  const imported = importSchema.safeParse(json)

  if (imported.success) {
    if ((await listProjects()).length > 0) {
      return NextResponse.json(
        { error: "Workspace already has a TXT project" },
        { status: 409 }
      )
    }

    const workspace = await getWorkspaceState()
    const txtPath = path.resolve(imported.data.txtPath)
    const relativePath = path.relative(workspace.workspacePath, txtPath)

    if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
      return NextResponse.json(
        { error: "TXT must be inside workspace" },
        { status: 400 }
      )
    }

    const text = await fs.readFile(txtPath, "utf8")
    const created = createProject(path.basename(txtPath), text)
    const project = await saveProject({
      ...created,
      targetWords: imported.data.targetWords ?? created.targetWords,
      recentChapterCount:
        imported.data.recentChapterCount ?? created.recentChapterCount,
    })

    return NextResponse.json({ project })
  }

  const parsed = projectSchema.safeParse(json)

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid project" }, { status: 400 })
  }

  const project = await saveProject(parsed.data)
  return NextResponse.json({ project })
}

async function readJson(request: Request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}
