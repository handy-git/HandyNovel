import type { SceneKey } from "@/lib/app-settings"

export const sceneOptions: Array<{
  key: SceneKey
  label: string
  description: string
}> = [
  ["factExtract", "事实抽取 Agent", "把当前批次原文整理成结构化事实包。"],
  ["plotAnalyze", "剧情 Agent", "处理大纲推进和剧情摘要。"],
  ["timelineAnalyze", "时间线 Agent", "处理时间线节点、事件顺序和因果承接。"],
  ["characterAnalyze", "角色 Agent", "处理角色身份、关系、能力和状态。"],
  ["settingAnalyze", "设定 Agent", "处理伏笔、金手指、世界观和约束。"],
  ["styleAnalyze", "风格 Agent", "处理文本风格、叙事节奏和表达习惯。"],
  ["memoryCompact", "记忆梳理 Agent", "处理手动或自动记忆梳理。"],
  ["continuePlan", "章节规划 Agent", "处理下一章关键节拍规划。"],
  ["continueDraft", "正文续写 Agent", "处理下一章正文生成。"],
  ["continueReview", "续写自检 Agent", "检查正文承接、设定和计划一致性。"],
  ["continueRevise", "续写修订 Agent", "仅在自检发现严重问题时修订正文。"],
  ["formatCleanup", "格式整理 Agent", "整理章节格式，不修改内容。"],
].map(([key, label, description]) => ({ key, label, description })) as Array<{
  key: SceneKey
  label: string
  description: string
}>

export const promptOptions = sceneOptions.map(
  ({ key, label, description }) => ({
    key,
    label: `${label}提示词`,
    description,
  })
)
