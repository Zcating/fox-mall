import * as React from "react"
import { cn } from "../../lib/utils"

interface CheckboxProps extends Omit<React.ComponentProps<"input">, "type" | "checked" | "onChange"> {
  readonly checked: boolean
  readonly onCheckedChange?: ((checked: boolean) => void) | undefined
}

function Checkbox({ checked, onCheckedChange, className, ...props }: CheckboxProps) {
  return (
    <span className={cn("relative inline-flex size-4 shrink-0 items-center justify-center align-middle", className)}>
      <input
        type="checkbox"
        data-slot="checkbox"
        checked={checked}
        className="peer size-4 cursor-pointer appearance-none rounded-[4px] border border-input bg-background transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 checked:border-primary checked:bg-primary"
        onChange={(event) => onCheckedChange?.(event.currentTarget.checked)}
        {...props}
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        fill="none"
        className="pointer-events-none absolute size-3 text-primary-foreground opacity-0 transition-opacity peer-checked:opacity-100"
      >
        <path
          d="M3.5 8.5 6.5 11.5 12.5 4.5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  )
}

export { Checkbox }
export type { CheckboxProps }
