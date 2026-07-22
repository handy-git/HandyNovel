import type { NovelProject } from "@/lib/novel"
import type {
  StoredContinuationSession,
  StoredContinuationVersion,
} from "@/lib/continuation-session"

export type ContinuationCandidate = {
  project: NovelProject
  plan?: unknown
  review?: unknown
}

export type ContinuationRevisionVersion = StoredContinuationVersion

export type ContinuationRevisionSession = Omit<
  StoredContinuationSession,
  "updatedAt"
> & {
  status: "ready" | "revising" | "saving"
  providerText: string
  error: string
}

export function createRevisionSession(
  candidate: ContinuationCandidate
): ContinuationRevisionSession {
  const chapter = candidate.project.chapters.at(-1)
  if (!chapter) {
    throw new Error("候选章节不存在")
  }

  return {
    projectId: candidate.project.id,
    baseUpdatedAt: candidate.project.updatedAt,
    chapterId: chapter.id,
    plan: candidate.plan,
    review: candidate.review,
    versions: [
      {
        version: 1,
        instruction: "",
        chapter,
        createdAt: new Date().toISOString(),
      },
    ],
    activeVersionIndex: 0,
    status: "ready",
    providerText: "",
    error: "",
  }
}

export function getActiveRevision(session: ContinuationRevisionSession) {
  return session.versions[session.activeVersionIndex]
}

export function getRevisionDiff(session: ContinuationRevisionSession) {
  const current = getActiveRevision(session)
  const previous = session.versions[session.activeVersionIndex - 1]
  return previous && current
    ? { original: previous.chapter.content, revised: current.chapter.content }
    : null
}
