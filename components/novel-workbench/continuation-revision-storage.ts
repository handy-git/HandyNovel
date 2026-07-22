import type { ContinuationRevisionSession } from "@/components/novel-workbench/continuation-revision"
import type { StoredContinuationSession } from "@/lib/continuation-session"

let pendingWrite = Promise.resolve()

export async function loadContinuationSession() {
  const response = await fetch("/api/continuation-session")
  if (!response.ok) return null
  const data = (await response.json()) as {
    session?: StoredContinuationSession | null
  }
  return data.session ?? null
}

export async function persistContinuationSession(
  session: ContinuationRevisionSession
) {
  pendingWrite = pendingWrite
    .catch(() => undefined)
    .then(async () => {
      const response = await fetch("/api/continuation-session", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: session.projectId,
          baseUpdatedAt: session.baseUpdatedAt,
          chapterId: session.chapterId,
          plan: session.plan,
          review: session.review,
          versions: session.versions,
          activeVersionIndex: session.activeVersionIndex,
        }),
      })
      if (!response.ok) throw new Error("候选稿暂存失败")
    })
  return pendingWrite
}

export async function removeContinuationSession() {
  pendingWrite = pendingWrite
    .catch(() => undefined)
    .then(async () => {
      const response = await fetch("/api/continuation-session", {
        method: "DELETE",
      })
      if (!response.ok) throw new Error("候选稿清理失败")
    })
  return pendingWrite
}
