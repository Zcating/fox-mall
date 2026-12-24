import { useEffect, useState, type ReactNode } from "react"
import { Link, useNavigate, useRouterState } from "@tanstack/react-router"
import { LogOut, PanelLeftClose, PanelLeftOpen, type LucideIcon } from "lucide-react"
import { motion } from "motion/react"
import { useSession } from "../../auth/SessionProvider"
import { cn } from "../../lib/utils"
import { Button } from "../ui/button"
import { LoadingState } from "../ui/states"

export interface ShellNavItem {
  readonly to: string
  readonly label: string
  readonly icon: LucideIcon
}

export interface AppShellProps {
  readonly brandTitle: string
  readonly brandSubtitle: string
  readonly nav: ReadonlyArray<ShellNavItem>
  readonly children: ReactNode
}

const SIDEBAR_KEY = "fox-mall.sidebar.collapsed"

const readCollapsed = (): boolean => {
  try {
    return globalThis.localStorage?.getItem(SIDEBAR_KEY) === "1"
  } catch {
    return false
  }
}

const writeCollapsed = (collapsed: boolean): void => {
  try {
    globalThis.localStorage?.setItem(SIDEBAR_KEY, collapsed ? "1" : "0")
  } catch {
    return
  }
}

const isActivePath = (itemPath: string, currentPath: string): boolean =>
  itemPath === "/" ? currentPath === "/" : currentPath === itemPath || currentPath.startsWith(`${itemPath}/`)

const BrandTile = ({ className }: { readonly className?: string }) => (
  <span
    aria-hidden="true"
    className={cn(
      "flex size-[34px] shrink-0 items-center justify-center rounded-[10px] bg-linear-to-br from-[#3B82F6] to-[#0E9F9B] text-[15px] font-bold text-white",
      className
    )}
  >
    狐
  </span>
)

export const RequireAuth = ({ children }: { readonly children: ReactNode }) => {
  const { session, authReady } = useSession()
  if (!authReady) {
    return (
      <div className="flex h-dvh items-center justify-center">
        <LoadingState label="正在验证登录状态…" />
      </div>
    )
  }
  if (session === undefined) {
    return <NavigateToLogin />
  }
  return <>{children}</>
}

const NavigateToLogin = () => {
  const navigate = useNavigate()
  useEffect(() => {
    void navigate({ to: "/login", replace: true })
  }, [navigate])
  return (
    <div className="flex h-dvh items-center justify-center">
      <LoadingState label="正在前往登录页…" />
    </div>
  )
}

export const AppShell = ({ brandTitle, brandSubtitle, nav, children }: AppShellProps) => {
  const { session, logout } = useSession()
  const navigate = useNavigate()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const [collapsed, setCollapsed] = useState<boolean>(() => readCollapsed())

  const activeItem = nav.find((item) => isActivePath(item.to, pathname))
  const actor = session?.actor
  const tenant = session?.tenant
  const initial = actor?.name.slice(0, 1).toUpperCase() ?? "狐"

  const toggleSidebar = () => {
    const next = !collapsed
    setCollapsed(next)
    writeCollapsed(next)
  }

  const handleLogout = () => {
    logout()
    void navigate({ to: "/login", replace: true })
  }

  return (
    <div className="flex min-h-screen" data-testid="app-shell">
      <aside
        id="app-sidebar"
        data-testid="app-sidebar"
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 md:flex",
          collapsed ? "w-[64px]" : "w-[218px]"
        )}
      >
        <div
          className={cn(
            "flex h-14 items-center border-b border-sidebar-border",
            collapsed ? "justify-center px-0" : "gap-2.5 px-4"
          )}
        >
          <BrandTile />
          {collapsed ? null : (
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm leading-normal font-bold tracking-[.2px]">{brandTitle}</p>
              <p className="mt-px truncate text-[11px] text-muted-foreground">{brandSubtitle}</p>
            </div>
          )}
        </div>

        <nav
          aria-label="主导航"
          className="flex-1 overflow-y-auto px-2.5 pt-3 pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:w-0"
        >
          <ul className="flex flex-col gap-0.5">
            {nav.map((item) => {
              const active = isActivePath(item.to, pathname)
              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    data-testid={`nav-${item.to.replace(/^\//, "").replace(/\//g, "-")}`}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      "relative flex items-center rounded-[9px] px-2.5 py-[9px] text-[13px] leading-normal transition-colors duration-150",
                      collapsed ? "justify-center gap-0 px-0" : "gap-2.5",
                      active
                        ? "font-semibold text-sidebar-accent-foreground"
                        : "text-sidebar-foreground hover:bg-sidebar-accent/60"
                    )}
                  >
                    {active ? (
                      <motion.span
                        layoutId="app-sidebar-active"
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 z-0 bg-sidebar-accent"
                        style={{ borderRadius: 9 }}
                        transition={{ type: "spring", stiffness: 420, damping: 34 }}
                      />
                    ) : null}
                    <item.icon
                      className={cn("relative z-10 size-4 shrink-0", active ? "opacity-100" : "opacity-80")}
                      strokeWidth={1.7}
                    />
                    {collapsed ? null : <span className="relative z-10 truncate">{item.label}</span>}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>

        <div className={cn("border-t border-sidebar-border", collapsed ? "px-0 py-3" : "px-3.5 py-3")}>
          <div className={cn("flex items-center", collapsed ? "justify-center" : "gap-2.5")}>
            <span className="flex size-[30px] shrink-0 items-center justify-center rounded-full bg-sidebar-accent text-xs font-semibold text-sidebar-accent-foreground">
              {initial}
            </span>
            {collapsed ? null : (
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12.5px] font-semibold" data-testid="sidebar-user-name">
                  {actor?.name ?? "-"}
                </p>
                <p className="truncate text-[11px] text-muted-foreground" data-testid="sidebar-tenant-name">
                  {tenant?.name ?? "-"}
                </p>
              </div>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size={collapsed ? "icon-sm" : "sm"}
            data-testid="sidebar-logout"
            title="退出登录"
            aria-label="退出登录"
            onClick={handleLogout}
            className={cn(
              "text-muted-foreground",
              collapsed ? "mx-auto mt-2.5" : "mt-2.5 w-full justify-start"
            )}
          >
            <LogOut className="size-4" strokeWidth={1.7} />
            {collapsed ? null : <span>退出登录</span>}
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background/85 px-4 backdrop-blur-md">
          <div className="flex items-center gap-2 md:hidden">
            <BrandTile className="size-7 rounded-lg text-xs" />
            <span className="text-sm font-semibold">{brandTitle}</span>
          </div>
          <div className="hidden min-w-0 flex-1 items-center gap-2.5 md:flex">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              data-testid="sidebar-toggle"
              aria-label={collapsed ? "展开侧边栏" : "收起侧边栏"}
              aria-expanded={!collapsed}
              aria-controls="app-sidebar"
              title={collapsed ? "展开侧边栏" : "收起侧边栏"}
              className="shrink-0 text-muted-foreground"
              onClick={toggleSidebar}
            >
              {collapsed ? (
                <PanelLeftOpen className="size-4" strokeWidth={1.7} />
              ) : (
                <PanelLeftClose className="size-4" strokeWidth={1.7} />
              )}
            </Button>
            <span aria-hidden="true" className="h-5 w-px shrink-0 bg-border" />
            <span className="truncate text-sm font-medium text-foreground" data-testid="topbar-title">
              {activeItem?.label ?? brandSubtitle}
            </span>
            <span className="ml-auto flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
              <span className="truncate" data-testid="topbar-tenant">
                {tenant?.name ?? "-"}
              </span>
              <span aria-hidden="true" className="text-border">/</span>
              <span className="truncate" data-testid="topbar-user">
                {actor?.email ?? "-"}
              </span>
            </span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            data-testid="mobile-logout"
            aria-label="退出登录"
            title="退出登录"
            className="ml-auto text-muted-foreground md:hidden"
            onClick={handleLogout}
          >
            <LogOut className="size-4" strokeWidth={1.7} />
          </Button>
        </header>

        <main className="min-w-0 flex-1 p-4 pb-16 md:p-6" data-testid="app-main">
          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
          >
            {children}
          </motion.div>
        </main>
      </div>
    </div>
  )
}
