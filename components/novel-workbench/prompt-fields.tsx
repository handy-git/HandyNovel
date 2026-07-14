"use client"

import { useState } from "react"
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react"

import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { promptOptions } from "@/components/novel-workbench/settings-options"
import type { SceneKey } from "@/lib/app-settings"

export function PromptFields({
  idPrefix,
  prompts,
  onChange,
}: {
  idPrefix: string
  prompts: Record<SceneKey, string>
  onChange: (prompts: Record<SceneKey, string>) => void
}) {
  const [expandedItems, setExpandedItems] = useState<Set<SceneKey>>(new Set())
  const allExpanded = expandedItems.size === promptOptions.length

  function toggleItem(key: SceneKey) {
    setExpandedItems((current) => {
      const next = new Set(current)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }

  return (
    <FieldGroup>
      <div className="flex items-center justify-end gap-1">
        <button
          type="button"
          className="rounded px-2 py-1 text-xs hover:bg-muted"
          onClick={() =>
            setExpandedItems(
              allExpanded
                ? new Set()
                : new Set(promptOptions.map((prompt) => prompt.key))
            )
          }
        >
          {allExpanded ? "全部收起" : "全部展开"}
        </button>
      </div>
      {promptOptions.map((prompt) => {
        const isExpanded = expandedItems.has(prompt.key)
        return (
          <Field key={prompt.key}>
            <div
              className="flex cursor-pointer items-center justify-between gap-2"
              onClick={() => toggleItem(prompt.key)}
            >
              <div>
                <FieldLabel
                  htmlFor={`${idPrefix}-${prompt.key}-prompt`}
                  className="cursor-pointer"
                >
                  {prompt.label}
                </FieldLabel>
                <FieldDescription>{prompt.description}</FieldDescription>
              </div>
              <button type="button" className="rounded p-1 hover:bg-muted">
                {isExpanded ? (
                  <ChevronUpIcon className="size-4" />
                ) : (
                  <ChevronDownIcon className="size-4" />
                )}
              </button>
            </div>
            {isExpanded ? (
              <Textarea
                id={`${idPrefix}-${prompt.key}-prompt`}
                className="min-h-28"
                value={prompts[prompt.key]}
                onChange={(event) =>
                  onChange({
                    ...prompts,
                    [prompt.key]: event.target.value,
                  })
                }
              />
            ) : null}
          </Field>
        )
      })}
    </FieldGroup>
  )
}
