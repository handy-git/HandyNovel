import { NextResponse } from "next/server"

import { storedContinuationSessionSchema } from "@/lib/continuation-session"
import {
  readContinuationSession,
  removeContinuationSession,
  saveContinuationSession,
} from "@/lib/workspace"

export async function GET() {
  return NextResponse.json({ session: await readContinuationSession() })
}

export async function PUT(request: Request) {
  const parsed = storedContinuationSessionSchema.safeParse(
    await readJson(request)
  )
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid session" }, { status: 400 })
  }
  return NextResponse.json({
    session: await saveContinuationSession(parsed.data),
  })
}

export async function DELETE() {
  await removeContinuationSession()
  return new Response(null, { status: 204 })
}

async function readJson(request: Request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}
