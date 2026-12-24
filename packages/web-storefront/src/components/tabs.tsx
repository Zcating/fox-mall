import { cn } from "@fox-mall/web-core"

export interface TabItem {
  readonly value: string
  readonly label: string
  readonly count?: number | undefined
}

export interface TabsProps {
  readonly items: ReadonlyArray<TabItem>
  readonly value: string
  readonly onChange: (value: string) => void
  readonly className?: string | undefined
}

export const Tabs = ({ items, value, onChange, className }: TabsProps) => (
  <div
    role="tablist"
    aria-label="标签切换"
    data-testid="tabs"
    className={cn(
      "inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-border/70 bg-muted/60 p-1",
      className
    )}
  >
    {items.map((item) => {
      const selected = item.value === value
      return (
        <button
          key={item.value}
          type="button"
          role="tab"
          aria-selected={selected}
          data-testid={`tab-${item.value}`}
          onClick={() => onChange(item.value)}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-sm font-medium whitespace-nowrap transition-all duration-150 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
            selected
              ? "bg-background text-foreground shadow-xs ring-1 ring-border/70"
              : "text-muted-foreground hover:bg-background/50 hover:text-foreground"
          )}
        >
          {item.label}
          {item.count === undefined ? null : (
            <span
              className={cn(
                "rounded-full px-1.5 text-[11px] leading-4 tabular-nums",
                selected ? "bg-[#3B82F6]/10 text-[#1D4ED8]" : "bg-foreground/6 text-muted-foreground"
              )}
            >
              {item.count}
            </span>
          )}
        </button>
      )
    })}
  </div>
)
