import * as React from "react"
import { cn } from "../../lib/utils"

interface SeparatorProps extends Omit<React.ComponentProps<"div">, "children"> {
  readonly orientation?: "horizontal" | "vertical" | undefined
}

function Separator({ orientation = "horizontal", className, ...props }: SeparatorProps) {
  return (
    <div
      role="separator"
      data-slot="separator"
      data-orientation={orientation}
      aria-orientation={orientation}
      className={cn(
        "shrink-0 bg-border",
        orientation === "vertical" ? "h-full w-px" : "h-px w-full",
        className
      )}
      {...props}
    />
  )
}

export { Separator }
export type { SeparatorProps }
