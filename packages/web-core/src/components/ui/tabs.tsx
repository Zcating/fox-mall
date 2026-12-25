import * as React from "react"
import { cn } from "../../lib/utils"

interface TabsContextValue {
  readonly value: string
  readonly setValue: (next: string) => void
}

const TabsContext = React.createContext<TabsContextValue | null>(null)

function useTabsContext(): TabsContextValue {
  const context = React.useContext(TabsContext)
  if (context === null) throw new Error("Tabs components must be used within Tabs")
  return context
}

interface TabsProps extends Omit<React.ComponentProps<"div">, "defaultValue"> {
  readonly value?: string | undefined
  readonly defaultValue?: string | undefined
  readonly onValueChange?: ((value: string) => void) | undefined
}

function Tabs({ value, defaultValue, onValueChange, className, children, ...props }: TabsProps) {
  const [internalValue, setInternalValue] = React.useState(defaultValue ?? "")
  const controlled = value !== undefined
  const currentValue = controlled ? value : internalValue
  const setValue = React.useCallback(
    (next: string) => {
      if (!controlled) setInternalValue(next)
      onValueChange?.(next)
    },
    [controlled, onValueChange]
  )
  const contextValue = React.useMemo<TabsContextValue>(
    () => ({ value: currentValue, setValue }),
    [currentValue, setValue]
  )
  return (
    <TabsContext.Provider value={contextValue}>
      <div data-slot="tabs" className={cn("flex flex-col gap-3", className)} {...props}>
        {children}
      </div>
    </TabsContext.Provider>
  )
}

function TabsList({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="tabs-list"
      role="tablist"
      className={cn(
        "inline-flex h-9 w-fit items-center justify-center gap-1 rounded-lg bg-muted p-1 text-muted-foreground",
        className
      )}
      {...props}
    />
  )
}

interface TabsTriggerProps extends Omit<React.ComponentProps<"button">, "value"> {
  readonly value: string
}

function TabsTrigger({ value, className, children, onClick, type = "button", ...props }: TabsTriggerProps) {
  const tabs = useTabsContext()
  const active = tabs.value === value
  return (
    <button
      type={type}
      role="tab"
      data-slot="tabs-trigger"
      data-state={active ? "active" : "inactive"}
      aria-selected={active}
      className={cn(
        "inline-flex h-7 items-center justify-center gap-1.5 rounded-md px-2.5 text-sm font-medium whitespace-nowrap transition-colors outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
        active
          ? "bg-background text-foreground shadow-xs"
          : "text-muted-foreground hover:text-foreground",
        className
      )}
      onClick={(event) => {
        onClick?.(event)
        if (event.defaultPrevented) return
        tabs.setValue(value)
      }}
      {...props}
    >
      {children}
    </button>
  )
}

interface TabsContentProps extends Omit<React.ComponentProps<"div">, "value"> {
  readonly value: string
}

function TabsContent({ value, className, children, ...props }: TabsContentProps) {
  const tabs = useTabsContext()
  if (tabs.value !== value) return null
  return (
    <div
      role="tabpanel"
      data-slot="tabs-content"
      data-state="active"
      className={cn("outline-none", className)}
      {...props}
    >
      {children}
    </div>
  )
}

export { Tabs, TabsContent, TabsList, TabsTrigger }
export type { TabsContentProps, TabsProps, TabsTriggerProps }
