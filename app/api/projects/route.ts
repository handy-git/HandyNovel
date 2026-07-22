import { z } from "zod"
import { NextResponse } from "next/server"

import path from "node:path"
import fs from "fs-extra"

import {
  characterRoles,
  createProject,
  type NovelProjectInput,
} from "@/lib/novel"
import { getWorkspaceState } from "@/lib/desktop-settings"
import { listProjects, saveProject } from "@/lib/workspace"

const memoryItemSchema = z.object({
  id: z.string().optional(),
  text: z.string().min(1),
  firstSeen: z.string().min(1),
  lastSeen: z.string().min(1),
  status: z.enum(["进行中", "已解决", "已废弃"]),
  importance: z.number().min(1).max(5),
})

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
      uploadedAt: z.string().optional(),
    })
  ),
  sourceChapterCount: z.number().optional(),
  activeChapterId: z.string(),
  memory: z.object({
    summary: z.string(),
    outline: z.array(memoryItemSchema),
    characters: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        aliases: z.array(z.string()),
        role: z.enum(characterRoles),
        disabled: z.boolean().optional(),
        appearanceCount: z.number().int().min(1),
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
    style: z.array(memoryItemSchema),
    timeline: z.array(memoryItemSchema),
    unresolved: z.array(memoryItemSchema),
    goldenFinger: z.array(memoryItemSchema),
    worldbuilding: z.array(memoryItemSchema),
    constraints: z.array(memoryItemSchema),
    analyzedChapterIds: z.array(z.string()),
  }),
  chapterAnalysisCheckpoint: z
    .object({
      sourceHash: z.string().min(1),
      agentResults: z.object({
        plot: z.unknown().optional(),
        timeline: z.unknown().optional(),
        characters: z.unknown().optional(),
        setting: z.unknown().optional(),
        style: z.unknown().optional(),
      }),
    })
    .optional(),
  draft: z.object({
    title: z.string(),
    content: z.string(),
  }),
})

const importSchema = z.object({
  txtPath: z.string().min(1),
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
    const project = await saveProject(created)

    return NextResponse.json({ project })
  }

  const parsed = projectSchema.safeParse(json)

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid project" }, { status: 400 })
  }

  const project = await saveProject(parsed.data as NovelProjectInput)
  return NextResponse.json({ project })
}

async function readJson(request: Request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}
