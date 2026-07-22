import { NextResponse } from "next/server"
import { z } from "zod"

import {
  callFactExtract,
  callChapterAnalyze,
  chapterAgentKeys,
  streamChapterAnalyze,
} from "@/lib/ai/agents/chapter-analyze"
import {
  callContinuation,
  streamContinuation,
} from "@/lib/ai/agents/continuation"
import { streamManualRevision } from "@/lib/ai/agents/continuation/manual-revision"
import { streamFormatCleanup } from "@/lib/ai/agents/format-cleanup"
import {
  mockContinue,
  projectPayloadSchema,
  savedChapterFactSchema,
  type AiResponse,
} from "@/lib/ai/shared"
import { appendAnalyzeLog } from "@/lib/workspace"

const requestSchema = z.object({
  mode: z.enum([
    "factExtract",
    "chapterAnalyze",
    "continue",
    "manualRevise",
    "formatCleanup",
  ]),
  project: projectPayloadSchema.optional(),
  stream: z.boolean().optional(),
  agents: z.array(z.enum(chapterAgentKeys)).optional(),
  agentResults: z.record(z.string(), z.unknown()).optional(),
  chapterFact: savedChapterFactSchema.optional(),
  countCharacterAppearances: z.boolean().optional(),
  providerOverrideId: z.string().optional(),
  chapter: z
    .object({
      id: z.string(),
      title: z.string(),
      content: z.string(),
    })
    .optional(),
  existingResults: z
    .object({
      plan: z.unknown().optional(),
      draft: z
        .object({
          title: z.string(),
          content: z.string(),
        })
        .optional(),
      review: z.unknown().optional(),
    })
    .optional(),
  instruction: z.string().trim().min(1).max(4000).optional(),
  draft: z
    .object({
      title: z.string(),
      content: z.string(),
    })
    .optional(),
  plan: z.unknown().optional(),
  review: z.unknown().optional(),
})

export async function POST(request: Request) {
  const json = await readJson(request)
  const parsed = requestSchema.safeParse(json)

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 })
  }

  const mode = parsed.data.mode
  const { project } = parsed.data

  if (mode === "formatCleanup" && parsed.data.chapter) {
    return streamFormatCleanup(
      parsed.data.chapter,
      parsed.data.providerOverrideId
    )
  }

  if (mode === "continue" && parsed.data.stream) {
    return streamContinuation(
      project,
      parsed.data.providerOverrideId,
      parsed.data.existingResults as {
        plan?: {
          titleHint: string
          goal: string
          opening: string
          keyBeats: string[]
          characterMoves: string[]
          continuityNotes: string[]
          foreshadows: string[]
          avoid: string[]
        }
        draft?: { title: string; content: string }
        review?: {
          pass: boolean
          severity: "low" | "medium" | "high"
          issues: string[]
          revisionAdvice: string
        }
      }
    )
  }

  if (
    mode === "manualRevise" &&
    parsed.data.stream &&
    parsed.data.draft &&
    parsed.data.instruction
  ) {
    return streamManualRevision(
      project,
      parsed.data.draft,
      parsed.data.instruction,
      parsed.data.plan,
      parsed.data.review,
      parsed.data.providerOverrideId
    )
  }
  if (mode === "manualRevise") {
    return NextResponse.json(
      { error: "Invalid manual revision payload" },
      { status: 400 }
    )
  }

  if (mode === "chapterAnalyze" && parsed.data.stream) {
    return streamChapterAnalyze(
      project,
      parsed.data.agents,
      parsed.data.agentResults,
      parsed.data.providerOverrideId,
      parsed.data.chapterFact,
      parsed.data.countCharacterAppearances
    )
  }

  if (mode === "factExtract") {
    try {
      return NextResponse.json(
        await callFactExtract(project, parsed.data.providerOverrideId)
      )
    } catch (error) {
      return NextResponse.json(
        {
          error: error instanceof Error ? error.message : "事实提取失败",
        },
        { status: 502 }
      )
    }
  }

  let data: AiResponse

  try {
    if (mode === "chapterAnalyze") {
      data = await callChapterAnalyze(
        project,
        parsed.data.agents,
        parsed.data.agentResults,
        parsed.data.providerOverrideId,
        parsed.data.chapterFact,
        parsed.data.countCharacterAppearances
      )
    } else {
      data = await callContinuation(project, parsed.data.providerOverrideId)
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "AI 调用失败，请检查模型配置"

    if (mode === "chapterAnalyze") {
      return NextResponse.json({ error: message }, { status: 502 })
    }

    data = {
      ...mockContinue(project),
      note: message,
    }
  }

  if (mode === "chapterAnalyze") {
    const chapters =
      project?.chapters && project.chapters.length > 0
        ? project.chapters
        : project?.chapter
          ? [project.chapter]
          : []
    await appendAnalyzeLog({
      projectId: project?.id,
      chapters,
      chapterId: chapters.map((chapter) => chapter.id).join(","),
      chapterTitle:
        chapters.length > 1
          ? `第${chapters[0]?.index ?? "?"}-${chapters.at(-1)?.index ?? "?"}章`
          : chapters[0]?.title,
      response: data,
    }).catch(() => undefined)
  }

  return NextResponse.json(data)
}

async function readJson(request: Request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}
