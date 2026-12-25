import * as React from "react"
import { cn } from "../../lib/utils"

interface SwitchProps extends Omit<React.ComponentProps<"button">, "onChange" | "value"> {
  readonly checked: boolean
  readonly onCheckedChange?: ((checked: boolean) => void) | undefined
}

function Switch({ checked, onCheckedChange, className, onClick, type = "button", ...props }: SwitchProps) {
  return (
    <button
      type={type}
      role="switch"
      data-slot="switch"
      data-state={checked ? "checked" : "unchecked"}
      aria-checked={checked}
      className={cn(
        "inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full px-0.5 transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=unchecked]:bg-input",
        className
      )}
      onClick={(event) => {
        onClick?.(event)
        if (event.defaultPrevented) return
        onCheckedChange?.(!checked)
      }}
      {...props}
    >
      <span
        data-slot="switch-thumb"
        className={cn(
          "pointer-events-none block size-4 rounded-full bg-background shadow-sm transition-transform",
          checked ? "translate-x-4" : "translate-x-0"
        )}
      />
    </button>
  )
}

export { Switch }
export type { SwitchProps }
