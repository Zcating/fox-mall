import { Minus, Plus } from "lucide-react"
import { cn } from "@fox-mall/web-core"

export interface StepperProps {
  readonly value: number
  readonly min?: number | undefined
  readonly max?: number | undefined
  readonly onChange: (value: number) => void
  readonly disabled?: boolean | undefined
  readonly size?: "sm" | "md" | undefined
  readonly className?: string | undefined
}

export const Stepper = ({
  value,
  min = 1,
  max,
  onChange,
  disabled = false,
  size = "md",
  className
}: StepperProps) => {
  const canDecrease = !disabled && value > min
  const canIncrease = !disabled && (max === undefined || value < max)
  const buttonClass = cn(
    "flex items-center justify-center rounded-lg text-foreground transition-colors duration-150 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:text-muted-foreground/40",
    size === "sm" ? "size-6" : "size-8"
  )
  const iconClass = size === "sm" ? "size-3" : "size-3.5"
  return (
    <div
      data-testid="stepper"
      className={cn(
        "inline-flex w-fit items-center gap-0.5 rounded-xl border border-border bg-background p-0.5",
        disabled && "opacity-60",
        className
      )}
    >
      <button
        type="button"
        aria-label="减少数量"
        data-testid="stepper-decrement"
        className={buttonClass}
        disabled={!canDecrease}
        onClick={() => {
          if (canDecrease) onChange(Math.max(min, value - 1))
        }}
      >
        <Minus className={iconClass} strokeWidth={2} />
      </button>
      <span
        aria-live="polite"
        data-testid="stepper-value"
        className={cn(
          "text-center font-semibold tabular-nums text-foreground",
          size === "sm" ? "min-w-7 text-xs" : "min-w-10 text-sm"
        )}
      >
        {value}
      </span>
      <button
        type="button"
        aria-label="增加数量"
        data-testid="stepper-increment"
        className={buttonClass}
        disabled={!canIncrease}
        onClick={() => {
          if (canIncrease) onChange(max === undefined ? value + 1 : Math.min(max, value + 1))
        }}
      >
        <Plus className={iconClass} strokeWidth={2} />
      </button>
    </div>
  )
}
