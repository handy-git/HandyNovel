import { mergeMemory, type Memory } from "@/lib/novel"

export function isMemoryEmpty(memory: Memory) {
  return (
    !memory.summary.trim() &&
    memory.outline.length === 0 &&
    memory.characters.length === 0 &&
    memory.style.length === 0 &&
    memory.timeline.length === 0 &&
    memory.unresolved.length === 0 &&
    memory.goldenFinger.length === 0 &&
    memory.worldbuilding.length === 0 &&
    memory.constraints.length === 0 &&
    memory.analyzedChapterIds.length === 0
  )
}

export function createCompactedMemory(current: Memory, incoming: Memory) {
  // 梳理仅校准已有条目状态，摘要、分析进度和条目集合都不能由模型扩写。
  return mergeMemory(
    current,
    {
      ...incoming,
      summary: current.summary,
      analyzedChapterIds: current.analyzedChapterIds,
    },
    { allowNewItems: false }
  )
}

export function formatMemoryCountChanges(before: Memory, after: Memory) {
  const groups: Array<[string, keyof Memory]> = [
    ["大纲", "outline"],
    ["角色", "characters"],
    ["风格", "style"],
    ["时间线", "timeline"],
    ["伏笔", "unresolved"],
    ["金手指", "goldenFinger"],
    ["世界观", "worldbuilding"],
    ["约束", "constraints"],
  ]
  const changes = groups
    .map(([label, key]) => {
      const beforeCount = Array.isArray(before[key]) ? before[key].length : 0
      const afterCount = Array.isArray(after[key]) ? after[key].length : 0
      return beforeCount === afterCount
        ? ""
        : `${label} ${beforeCount} -> ${afterCount}`
    })
    .filter(Boolean)

  return changes.length > 0 ? changes.join("；") : "数量无变化，已有内容均保留"
}

export function collectMemoryHighlights(memory?: Memory) {
  if (!memory) {
    return []
  }

  const highlights: string[] = []
  if (memory.summary) {
    highlights.push(`摘要：${memory.summary}`)
  }
  highlights.push(
    ...memory.outline.slice(0, 2).map((item) => `大纲：${item.text}`),
    ...memory.characters
      .slice(0, 2)
      .map((item) => `角色：${item.name} ${item.summary || item.role}`),
    ...memory.unresolved.slice(0, 1).map((item) => `伏笔：${item.text}`),
    ...memory.goldenFinger.slice(0, 1).map((item) => `金手指：${item.text}`),
    ...memory.worldbuilding.slice(0, 1).map((item) => `世界观：${item.text}`),
    ...memory.constraints.slice(0, 1).map((item) => `约束：${item.text}`)
  )

  return highlights.filter(Boolean).slice(0, 5)
}
