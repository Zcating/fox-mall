import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, Outlet, useNavigate } from "@tanstack/react-router"
import { LogOut, ShoppingCart } from "lucide-react"
import { Button, expectData, useSession } from "@fox-mall/web-core"
import { api } from "@/app-services"

const NAV_LINKS = [
  { to: "/", label: "首页", exact: true },
  { to: "/products", label: "全部商品", exact: false },
  { to: "/shops", label: "店铺", exact: false }
] as const

const ACCOUNT_LINKS = [
  { to: "/orders", label: "我的订单" },
  { to: "/favorites", label: "收藏" },
  { to: "/addresses", label: "地址簿" }
] as const

const FOOTER_LINKS = [
  { to: "/products", label: "全部商品" },
  { to: "/shops", label: "店铺" },
  { to: "/cart", label: "购物车" },
  { to: "/orders", label: "我的订单" },
  { to: "/favorites", label: "我的收藏" }
] as const

const prefixOf = (text: string, fallback: string): string => {
  const trimmed = text.trim()
  if (trimmed.length === 0) return fallback
  return Array.from(trimmed)[0] ?? fallback
}

const BrandMark = ({ small = false }: { readonly small?: boolean | undefined }) => (
  <span
    aria-hidden="true"
    className={
      small
        ? "flex size-7 items-center justify-center rounded-[9px] bg-linear-to-br from-[#3B82F6] to-[#0E9F9B] text-[13px] font-bold text-white"
        : "flex size-8 items-center justify-center rounded-[10px] bg-linear-to-br from-[#3B82F6] to-[#0E9F9B] text-[15px] font-bold text-white shadow-[0_6px_16px_-6px_rgba(59,130,246,0.75)] transition-transform duration-200 group-hover:scale-[1.04]"
    }
  >
    狐
  </span>
)

export const StorefrontLayout = () => {
  const { session, logout } = useSession()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const signedIn = session !== undefined

  const cartQuery = useQuery({
    queryKey: ["storefront", "cart"],
    queryFn: async () => expectData(await api.GET("/storefront/cart")).totalItems,
    enabled: signedIn,
    retry: false
  })

  const cartCount = signedIn ? (cartQuery.data ?? 0) : 0
  const cartBadge = cartCount > 99 ? "99+" : String(cartCount)

  const actor = session?.actor
  const actorName = actor === undefined ? "" : actor.name.trim().length > 0 ? actor.name.trim() : actor.email
  const actorInitial = prefixOf(actorName, "客")

  const handleLogout = (): void => {
    logout()
    queryClient.clear()
    void navigate({ to: "/" })
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header
        data-testid="storefront-header"
        className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur-md supports-[backdrop-filter]:bg-background/75"
      >
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 sm:px-6 lg:px-8">
          <Link to="/" aria-label="fox-mall 商城" className="group order-1 flex shrink-0 items-center gap-2.5">
            <BrandMark />
            <span className="flex flex-col">
              <span className="text-[15px] font-bold leading-none tracking-[.2px] text-foreground">
                fox-mall 商城
              </span>
              <span className="mt-1 hidden text-[10px] font-medium leading-none tracking-[.16em] text-muted-foreground sm:block">
                多商户品质商城
              </span>
            </span>
          </Link>

          <nav
            aria-label="主导航"
            className="order-3 -mx-1 flex w-full items-center gap-1 overflow-x-auto px-1 pb-0.5 sm:order-2 sm:mx-0 sm:w-auto sm:overflow-visible sm:px-0 sm:pb-0"
          >
            {NAV_LINKS.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                activeOptions={{ exact: item.exact }}
                className="shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors duration-150 hover:bg-muted/70 hover:text-foreground data-[status=active]:bg-muted data-[status=active]:text-foreground"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="order-2 ml-auto flex flex-wrap items-center justify-end gap-1.5 sm:order-3">
            {signedIn ? (
              <>
                <Link
                  to="/cart"
                  data-testid="storefront-cart-link"
                  className="relative inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-background px-3 text-sm font-medium text-foreground transition-all duration-150 hover:border-[#3B82F6]/40 hover:bg-muted/60"
                >
                  <ShoppingCart className="size-4 text-[#1D4ED8]" strokeWidth={1.8} />
                  <span className="sr-only sm:not-sr-only">购物车</span>
                  {cartCount > 0 ? (
                    <span
                      data-testid="storefront-cart-count"
                      className="absolute -right-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-linear-to-br from-[#3B82F6] to-[#0E9F9B] px-1 text-[11px] font-semibold leading-none text-white shadow-[0_4px_10px_-4px_rgba(59,130,246,0.9)]"
                    >
                      {cartBadge}
                    </span>
                  ) : null}
                </Link>

                <nav aria-label="我的账户" className="flex flex-wrap items-center gap-0.5">
                  {ACCOUNT_LINKS.map((item) => (
                    <Link
                      key={item.to}
                      to={item.to}
                      className="rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-muted-foreground transition-colors duration-150 hover:bg-muted/70 hover:text-foreground data-[status=active]:bg-muted data-[status=active]:text-foreground"
                    >
                      {item.label}
                    </Link>
                  ))}
                </nav>

                <span className="ml-1 inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="flex size-6 items-center justify-center rounded-full bg-linear-to-br from-[#3B82F6]/15 to-[#0E9F9B]/18 text-[11px] font-semibold text-[#1E3A5F]"
                  >
                    {actorInitial}
                  </span>
                  <span
                    data-testid="storefront-user-name"
                    className="max-w-24 truncate text-sm font-medium text-foreground"
                  >
                    {actorName}
                  </span>
                </span>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  data-testid="storefront-logout"
                  onClick={handleLogout}
                  className="rounded-full px-2.5 text-muted-foreground hover:text-foreground"
                >
                  <LogOut className="size-3.5" strokeWidth={1.7} />
                  退出登录
                </Button>
              </>
            ) : (
              <>
                <Button asChild variant="ghost" size="sm" className="rounded-full px-3.5">
                  <Link to="/login">登录</Link>
                </Button>
                <Button
                  asChild
                  size="sm"
                  className="rounded-full bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] px-4 text-white shadow-[0_8px_18px_-10px_rgba(59,130,246,0.9)] hover:opacity-90"
                >
                  <Link to="/register">注册</Link>
                </Button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="relative flex-1">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[380px] bg-[radial-gradient(60%_100%_at_50%_0%,rgba(59,130,246,0.08)_0%,rgba(14,159,155,0.05)_40%,transparent_100%)]"
        />
        <div className="relative mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8 lg:py-10">
          <Outlet />
        </div>
      </main>

      <footer className="border-t border-border/70 bg-muted/30">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-8 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
          <div className="flex items-center gap-2.5">
            <BrandMark small />
            <div>
              <p className="text-sm font-semibold leading-tight text-foreground">fox-mall 商城</p>
              <p className="mt-1 text-xs text-muted-foreground">fox-mall 多商户商城 · 安心购物</p>
            </div>
          </div>
          <nav aria-label="页脚导航" className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
            {FOOTER_LINKS.map((item) => (
              <Link key={item.to} to={item.to} className="transition-colors duration-150 hover:text-foreground">
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  )
}
