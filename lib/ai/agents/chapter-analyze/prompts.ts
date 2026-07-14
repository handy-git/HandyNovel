import { characterRoles } from "@/lib/novel"
import type { SceneKey } from "@/lib/app-settings"
import {
  fallbackMemory,
  formatPromptMemoryItems,
  type ProjectPayload,
  type SavedChapterFact,
} from "@/lib/ai/shared"

export function getProjectChapters(project: ProjectPayload | undefined) {
  if (project?.chapters?.length) {
    return project.chapters
  }
  return project?.chapter ? [project.chapter] : []
}

export function chapterFactPrompt(
  project: ProjectPayload | undefined,
  prompts: Record<SceneKey, string>
) {
  const chapters = getProjectChapters(project)

  return [
    prompts.factExtract,
    "抽取原则：",
    "1. summary 写本批次整体发生了什么，控制在 200 字内。",
    "2. events 记录本批次主要事件、冲突、选择、结果和状态变化。",
    "3. timeline 记录明确或隐含的事件顺序、时间推进、阶段变化和因果承接。",
    "4. characters 只记录本批次实际出场的重要角色，包括类型、身份、别名、外貌、关系、动机、能力、资源、伤势、位置、情绪、立场和状态变化；仅被提及不计入出场。",
    `5. role 只能从系统角色类型中选择：${characterRoles.join("、")}；appearance 必须优先提取原文中的五官、体型、发型、衣着和辨识特征，原文没有则留空，禁止编造；appearanceCount 统计角色在本批次实际出场的次数。`,
    "6. settings 记录组织、地点、势力、规则、功法、物品、资源、制度、任务、契约等设定事实。",
    "7. foreshadows 记录伏笔、悬念、未解问题、隐藏身份、异常细节、未来承诺和可能回收点。",
    "8. goldenFinger 记录系统、特殊能力、外挂、血脉、天赋、法宝、技能、资源优势及其限制。",
    "9. worldbuilding 记录世界观、势力结构、修炼体系、等级体系、地理、历史、经济、社会规则。",
    "10. constraints 记录后续续写必须遵守的硬约束，例如角色不能知道的信息、能力限制、关系状态、时间地点、承诺、伤势、资源消耗。",
    "11. style 记录本批次可观察到的文本风格事实，例如视角、叙事节奏、对白比例、爽点节奏、句式、常用描写方式。不要提任何现实作者。",
    "12. warnings 记录原文中疑似矛盾、缺失、跳章、称谓不一致、角色身份不确定、时间线不清等问题。",
    "输出要求：只输出 JSON，不要解释，不要使用 Markdown。所有字段必须存在，没有内容则返回空数组或空字符串。数组元素使用简短但完整的中文句子。不要输出原文大段摘抄。",
    "当前批次章节：",
    JSON.stringify(chapters, null, 2),
    "请只输出以下 JSON：",
    "{",
    '  "summary": "本批次整体摘要，200字内",',
    '  "events": ["事件事实"],',
    '  "timeline": ["时间线/因果顺序事实"],',
    '  "characters": [{',
    '    "name": "角色名",',
    '    "aliases": ["别名"],',
    `    "role": "${characterRoles.join("/")}",`,
    '    "appearance": "原文明示的外貌描写，无则为空字符串",',
    '    "appearanceCount": 1,',
    '    "changes": ["本批次状态变化"],',
    '    "relationships": ["关系变化"],',
    '    "abilities": ["能力/资源/限制"],',
    '    "status": "批次结束时状态"',
    "  }],",
    '  "settings": ["设定事实"],',
    '  "foreshadows": ["伏笔/悬念/未解问题"],',
    '  "goldenFinger": ["金手指/特殊能力/资源优势及限制"],',
    '  "worldbuilding": ["世界观/势力/等级/规则"],',
    '  "constraints": ["后续续写必须遵守的约束"],',
    '  "style": ["文本风格事实"],',
    '  "warnings": ["疑似问题或不确定信息"]',
    "}",
  ].join("\n")
}

export function plotAgentPrompt(
  project: ProjectPayload | undefined,
  prompts: Record<SceneKey, string>,
  chapterFact: SavedChapterFact | null
) {
  const memory = project?.memory ?? fallbackMemory

  return [
    prompts.plotAnalyze,
    "任务：把当前批次章节作为一个整体，分析剧情推进和大纲变化，输出本批次合并后的增量，不要重写完整项目记忆。",
    "记忆条目必须完整填写：text、firstSeen、lastSeen、status、importance。status 只能是中文：进行中、已解决、已废弃；importance 为 1-5。",
    "重要规则：旧的大纲条目如果已解决或已废弃，更新其 status 字段；新增条目要克制，只添加对后续续写有重要影响的大纲节点，不要添加细枝末节。",
    "已有完整剧情记忆：",
    JSON.stringify(
      {
        摘要: memory.summary,
        大纲: formatPromptMemoryItems(memory.outline),
      },
      null,
      2
    ),
    "当前批次事实包：",
    JSON.stringify(chapterFact, null, 2),
    "请只输出以下 JSON：",
    "{",
    '  "summary": "本批次后项目全局状态，120字内",',
    '  "outline": [{ "text": "长期有效的大纲节点", "firstSeen": "首次章节", "lastSeen": "最近章节", "status": "进行中", "importance": 4 }],',
    '  "note": "简短状态"',
    "}",
  ].join("\n")
}

export function timelineAgentPrompt(
  project: ProjectPayload | undefined,
  prompts: Record<SceneKey, string>,
  chapterFact: SavedChapterFact | null
) {
  const memory = project?.memory ?? fallbackMemory

  return [
    prompts.timelineAnalyze,
    "任务：把当前批次章节作为一个整体，分析时间线节点、事件顺序、阶段变化和因果承接，输出本批次合并后的增量。",
    "记忆条目必须完整填写：text、firstSeen、lastSeen、status、importance。status 只能是中文：进行中、已解决、已废弃；importance 为 1-5。",
    "重要规则：旧的时间线条目如果已解决或已废弃，更新其 status 字段；新增条目要克制，只添加对后续续写有重要影响的时间线节点，不要添加细枝末节。",
    "已有完整时间线记忆：",
    JSON.stringify(
      {
        时间线: formatPromptMemoryItems(memory.timeline),
      },
      null,
      2
    ),
    "当前批次事实包：",
    JSON.stringify(chapterFact, null, 2),
    "请只输出以下 JSON：",
    "{",
    '  "timeline": [{ "text": "时间线节点", "firstSeen": "首次章节", "lastSeen": "最近章节", "status": "进行中", "importance": 4 }],',
    '  "note": "简短状态"',
    "}",
  ].join("\n")
}

export function characterAgentPrompt(
  project: ProjectPayload | undefined,
  prompts: Record<SceneKey, string>,
  chapterFact: SavedChapterFact | null
) {
  const memory = project?.memory ?? fallbackMemory

  return [
    prompts.characterAnalyze,
    "任务：把当前批次章节作为一个整体，分析角色信息，只输出本批次实际出场的角色增量。",
    "优先复用已有角色 id/name/aliases；不确定同一人时在 notes 中说明，不要硬合并。",
    `role 只能从系统角色类型中选择：${characterRoles.join("、")}。`,
    "appearance 必须保留已有外貌，并补充当前原文明示的五官、体型、发型、衣着和辨识特征；原文没有新描写时复用已有内容，禁止编造。",
    "appearanceCount 必须填写角色在当前批次实际出场的次数，仅被提及不计数。",
    "已有角色索引：",
    JSON.stringify(
      memory.characters
        .filter((character) => !character.disabled)
        .map((character) => ({
          id: character.id,
          name: character.name,
          aliases: character.aliases,
          role: character.role,
          appearanceCount: character.appearanceCount,
          summary: character.summary,
          appearance: character.appearance,
          status: character.status,
          lastSeen: character.lastSeen,
        })),
      null,
      2
    ),
    "当前批次事实包：",
    JSON.stringify(chapterFact, null, 2),
    "请只输出以下 JSON：",
    "{",
    '  "characters": [{',
    '    "id": "稳定短标识，已有角色必须复用原 id",',
    '    "name": "角色名",',
    '    "aliases": ["别名"],',
    `    "role": "${characterRoles.join("/")}",`,
    '    "appearanceCount": 1,',
    '    "summary": "人物设定摘要",',
    '    "appearance": "外貌",',
    '    "personality": "性格",',
    '    "motivation": "动机",',
    '    "relationships": ["关系"],',
    '    "abilities": ["能力/资源"],',
    '    "status": "当前状态",',
    '    "firstSeen": "首次出现章节",',
    '    "lastSeen": "最近出现章节",',
    '    "notes": ["备注"]',
    "  }],",
    '  "note": "简短状态"',
    "}",
  ].join("\n")
}

export function settingAgentPrompt(
  project: ProjectPayload | undefined,
  prompts: Record<SceneKey, string>,
  chapterFact: SavedChapterFact | null
) {
  const memory = project?.memory ?? fallbackMemory

  return [
    prompts.settingAnalyze,
    "任务：把当前批次章节作为一个整体，分析伏笔、金手指、世界观和续写约束，输出本批次合并后的增量。",
    "记忆条目必须完整填写：text、firstSeen、lastSeen、status、importance。status 只能是中文：进行中、已解决、已废弃；importance 为 1-5。",
    "重要规则：旧的条目如果已解决或已废弃，更新其 status 字段；新增条目要克制，只添加对后续续写有重要影响的设定，不要添加细枝末节。伏笔被使用后更新为已解决；约束被废弃后更新为已废弃。",
    "已有轻量设定记忆：",
    JSON.stringify(
      {
        伏笔: formatPromptMemoryItems(memory.unresolved),
        金手指: formatPromptMemoryItems(memory.goldenFinger),
        世界观: formatPromptMemoryItems(memory.worldbuilding),
        约束: formatPromptMemoryItems(memory.constraints),
      },
      null,
      2
    ),
    "当前批次事实包：",
    JSON.stringify(chapterFact, null, 2),
    "请只输出以下 JSON：",
    "{",
    '  "unresolved": [{ "text": "伏笔/悬念", "firstSeen": "埋下章节", "lastSeen": "最近提及章节", "status": "进行中", "importance": 4 }],',
    '  "goldenFinger": [{ "text": "金手指/系统/特殊能力", "firstSeen": "首次章节", "lastSeen": "最近使用章节", "status": "进行中", "importance": 5 }],',
    '  "worldbuilding": [{ "text": "世界观/势力/规则", "firstSeen": "首次章节", "lastSeen": "最近确认章节", "status": "进行中", "importance": 4 }],',
    '  "constraints": [{ "text": "续写约束", "firstSeen": "首次章节", "lastSeen": "最近确认章节", "status": "进行中", "importance": 5 }],',
    '  "note": "简短状态"',
    "}",
  ].join("\n")
}

export function styleAgentPrompt(
  project: ProjectPayload | undefined,
  prompts: Record<SceneKey, string>,
  chapterFact: SavedChapterFact | null
) {
  const memory = project?.memory ?? fallbackMemory

  return [
    prompts.styleAnalyze,
    "任务：把当前批次章节作为一个整体，分析文本风格，输出本批次合并后的风格增量。",
    "文本风格只能描述当前项目文本特征，不要提任何现实作者。",
    "记忆条目必须完整填写：text、firstSeen、lastSeen、status、importance。status 只能是中文：进行中、已解决、已废弃；importance 为 1-5。",
    "重要规则：旧的风格条目如果已废弃，更新其 status 字段；新增条目要克制，只添加对后续续写有重要影响的风格特征，不要添加细枝末节。",
    "已有轻量风格记忆：",
    JSON.stringify(
      {
        风格: formatPromptMemoryItems(memory.style),
      },
      null,
      2
    ),
    "当前批次事实包：",
    JSON.stringify(chapterFact, null, 2),
    "请只输出以下 JSON：",
    "{",
    '  "style": [{ "text": "文本特征，不提现实作者", "firstSeen": "首次章节", "lastSeen": "最近章节", "status": "进行中", "importance": 3 }],',
    '  "note": "简短状态"',
    "}",
  ].join("\n")
}
