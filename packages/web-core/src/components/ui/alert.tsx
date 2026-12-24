import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../../lib/utils"

const alertVariants = cva("flex items-start gap-2 rounded-lg border px-3 py-2 text-sm leading-relaxed", {
  variants: {
    tone: {
      info: "border-sky-500/25 bg-sky-500/8 text-sky-900",
      success: "border-emerald-500/25 bg-emerald-500/8 text-emerald-900",
      warning: "border-amber-500/30 bg-amber-500/10 text-amber-900",
      error: "border-destructive/30 bg-destructive/8 text-destructive"
    }
  },
  defaultVariants: {
    tone: "info"
  }
})

export interface AlertProps
  extends React.ComponentProps<"div">,
    VariantProps<typeof alertVariants> {}

function Alert({ className, tone = "info", ...props }: AlertProps) {
  return (
    <div
      data-slot="alert"
      role={tone === "error" ? "alert" : "status"}
      className={cn(alertVariants({ tone }), className)}
      {...props}
    />
  )
}

export { Alert, alertVariants }
