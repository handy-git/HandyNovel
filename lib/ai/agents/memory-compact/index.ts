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
    "任务：梳理当前项目记忆，去重、合并近义条目、压缩过长内容，保留长期影响续写的信息。",
    "输出的是整理后的最终完整记忆，不是增量补丁；每个数组都必须是整理后的最终列表。",
    "数量规则：金手指最多 5 条，只保留核心机制、能力边界和关键代价，不要按每次使用扩展；世界观最多 10 条；约束最多 10 条；风格最多 10 条。当前超过上限时，必须合并压缩到上限以内。",
    "大纲、角色、时间线不设固定数量上限，但必须合并同类项、删除已无用或重复的信息，避免无限增长。",
    "输出列表按长期重要度排序，越核心越靠前；超过上限时优先保留仍会影响后续续写的条目。",
    "不要删除 analyzedChapterIds，不要新增章节事实；只整理已有记忆。角色 id 尽量保持稳定。",
    "重要规则：所有记忆条目（大纲、风格、时间线、伏笔、金手指、世界观、约束）都不能删除，只能新增。如果条目已解决或已废弃，更新其 status 字段，但不要从列表中移除。",
    "记忆条目必须完整填写：text、firstSeen、lastSeen、status、importance。status 只能是中文：进行中、已解决、已废弃；importance 为 1-5。",
    "最近章节仅用于判断 lastSeen 和状态，不要当成新分析任务：",
    JSON.stringify(project?.recentChapters ?? [], null, 2).slice(0, 12000),
    "当前完整记忆：",
    JSON.stringify(memory, null, 2).slice(0, 36000),
    "请只输出以下 JSON：",
    "{",
    '  "mode": "memoryCompact",',
    '  "memory": {',
    '    "summary": "全局状态，120字内",',
    '    "outline": [{ "text": "长期有效的大纲节点", "firstSeen": "首次章节", "lastSeen": "最近章节", "status": "进行中", "importance": 4 }],',
    '    "characters": [{ "id": "稳定短标识", "name": "角色名", "aliases": ["别名"], "role": "定位", "importance": 1, "summary": "人物设定摘要", "appearance": "外貌", "personality": "性格", "motivation": "动机", "relationships": ["关系"], "abilities": ["能力/资源"], "status": "当前状态", "firstSeen": "首次出现章节", "lastSeen": "最近出现章节", "notes": ["备注"] }],',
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
