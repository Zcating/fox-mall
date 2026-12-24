import type { ReactNode } from "react"
import { cn } from "../../lib/utils"

export function PageHeader({
  title,
  description,
  actions,
  className
}: {
  readonly title: string
  readonly description?: string | undefined
  readonly actions?: ReactNode | undefined
  readonly className?: string | undefined
}) {
  return (
    <div className={cn("mb-5 flex flex-wrap items-end justify-between gap-3", className)}>
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-[-0.01em] text-foreground">{title}</h1>
        {description === undefined ? null : (
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {actions === undefined ? null : <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
