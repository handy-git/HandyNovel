import { getFocusCharacterPrompt, type ProjectPayload } from "@/lib/ai/shared"
import type { Draft } from "@/lib/novel"

export type ContinuationPrompts = Record<
  "continuePlan" | "continueDraft" | "continueReview" | "continueRevise",
  string
>

export type ChapterPlan = {
  titleHint: string
  goal: string
  opening: string
  keyBeats: string[]
  characterMoves: string[]
  continuityNotes: string[]
  foreshadows: string[]
  avoid: string[]
}

export type DraftReview = {
  pass: boolean
  severity: "low" | "medium" | "high"
  issues: string[]
  revisionAdvice: string
}

const webNovelFormatRules = [
  "格式要求：正文必须使用标准网文小说分段格式，不要把正文连成一大段。",
  "格式要求：自然段之间用空行分隔；对白、动作、心理、场景转换需要分别起段。",
  "格式要求：每段不宜过长，避免连续超过约300字不换段；不要用项目符号或小标题拆正文。",
] as const

export function planContinuationPrompt(
  project: ProjectPayload | undefined,
  prompts: ContinuationPrompts,
  context: unknown
) {
  return [
    prompts.continuePlan,
    "任务：先规划下一章，不要写正文。计划只保留关键节拍，给正文留下发挥空间。",
    "规划必须承接最近章节，遵守角色状态、时间线、伏笔、金手指、世界观和约束。",
    "不要突然引入未铺垫的新设定，不要用总结替代场景推进。",
    "请只输出以下 JSON 结构：",
    "{",
    '  "titleHint": "章节标题建议",',
    '  "goal": "本章核心目标",',
    '  "opening": "开场承接点",',
    '  "keyBeats": ["关键剧情节拍"],',
    '  "characterMoves": ["角色行动或关系推进"],',
    '  "continuityNotes": ["必须承接的上下文"],',
    '  "foreshadows": ["要回收或继续埋下的伏笔"],',
    '  "avoid": ["本章禁止事项"]',
    "}",
    `目标字数：${project?.targetWords ?? 3000}`,
    `参考最近章节数：${project?.recentChapterCount ?? 3}`,
    getFocusCharacterPrompt(project),
    "续写上下文如下：",
    JSON.stringify(context, null, 2).slice(0, 32000),
  ].join("\n")
}

export function draftContinuationPrompt(
  project: ProjectPayload | undefined,
  prompts: ContinuationPrompts,
  context: unknown,
  plan: ChapterPlan
) {
  return [
    prompts.continueDraft,
    "请根据章节计划和续写上下文写下一章正文。",
    "要求：正文必须是具体场景推进，有动作、对话、心理和信息变化；不要写成大纲、总结或说明文。",
    "要求：严格承接上一章结尾，遵守角色状态、时间线、伏笔、金手指、世界观和约束。",
    "要求：允许自然扩写计划，但不得违背计划中的 avoid。",
    ...webNovelFormatRules,
    "请只输出以下 JSON 结构：",
    "{",
    '  "mode": "continue",',
    '  "draft": { "title": "章节标题", "content": "正文" },',
    '  "note": "简短状态"',
    "}",
    `目标字数：${project?.targetWords ?? 3000}`,
    `参考最近章节数：${project?.recentChapterCount ?? 3}`,
    getFocusCharacterPrompt(project),
    "章节计划：",
    JSON.stringify(plan, null, 2),
    "续写上下文如下：",
    JSON.stringify(context, null, 2).slice(0, 32000),
  ].join("\n")
}

export function reviewContinuationPrompt(
  project: ProjectPayload | undefined,
  prompts: ContinuationPrompts,
  context: unknown,
  plan: ChapterPlan,
  draft: Draft
) {
  return [
    prompts.continueReview,
    "任务：检查下一章草稿是否满足续写要求。不要重写正文。",
    "重点检查：是否承接上一章；是否违背角色状态；是否引入未铺垫设定；是否偏离章节计划；是否像总结而不是正文；是否明显不足目标字数；是否缺少标准网文分段。",
    "只有出现严重断层、严重跑偏、严重设定冲突、明显不是正文，或正文连成一大段缺少段落换行时，severity 才能为 high。",
    ...webNovelFormatRules,
    "请只输出以下 JSON 结构：",
    "{",
    '  "pass": true,',
    '  "severity": "low",',
    '  "issues": ["问题列表，没有问题则为空数组"],',
    '  "revisionAdvice": "如需修订，给出明确修订方向；否则写无需修订"',
    "}",
    `目标字数：${project?.targetWords ?? 3000}`,
    "章节计划：",
    JSON.stringify(plan, null, 2),
    "续写上下文摘要：",
    JSON.stringify(context, null, 2).slice(0, 18000),
    "草稿：",
    JSON.stringify(draft, null, 2).slice(0, 36000),
  ].join("\n")
}

export function reviseContinuationPrompt(
  project: ProjectPayload | undefined,
  prompts: ContinuationPrompts,
  context: unknown,
  plan: ChapterPlan,
  draft: Draft,
  review: DraftReview
) {
  return [
    prompts.continueRevise,
    "请根据自检意见修订下一章。保留原草稿中可用的场景和表达，只修严重问题。",
    "修订必须继续遵守章节计划、最近章节、角色状态、时间线、伏笔、金手指、世界观和约束。",
    ...webNovelFormatRules,
    "请只输出以下 JSON 结构：",
    "{",
    '  "mode": "continue",',
    '  "draft": { "title": "章节标题", "content": "修订后的正文" },',
    '  "note": "简短状态"',
    "}",
    `目标字数：${project?.targetWords ?? 3000}`,
    "章节计划：",
    JSON.stringify(plan, null, 2),
    "自检意见：",
    JSON.stringify(review, null, 2),
    "续写上下文摘要：",
    JSON.stringify(context, null, 2).slice(0, 18000),
    "原草稿：",
    JSON.stringify(draft, null, 2).slice(0, 36000),
  ].join("\n")
}

export function streamContinuePrompt(
  project: ProjectPayload | undefined,
  prompts: ContinuationPrompts,
  context: unknown,
  plan: ChapterPlan
) {
  return [
    prompts.continueDraft,
    `目标字数：${project?.targetWords ?? 3000}`,
    `参考最近章节数：${project?.recentChapterCount ?? 3}`,
    getFocusCharacterPrompt(project),
    "请根据章节计划和续写上下文写下一章正文。",
    "要求：正文必须是具体场景推进，有动作、对话、心理和信息变化；不要写成大纲、总结或说明文。",
    "要求：严格承接上一章结尾，遵守角色状态、时间线、伏笔、金手指、世界观和约束。",
    ...webNovelFormatRules,
    "输出格式：第一行章节标题，空一行后输出正文；正文段落之间继续用空行分隔。不要输出 JSON，不要解释。",
    "章节计划：",
    JSON.stringify(plan, null, 2),
    "续写上下文如下：",
    JSON.stringify(context, null, 2).slice(0, 32000),
  ].join("\n")
}

export function streamRevisePrompt(
  project: ProjectPayload | undefined,
  prompts: ContinuationPrompts,
  context: unknown,
  plan: ChapterPlan,
  draft: Draft,
  review: DraftReview
) {
  return [
    prompts.continueRevise,
    "请根据自检意见修订下一章。保留原草稿中可用的场景和表达，只修严重问题。",
    "修订必须继续遵守章节计划、最近章节、角色状态、时间线、伏笔、金手指、世界观和约束。",
    ...webNovelFormatRules,
    "输出格式：第一行章节标题，空一行后输出修订后的正文；正文段落之间继续用空行分隔。不要输出 JSON，不要解释。",
    `目标字数：${project?.targetWords ?? 3000}`,
    "章节计划：",
    JSON.stringify(plan, null, 2),
    "自检意见：",
    JSON.stringify(review, null, 2),
    "续写上下文摘要：",
    JSON.stringify(context, null, 2).slice(0, 18000),
    "原草稿：",
    JSON.stringify(draft, null, 2).slice(0, 36000),
  ].join("\n")
}

export function streamManualRevisePrompt(
  project: ProjectPayload | undefined,
  prompts: ContinuationPrompts,
  context: unknown,
  draft: Draft,
  instruction: string,
  plan?: unknown,
  review?: unknown
) {
  return [
    prompts.continueRevise,
    "任务：根据人工修订意见修改当前候选稿。",
    "人工意见优先于原章节规划和自动审查意见，但仍须遵守已确认的角色状态、时间线、世界观和项目约束。",
    "只修改人工意见涉及的内容，未涉及部分尽量保持不变，不要解释修订过程。",
    ...webNovelFormatRules,
    "输出格式：第一行章节标题，空一行后输出完整正文；正文段落之间继续用空行分隔。不要输出 JSON。",
    `目标字数：${project?.targetWords ?? 3000}`,
    "人工修订意见：",
    instruction,
    "原章节规划：",
    JSON.stringify(plan ?? null, null, 2),
    "自动审查意见：",
    JSON.stringify(review ?? null, null, 2),
    "续写上下文摘要：",
    JSON.stringify(context, null, 2).slice(0, 18000),
    "当前候选稿：",
    JSON.stringify(draft, null, 2).slice(0, 36000),
  ].join("\n")
}
