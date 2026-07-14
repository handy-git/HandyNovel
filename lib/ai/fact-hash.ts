import { createHash } from "node:crypto"

export const factExtractorVersion = 3

type FactChapter = {
  id: string
  index: number
  title: string
  content: string
}

export function createChapterFactHash(chapters: FactChapter[]) {
  return createHash("sha256")
    .update(
      JSON.stringify(
        chapters.map((chapter) => ({
          id: chapter.id,
          index: chapter.index,
          title: chapter.title,
          content: chapter.content,
        }))
      )
    )
    .digest("hex")
}
