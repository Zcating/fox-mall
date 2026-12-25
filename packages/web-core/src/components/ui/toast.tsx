import * as React from "react"
import { cn } from "../../lib/utils"

type ToastTone = "default" | "success" | "error"

interface ToastOptions {
  readonly title?: string | undefined
  readonly description?: string | undefined
  readonly tone?: ToastTone | undefined
}

type ToastInput = string | ToastOptions

interface ToastApi {
  readonly toast: (input: ToastInput) => void
}

interface ToastRecord {
  readonly id: number
  readonly title: string | undefined
  readonly description: string | undefined
  readonly tone: ToastTone
}

interface ToastContextValue extends ToastApi {
  readonly toasts: ReadonlyArray<ToastRecord>
  readonly dismiss: (id: number) => void
  readonly registerViewport: () => () => void
}

const ToastContext = React.createContext<ToastContextValue | null>(null)

const TOAST_DURATION = 3000

const TONE_DOT_CLASS: Record<ToastTone, string> = {
  default: "bg-primary",
  success: "bg-emerald-500",
  error: "bg-destructive"
}

function useToastContext(): ToastContextValue {
  const context = React.useContext(ToastContext)
  if (context === null) throw new Error("useToast must be used within a ToastProvider")
  return context
}

function ToastViewport({
  toasts,
  onDismiss
}: {
  readonly toasts: ReadonlyArray<ToastRecord>
  readonly onDismiss: (id: number) => void
}) {
  if (toasts.length === 0) return null
  return (
    <div
      data-slot="toaster"
      className="pointer-events-none fixed right-4 bottom-4 z-[100] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2"
    >
      {toasts.map((item) => (
        <div
          key={item.id}
          data-slot="toast"
          data-tone={item.tone}
          role="status"
          className="pointer-events-auto flex items-start gap-2 rounded-lg border border-border bg-background px-3 py-2.5 text-sm shadow-lg"
        >
          <span
            aria-hidden="true"
            className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", TONE_DOT_CLASS[item.tone])}
          />
          <div className="min-w-0 flex-1">
            {item.title === undefined ? null : (
              <p className="text-sm font-medium leading-snug text-foreground">{item.title}</p>
            )}
            {item.description === undefined ? null : (
              <p className="text-xs leading-relaxed text-muted-foreground">{item.description}</p>
            )}
          </div>
          <button
            type="button"
            aria-label="关闭"
            className="ml-auto shrink-0 rounded-md p-0.5 text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            onClick={() => onDismiss(item.id)}
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-3.5">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      ))}
    </div>
  )
}

function ToastProvider({ children }: { readonly children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ReadonlyArray<ToastRecord>>([])
  const [hasViewport, setHasViewport] = React.useState(false)
  const idRef = React.useRef(0)
  const timersRef = React.useRef<Set<ReturnType<typeof setTimeout>>>(new Set())

  React.useEffect(() => {
    const timers = timersRef.current
    return () => {
      for (const timer of timers) clearTimeout(timer)
      timers.clear()
    }
  }, [])

  const dismiss = React.useCallback((id: number) => {
    setToasts((previous) => previous.filter((item) => item.id !== id))
  }, [])

  const registerViewport = React.useCallback(() => {
    setHasViewport(true)
    return () => setHasViewport(false)
  }, [])

  const toast = React.useCallback((input: ToastInput) => {
    const normalized = typeof input === "string"
      ? { title: input, description: undefined, tone: "default" as const }
      : { title: input.title, description: input.description, tone: input.tone ?? "default" }
    const id = idRef.current
    idRef.current += 1
    setToasts((previous) => [
      ...previous,
      {
        id,
        title: normalized.title,
        description: normalized.description,
        tone: normalized.tone
      }
    ])
    const timer = setTimeout(() => {
      timersRef.current.delete(timer)
      setToasts((previous) => previous.filter((item) => item.id !== id))
    }, TOAST_DURATION)
    timersRef.current.add(timer)
  }, [])

  const contextValue = React.useMemo<ToastContextValue>(
    () => ({ toast, toasts, dismiss, registerViewport }),
    [toast, toasts, dismiss, registerViewport]
  )

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      {hasViewport || toasts.length === 0 ? null : <ToastViewport toasts={toasts} onDismiss={dismiss} />}
    </ToastContext.Provider>
  )
}

function Toaster() {
  const { toasts, dismiss, registerViewport } = useToastContext()
  React.useEffect(() => registerViewport(), [registerViewport])
  return <ToastViewport toasts={toasts} onDismiss={dismiss} />
}

function useToast(): ToastApi {
  const { toast } = useToastContext()
  return React.useMemo(() => ({ toast }), [toast])
}

export { Toaster, ToastProvider, useToast }
export type { ToastApi, ToastInput, ToastOptions, ToastTone }
