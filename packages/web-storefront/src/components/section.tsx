import type { ReactNode } from "react"
import { cn } from "@fox-mall/web-core"

export interface SectionProps {
  readonly title: string
  readonly description?: string | undefined
  readonly action?: ReactNode | undefined
  readonly children: ReactNode
  readonly className?: string | undefined
}

export const Section = ({ title, description, action, children, className }: SectionProps) => (
  <section className={cn("flex flex-col gap-5", className)}>
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-[5px] h-[18px] w-1 shrink-0 rounded-full bg-linear-to-b from-[#3B82F6] to-[#0E9F9B]"
        />
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-[-0.01em] text-foreground sm:text-xl">{title}</h2>
          {description === undefined ? null : (
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          )}
        </div>
      </div>
      {action === undefined ? null : <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
    {children}
  </section>
)
