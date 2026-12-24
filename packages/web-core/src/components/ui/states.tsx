import type { ReactNode } from "react"
import { AlertTriangle, Inbox, Loader2, RefreshCw } from "lucide-react"
import { cn } from "../../lib/utils"
import { Button } from "./button"

export function LoadingState({ label = "加载中…", className }: { readonly label?: string; readonly className?: string }) {
  return (
    <div
      data-testid="loading-state"
      role="status"
      className={cn("flex items-center justify-center gap-2 px-4 py-10 text-sm text-muted-foreground", className)}
    >
      <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
      <span>{label}</span>
    </div>
  )
}

export function ErrorState({
  message,
  onRetry,
  className
}: {
  readonly message: string
  readonly onRetry?: (() => void) | undefined
  readonly className?: string | undefined
}) {
  return (
    <div
      data-testid="error-state"
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-8 text-center",
        className
      )}
    >
      <AlertTriangle className="size-5 text-destructive" strokeWidth={1.7} />
      <p className="max-w-md text-sm text-destructive">{message}</p>
      {onRetry === undefined ? null : (
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          <RefreshCw className="size-3.5" strokeWidth={1.7} />
          重试
        </Button>
      )}
    </div>
  )
}

export function EmptyState({
  title,
  description,
  action,
  className
}: {
  readonly title: string
  readonly description?: string | undefined
  readonly action?: ReactNode | undefined
  readonly className?: string | undefined
}) {
  return (
    <div
      data-testid="empty-state"
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-10 text-center",
        className
      )}
    >
      <span className="flex size-9 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Inbox className="size-4" strokeWidth={1.7} />
      </span>
      <p className="text-sm font-medium text-foreground">{title}</p>
      {description === undefined ? null : (
        <p className="max-w-md text-xs text-muted-foreground">{description}</p>
      )}
      {action === undefined ? null : <div className="mt-1">{action}</div>}
    </div>
  )
}
