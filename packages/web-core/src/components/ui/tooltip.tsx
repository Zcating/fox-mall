import * as React from "react"
import { cn } from "../../lib/utils"

interface TooltipProps {
  readonly content: string
  readonly children: React.ReactNode
  readonly side?: "top" | "bottom" | undefined
  readonly className?: string | undefined
}

function Tooltip({ content, children, side = "top", className }: TooltipProps) {
  return (
    <span data-slot="tooltip" className="group/tooltip relative inline-flex items-center">
      {children}
      <span
        role="tooltip"
        className={cn(
          "pointer-events-none invisible absolute left-1/2 z-50 w-max max-w-60 -translate-x-1/2 rounded-md border border-border bg-popover px-2 py-1 text-xs leading-snug text-popover-foreground opacity-0 shadow-md transition-opacity group-hover/tooltip:visible group-hover/tooltip:opacity-100 group-focus-within/tooltip:visible group-focus-within/tooltip:opacity-100",
          side === "bottom" ? "top-full mt-1.5" : "bottom-full mb-1.5",
          className
        )}
      >
        {content}
      </span>
    </span>
  )
}

export { Tooltip }
export type { TooltipProps }
