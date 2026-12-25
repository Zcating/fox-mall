import * as React from "react"
import { cn } from "../../lib/utils"

interface ProgressProps extends Omit<React.ComponentProps<"div">, "children"> {
  readonly value: number
  readonly indicatorClassName?: string | undefined
}

function Progress({ value, className, indicatorClassName, ...props }: ProgressProps) {
  const clamped = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0
  return (
    <div
      data-slot="progress"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      className={cn("h-2 w-full overflow-hidden rounded-full bg-muted", className)}
      {...props}
    >
      <div
        data-slot="progress-indicator"
        className={cn("h-full rounded-full bg-primary transition-[width] duration-200", indicatorClassName)}
        style={{ width: `${clamped}%` }}
      />
    </div>
  )
}

export { Progress }
export type { ProgressProps }
