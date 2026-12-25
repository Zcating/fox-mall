import { useState, type FormEvent, type ReactNode } from "react"
import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router"
import { Bell, LogOut, Search, Settings, type LucideIcon } from "lucide-react"
import {
  Button,
  Input,
  RequireAuth,
  cn,
  useSession,
  useToast,
  type Role
} from "@fox-mall/web-core"
import {
  ROLE_FOOTER_LABELS,
  navItemForPath,
  permissionsForRoles,
  searchHintForPath,
  tenantShortName,
  visibleNavGroups
} from "@/lib/merchant-nav"

const TENANT_ROLES: ReadonlyArray<Role> = [
  "merchant_admin",
  "merchant_order",
  "merchant_goods",
  "merchant_support",
  "merchant_finance"
]

const primaryRole = (roles: ReadonlyArray<Role>): Role => {
  for (const role of TENANT_ROLES) {
    if (roles.includes(role)) return role
  }
  return roles[0] ?? "merchant_admin"
}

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

const isActivePath = (itemPath: string, currentPath: string): boolean =>
  currentPath === itemPath || currentPath.startsWith(`${itemPath}/`)

interface ToolButtonProps {
  readonly label: string
  readonly testId: string
  readonly icon: LucideIcon
  readonly onClick: () => void
  readonly dot?: boolean
}

const ToolButton = ({ label, testId, icon: Icon, onClick, dot = false }: ToolButtonProps) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    data-testid={testId}
    onClick={onClick}
    className="relative flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
  >
    <Icon className="size-[18px]" strokeWidth={1.7} />
    {dot ? (
      <span aria-hidden="true" className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-destructive" />
    ) : null}
  </button>
)

export const MerchantShell = ({ children }: { readonly children: ReactNode }) => {
  const { session, logout } = useSession()
  const navigate = useNavigate()
  const { toast } = useToast()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const [query, setQuery] = useState("")

  const actor = session?.actor
  const tenant = session?.tenant
  const roles = actor?.roles ?? []
  const role = primaryRole(roles)
  const permissions = permissionsForRoles(roles)
  const groups = visibleNavGroups(permissions)
  const activeItem = navItemForPath(pathname)
  const pageLabel = activeItem?.label ?? "工作台"
  const hint = searchHintForPath(pathname)
  const tenantName = tenant?.name ?? "狐助理商户"

  const handleLogout = () => {
    logout()
    void navigate({ to: "/login", replace: true })
  }

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const keyword = query.trim()
    toast({
      title: keyword === "" ? "请输入搜索关键词" : `当前页搜索：${keyword}`,
      description: keyword === "" ? hint : `已按「${keyword}」筛选 ${pageLabel}`,
      tone: keyword === "" ? "default" : "success"
    })
  }

  return (
    <div className="flex min-h-screen" data-testid="app-shell">
      <aside
        id="app-sidebar"
        data-testid="app-sidebar"
        className="sticky top-0 hidden h-screen w-[218px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground md:flex"
      >
        <div className="flex h-14 items-center gap-2.5 border-b border-sidebar-border px-4">
          <BrandTile />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm leading-normal font-bold tracking-[.2px]">狐助理企业端</p>
            <p className="mt-px truncate text-[11px] text-muted-foreground" data-testid="sidebar-brand-tenant">
              {tenantName}
            </p>
          </div>
        </div>

        <nav
          aria-label="主导航"
          data-testid="merchant-sidebar-nav"
          className="flex-1 overflow-y-auto px-2.5 pt-2 pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:w-0"
        >
          {groups.map((group) => (
            <div key={group.key} data-testid={`nav-group-${group.key}`} className="pb-1.5">
              <p className="px-2.5 pt-2.5 pb-1 text-[11px] font-medium tracking-[.4px] text-muted-foreground">
                {group.label}
              </p>
              <ul className="flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const active = isActivePath(item.to, pathname)
                  return (
                    <li key={item.key}>
                      <Link
                        to={item.to}
                        data-testid={`nav-${item.key}`}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex items-center gap-2.5 rounded-[9px] px-2.5 py-[9px] text-[13px] leading-normal transition-colors duration-150",
                          active
                            ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground"
                            : "text-sidebar-foreground hover:bg-sidebar-accent/60"
                        )}
                      >
                        <item.icon className="size-4 shrink-0" strokeWidth={1.7} />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-sidebar-border px-3.5 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-[30px] shrink-0 items-center justify-center rounded-full bg-sidebar-accent text-xs font-semibold text-sidebar-accent-foreground">
              企
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12.5px] font-semibold" data-testid="sidebar-role-label">
                {ROLE_FOOTER_LABELS[role]}
              </p>
              <p className="truncate text-[11px] text-muted-foreground" data-testid="sidebar-tenant-name">
                {tenantShortName(tenantName)}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="sidebar-logout"
            title="退出登录"
            onClick={handleLogout}
            className="mt-2 w-full justify-start text-muted-foreground"
          >
            <LogOut className="size-4" strokeWidth={1.7} />
            <span>退出登录</span>
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background/85 px-4 backdrop-blur-md">
          <div className="flex items-center gap-2 md:hidden">
            <BrandTile className="size-7 rounded-lg text-xs" />
            <span className="text-sm font-semibold">狐助理企业端</span>
          </div>

          <nav
            aria-label="面包屑"
            data-testid="topbar-breadcrumb"
            className="hidden min-w-0 shrink-0 items-center gap-1.5 text-sm md:flex"
          >
            <span className="text-muted-foreground">商家端</span>
            <span aria-hidden="true" className="text-border">/</span>
            <span className="truncate font-semibold text-foreground" data-testid="topbar-title">
              {pageLabel}
            </span>
          </nav>

          <form
            role="search"
            onSubmit={handleSearch}
            className="ml-auto flex h-9 w-full max-w-sm items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 transition-colors focus-within:border-ring focus-within:bg-background"
          >
            <Search className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.7} />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={hint}
              aria-label="页面搜索"
              data-testid="topbar-search"
              className="h-full min-w-0 flex-1 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
            />
          </form>

          <div className="flex shrink-0 items-center gap-0.5">
            <ToolButton
              label="协同沟通"
              testId="topbar-bell"
              icon={Bell}
              dot
              onClick={() => void navigate({ to: "/chat" })}
            />
            <ToolButton
              label="店铺设置"
              testId="topbar-settings"
              icon={Settings}
              onClick={() => void navigate({ to: "/shop-profile" })}
            />
            <button
              type="button"
              aria-label="个人中心"
              title="个人中心"
              data-testid="topbar-avatar"
              onClick={() => void navigate({ to: "/my" })}
              className="ml-1 flex size-8 shrink-0 items-center justify-center rounded-full bg-sidebar-accent text-xs font-semibold text-sidebar-accent-foreground transition-colors outline-none hover:bg-primary hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {actor?.name.slice(0, 1) ?? "企"}
            </button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              data-testid="mobile-logout"
              aria-label="退出登录"
              title="退出登录"
              className="ml-1 text-muted-foreground md:hidden"
              onClick={handleLogout}
            >
              <LogOut className="size-4" strokeWidth={1.7} />
            </Button>
          </div>
        </header>

        <main className="min-w-0 flex-1 p-4 pb-16 md:p-6" data-testid="app-main">
          {children}
        </main>
      </div>
    </div>
  )
}

export const MerchantLayout = () => (
  <RequireAuth>
    <MerchantShell>
      <Outlet />
    </MerchantShell>
  </RequireAuth>
)
