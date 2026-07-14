"use client"

import { useEffect } from "react"

export function useCloseOnOutsideClick(
  open: boolean,
  rootRef: { current: HTMLElement | null },
  onClose: () => void
) {
  useEffect(() => {
    if (!open) {
      return
    }

    function handlePointerDown(event: PointerEvent) {
      const target = event.target
      if (target instanceof Node && rootRef.current?.contains(target)) {
        return
      }
      onClose()
    }

    document.addEventListener("pointerdown", handlePointerDown)
    return () => document.removeEventListener("pointerdown", handlePointerDown)
  }, [onClose, open, rootRef])
}
