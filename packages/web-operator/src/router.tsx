import { Navigate, Outlet, createRootRoute, createRoute, createRouter } from "@tanstack/react-router"
import { AppShell, RequireAuth, type ShellNavItem } from "@fox-mall/web-core"
import {
  Banknote,
  Building2,
  FolderTree,
  Landmark,
  LayoutGrid,
  ListChecks,
  Package,
  Scale
} from "lucide-react"
import { CategoriesPage } from "./pages/categories"
import { ContentPage } from "./pages/content"
import { LoginPage } from "./pages/login"
import { MerchantsPage } from "./pages/merchants"
import { OnboardingPage } from "./pages/onboarding"
import { ProductsPage } from "./pages/products"
import { ReconciliationPage } from "./pages/reconciliation"
import { SettlementsPage } from "./pages/settlements"
import { WithdrawalsPage } from "./pages/withdrawals"

const NAV: ReadonlyArray<ShellNavItem> = [
  { to: "/onboarding", label: "入驻审核", icon: ListChecks },
  { to: "/merchants", label: "商户与配置", icon: Building2 },
  { to: "/products", label: "商品审核", icon: Package },
  { to: "/reconciliation", label: "对账与导出", icon: Scale },
  { to: "/categories", label: "类目管理", icon: FolderTree },
  { to: "/content", label: "运营位管理", icon: LayoutGrid },
  { to: "/settlements", label: "结算管理", icon: Landmark },
  { to: "/withdrawals", label: "提现管理", icon: Banknote }
]

const OperatorLayout = () => (
  <RequireAuth>
    <AppShell brandTitle="fox-mall 运营端" brandSubtitle="平台运营工作台" nav={NAV}>
      <Outlet />
    </AppShell>
  </RequireAuth>
)

const rootRoute = createRootRoute({ component: () => <Outlet /> })

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  component: LoginPage
})

const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "_app",
  component: OperatorLayout
})

const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/",
  component: () => <Navigate to="/onboarding" replace />
})

const onboardingRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/onboarding",
  component: OnboardingPage
})

const merchantsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/merchants",
  component: MerchantsPage
})

const productsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/products",
  component: ProductsPage
})

const reconciliationRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/reconciliation",
  component: ReconciliationPage
})

const categoriesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/categories",
  component: CategoriesPage
})

const contentRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/content",
  component: ContentPage
})

const settlementsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/settlements",
  component: SettlementsPage
})

const withdrawalsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/withdrawals",
  component: WithdrawalsPage
})

const routeTree = rootRoute.addChildren([
  loginRoute,
  appRoute.addChildren([
    indexRoute,
    onboardingRoute,
    merchantsRoute,
    productsRoute,
    reconciliationRoute,
    categoriesRoute,
    contentRoute,
    settlementsRoute,
    withdrawalsRoute
  ])
])

export const router = createRouter({ routeTree, defaultPreload: "intent" })

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}
