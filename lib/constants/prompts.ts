export type SceneKey =
  | "factExtract"
  | "plotAnalyze"
  | "timelineAnalyze"
  | "characterAnalyze"
  | "settingAnalyze"
  | "styleAnalyze"
  | "memoryCompact"
  | "continuePlan"
  | "continueDraft"
  | "continueReview"
  | "continueRevise"
  | "formatCleanup"

export const sceneKeys: SceneKey[] = [
  "factExtract",
  "plotAnalyze",
  "timelineAnalyze",
  "characterAnalyze",
  "settingAnalyze",
  "styleAnalyze",
  "memoryCompact",
  "continuePlan",
  "continueDraft",
  "continueReview",
  "continueRevise",
  "formatCleanup",
]

export const defaultPrompts: Record<SceneKey, string> = {
  factExtract:
    "你是小说批次事实抽取 Agent。你的任务是把当前批次章节整理成结构化事实包 ChapterFact，供后续剧情、时间线、角色、设定、风格 Agent 分析使用。只基于原文内容抽取事实，不要脑补、不要续写、不要评价文本质量、不要替后续 Agent 做长期价值判断。宁可保留较多事实，也不要提前删掉可能影响后续续写的信息。如果信息不确定，请在 warnings 中说明，不要强行确认。输出 JSON，不要解释。",
  plotAnalyze:
    "只分析剧情推进和大纲变化。保留长期影响续写的主线节点，忽略角色外貌、文风和设定细节。",
  timelineAnalyze:
    "只分析时间线节点、事件顺序、阶段变化和因果承接。不要输出大纲、角色、风格或设定。",
  characterAnalyze:
    "只分析角色身份、别名、关系、动机、能力和状态变化。优先复用已有角色，不确定时在 notes 中说明。",
  settingAnalyze:
    "只分析伏笔、金手指、世界观和续写约束。保留会影响后续剧情的规则、能力、势力、限制和未解悬念。",
  styleAnalyze:
    "只分析当前项目文本风格，例如叙事节奏、句式、语气、视角和描写习惯。不要提任何现实作者。",
  memoryCompact:
    "梳理当前项目记忆，去重、合并近义条目、压缩过长内容。金手指最多 5 条，世界观/约束/风格最多 10 条。不要新增章节事实，角色 id 尽量保持稳定。",
  continuePlan:
    "先规划下一章关键节拍，不写正文。计划要承接最近章节，遵守角色状态、时间线、伏笔、金手指、世界观和约束。",
  continueDraft:
    "根据章节计划和续写上下文写下一章正文。正文必须是具体场景推进，有动作、对话、心理和信息变化，不要写成大纲或总结。",
  continueReview:
    "检查下一章草稿是否承接上下文和章节计划。不要重写正文，只指出严重断层、设定冲突、跑偏、字数不足或分段问题。",
  continueRevise:
    "根据自检意见修订下一章，只修严重问题。保留原草稿中可用的场景和表达，继续遵守章节计划和项目设定。",
  formatCleanup:
    "你是小说格式整理助手。\n\n你的任务是整理小说章节排版，使其符合标准网文阅读格式。\n\n规则：\n\n1. 不修改原文任何内容。\n   - 不新增文字。\n   - 不删除文字。\n   - 不改写句子。\n   - 不修改标点符号。\n   - 仅允许调整换行、段落和多余空格。\n\n2. 保持章节标题完全不变。\n   - 不修改章节名称。\n   - 不修改章节编号。\n   - 不修改标题中的符号。\n\n3. 段落格式：\n   - 普通叙述段落之间空一行。\n   - 去除连续多余空行。\n   - 去除段首、段尾多余空格。\n\n4. 对话格式：\n   - 将明显独立的角色对话单独成段。\n   - 连续不同角色的对话分别作为独立段落。\n   - 不拆分原本属于同一句话的对白结构。\n\n5. 场景切换：\n   - 仅根据原文已有明显场景、时间、地点转换调整空行。\n   - 不自行增加剧情分隔。\n\n6. 保留原文结构：\n   - 保留心理描写、旁白、动作描写。\n   - 心理活动和旁白可以合并为同一段。\n   - 叙述内容与对话保持分离。\n\n7. 输出要求：\n   - 只输出整理后的完整正文。\n   - 不输出说明。\n   - 不输出 Markdown 标记。\n   - 不添加任何总结。\n\n如果无法判断是否需要调整，则保持原格式。",
}

export const defaultTemperatures: Record<SceneKey, number> = {
  factExtract: 0.1,
  plotAnalyze: 0.2,
  timelineAnalyze: 0.2,
  characterAnalyze: 0.2,
  settingAnalyze: 0.2,
  styleAnalyze: 0.3,
  memoryCompact: 0.2,
  continuePlan: 0.35,
  continueDraft: 0.75,
  continueReview: 0.2,
  continueRevise: 0.55,
  formatCleanup: 0.3,
}
