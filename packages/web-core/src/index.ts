export { createApiClient, ApiRequestError, expectData, errorMessageOf, messageOfError, onUnauthorized } from "./api/client"
export type { ApiClientOptions, FoxApiClient, RequestResult } from "./api/client"
export type * from "./api/types"

export { createSessionStore, parseSession, sessionFromLogin, ALL_ROLES } from "./auth/session"
export type { Session, SessionStore, SessionStoreOptions } from "./auth/session"
export { SessionProvider, useSession } from "./auth/SessionProvider"
export type { SessionContextValue, SessionProviderProps } from "./auth/SessionProvider"

export { AuthCover } from "./components/auth/AuthCover"
export type { AuthCoverVariant } from "./components/auth/AuthCover"
export { AuthLayout } from "./components/auth/AuthLayout"
export { AuthLoginPanel } from "./components/auth/AuthLoginPanel"
export type { AuthLoginPanelProps } from "./components/auth/AuthLoginPanel"
export { AppShell, RequireAuth } from "./components/shell/AppShell"
export type { AppShellProps, ShellNavItem } from "./components/shell/AppShell"

export { Button, buttonVariants } from "./components/ui/button"
export type { ButtonProps } from "./components/ui/button"
export { Field, Input, Label, Select, Textarea } from "./components/ui/field"
export { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "./components/ui/card"
export { Badge, badgeVariants } from "./components/ui/badge"
export type { BadgeProps } from "./components/ui/badge"
export { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./components/ui/table"
export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger
} from "./components/ui/dialog"
export { Alert } from "./components/ui/alert"
export { EmptyState, ErrorState, LoadingState } from "./components/ui/states"
export { PageHeader } from "./components/ui/page-header"
export { Tabs, TabsContent, TabsList, TabsTrigger } from "./components/ui/tabs"
export type { TabsContentProps, TabsProps, TabsTriggerProps } from "./components/ui/tabs"
export { Progress } from "./components/ui/progress"
export type { ProgressProps } from "./components/ui/progress"
export { Switch } from "./components/ui/switch"
export type { SwitchProps } from "./components/ui/switch"
export { Checkbox } from "./components/ui/checkbox"
export type { CheckboxProps } from "./components/ui/checkbox"
export { Toaster, ToastProvider, useToast } from "./components/ui/toast"
export type { ToastApi, ToastInput, ToastOptions, ToastTone } from "./components/ui/toast"
export { Separator } from "./components/ui/separator"
export type { SeparatorProps } from "./components/ui/separator"
export { Tooltip } from "./components/ui/tooltip"
export type { TooltipProps } from "./components/ui/tooltip"

export { cn, isRecord } from "./lib/utils"
export {
  bytesToCents,
  formatBps,
  formatCents,
  formatDate,
  formatDateTime,
  makeIdempotencyKey,
  todayUtcDate
} from "./lib/format"
