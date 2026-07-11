import {
  createChatCompletionText,
  createClient,
  defaultThinking,
  fallbackMemory,
  getProviderById,
  isProviderReady,
  memoryCompactResponseSchema,
  normalizeReturnedMemory,
  parseAiJson,
  type AiResponse,
  type ProjectPayload,
} from "@/lib/ai/shared"
import { getProviderForScene } from "@/lib/app-settings"
import { characterRoles } from "@/lib/novel"
import { getWorkspaceSettings } from "@/lib/workspace-settings"

export async function callMemoryCompact(
  project: ProjectPayload | undefined,
  providerOverrideId?: string
) {
  const settings = await getWorkspaceSettings()
  const provider = providerOverrideId
    ? await getProviderById(providerOverrideId)
    : await getProviderForScene("memoryCompact")

  if (!isProviderReady(provider)) {
    throw new Error("未配置记忆梳理模型，请先检查场景绑定")
  }

  const client = await createClient("memoryCompact", provider)
  const content = await createChatCompletionText(
    client,
    {
      ...defaultThinking,
      model: provider.model,
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content:
            "你是小说项目记忆整理器，只梳理当前项目内部记忆。不要声称模仿任何现实作者。只输出 JSON。",
        },
        {
          role: "user",
          content: memoryCompactPrompt(project, settings.prompts.memoryCompact),
        },
      ],
    },
    "记忆梳理"
  )

  const data = memoryCompactResponseSchema.parse(
    parseAiJson(content, "记忆梳理")
  )

  return {
    ...data,
    memory: normalizeReturnedMemory(data.memory),
  } satisfies AiResponse
}

function memoryCompactPrompt(
  project: ProjectPayload | undefined,
  prompt: string
) {
  const memory = project?.memory ?? fallbackMemory

  return [
    prompt,
    "任务：检查当前项目记忆的状态，只输出需要更新状态的旧条目。",
    "输出是增量补丁；没有变化的数组返回空数组。系统会永久保留未返回的已有内容。",
    "所有记忆分类和角色都没有数量上限，禁止删除、合并、改写或压缩任何已有条目。",
    "不要修改 summary 和 analyzedChapterIds，禁止新增任何记忆或角色。已有记忆只能把 status 更新为进行中、已解决或已废弃。",
    `角色绝对不能删除；角色 role 只能是：${characterRoles.join("、")}。角色 id、importance 和 appearanceCount 必须保持原值，其他字段只有确有依据时才补充，禁止清空已有外貌。`,
    "记忆条目必须完整填写：text、firstSeen、lastSeen、status、importance。status 只能是中文：进行中、已解决、已废弃；importance 为 1-5。",
    "最近章节仅用于判断 lastSeen 和状态，不要当成新分析任务：",
    JSON.stringify(project?.recentChapters ?? [], null, 2).slice(0, 12000),
    "当前完整记忆：",
    JSON.stringify(memory, null, 2),
    "请只输出以下 JSON：",
    "{",
    '  "mode": "memoryCompact",',
    '  "memory": {',
    '    "summary": "全局状态，120字内",',
    '    "outline": [{ "text": "长期有效的大纲节点", "firstSeen": "首次章节", "lastSeen": "最近章节", "status": "进行中", "importance": 4 }],',
    `    "characters": [{ "id": "稳定短标识", "name": "角色名", "aliases": ["别名"], "role": "${characterRoles.join("/")}", "importance": 1, "appearanceCount": 1, "summary": "人物设定摘要", "appearance": "外貌", "personality": "性格", "motivation": "动机", "relationships": ["关系"], "abilities": ["能力/资源"], "status": "当前状态", "firstSeen": "首次出现章节", "lastSeen": "最近出现章节", "notes": ["备注"] }],`,
    '    "style": [{ "text": "文本特征，不提现实作者", "firstSeen": "首次章节", "lastSeen": "最近章节", "status": "进行中", "importance": 3 }],',
    '    "timeline": [{ "text": "时间线节点", "firstSeen": "首次章节", "lastSeen": "最近章节", "status": "进行中", "importance": 4 }],',
    '    "unresolved": [{ "text": "伏笔/悬念", "firstSeen": "埋下章节", "lastSeen": "最近提及章节", "status": "进行中", "importance": 4 }],',
    '    "goldenFinger": [{ "text": "金手指/系统/特殊能力", "firstSeen": "首次章节", "lastSeen": "最近使用章节", "status": "进行中", "importance": 5 }],',
    '    "worldbuilding": [{ "text": "世界观/势力/规则", "firstSeen": "首次章节", "lastSeen": "最近确认章节", "status": "进行中", "importance": 4 }],',
    '    "constraints": [{ "text": "续写约束", "firstSeen": "首次章节", "lastSeen": "最近确认章节", "status": "进行中", "importance": 5 }],',
    '    "analyzedChapterIds": ["已分析章节 id"]',
    "  },",
    '  "note": "简短状态"',
    "}",
  ].join("\n")
}
