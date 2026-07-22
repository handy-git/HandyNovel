import { z } from "zod"

const continuationChapterSchema = z.object({
  id: z.string(),
  index: z.number().int().positive(),
  title: z.string(),
  content: z.string(),
  wordCount: z.number().nonnegative(),
  uploadedAt: z.string().optional(),
})

export const storedContinuationSessionSchema = z
  .object({
    projectId: z.string(),
    baseUpdatedAt: z.string(),
    chapterId: z.string(),
    plan: z.unknown().optional(),
    review: z.unknown().optional(),
    versions: z
      .array(
        z.object({
          version: z.number().int().positive(),
          instruction: z.string().max(4000),
          chapter: continuationChapterSchema,
          createdAt: z.string(),
        })
      )
      .min(1)
      .max(10),
    activeVersionIndex: z.number().int().nonnegative(),
    updatedAt: z.string().optional(),
  })
  .refine((session) => session.activeVersionIndex < session.versions.length, {
    path: ["activeVersionIndex"],
    message: "Active version is out of range",
  })

export type StoredContinuationSession = z.infer<
  typeof storedContinuationSessionSchema
>
export type StoredContinuationVersion =
  StoredContinuationSession["versions"][number]
