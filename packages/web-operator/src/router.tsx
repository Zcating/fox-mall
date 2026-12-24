import { Navigate, Outlet, createRootRoute, createRoute, createRouter } from "@tanstack/react-router"
import { AppShell, RequireAuth, type ShellNavItem } from "@fox-mall/web-core"
import { Building2, ListChecks, Package, Scale } from "lucide-react"
import { LoginPage } from "./pages/login"
import { MerchantsPage } from "./pages/merchants"
import { OnboardingPage } from "./pages/onboarding"
import { ProductsPage } from "./pages/products"
import { ReconciliationPage } from "./pages/reconciliation"

const NAV: ReadonlyArray<ShellNavItem> = [
  { to: "/onboarding", label: "入驻审核", icon: ListChecks },
  { to: "/merchants", label: "商户与配置", icon: Building2 },
  { to: "/products", label: "商品审核", icon: Package },
  { to: "/reconciliation", label: "对账与导出", icon: Scale }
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

const routeTree = rootRoute.addChildren([
  loginRoute,
  appRoute.addChildren([indexRoute, onboardingRoute, merchantsRoute, productsRoute, reconciliationRoute])
])

export const router = createRouter({ routeTree, defaultPreload: "intent" })

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}
