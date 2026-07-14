"use client"

import {
  JsonView,
  allExpanded,
  collapseAllNested,
  darkStyles,
} from "react-json-view-lite"
import "react-json-view-lite/dist/index.css"

export function JsonDataView({
  data,
  expanded,
}: {
  data: object
  expanded: boolean
}) {
  return (
    <JsonView
      data={data}
      shouldExpandNode={expanded ? allExpanded : collapseAllNested}
      style={darkStyles}
    />
  )
}
