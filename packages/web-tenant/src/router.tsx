import { Navigate, Outlet, createRootRoute, createRoute, createRouter, useParams } from "@tanstack/react-router"
import { AppShell, RequireAuth, type ShellNavItem } from "@fox-mall/web-core"
import { Boxes, ClipboardList, Store, Undo2, Wallet } from "lucide-react"
import { ApplyPage } from "./pages/apply"
import { FinancePage } from "./pages/finance"
import { LoginPage } from "./pages/login"
import { OrderDetailPage } from "./pages/order-detail"
import { OrdersPage } from "./pages/orders"
import { ProductsPage } from "./pages/products"
import { RefundRequestsPage } from "./pages/refund-requests"
import { ShopProfilePage } from "./pages/shop-profile"

const NAV: ReadonlyArray<ShellNavItem> = [
  { to: "/products", label: "商品与库存", icon: Boxes },
  { to: "/orders", label: "订单与履约", icon: ClipboardList },
  { to: "/refund-requests", label: "退款申请", icon: Undo2 },
  { to: "/finance", label: "资金与提现", icon: Wallet },
  { to: "/shop-profile", label: "店铺资料", icon: Store }
]

const TenantLayout = () => (
  <RequireAuth>
    <AppShell brandTitle="fox-mall 商户端" brandSubtitle="商户经营工作台" nav={NAV}>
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

const applyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/apply",
  component: ApplyPage
})

const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "_app",
  component: TenantLayout
})

const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/",
  component: () => <Navigate to="/products" replace />
})

const productsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/products",
  component: ProductsPage
})

const ordersRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/orders",
  component: OrdersPage
})

const refundRequestsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/refund-requests",
  component: RefundRequestsPage
})

const financeRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/finance",
  component: FinancePage
})

const shopProfileRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/shop-profile",
  component: ShopProfilePage
})

const OrderDetailRouteComponent = () => {
  const { orderId } = useParams({ from: "/_app/orders/$orderId" })
  return <OrderDetailPage orderId={orderId} />
}

const orderDetailRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/orders/$orderId",
  component: OrderDetailRouteComponent
})

const routeTree = rootRoute.addChildren([
  loginRoute,
  applyRoute,
  appRoute.addChildren([
    indexRoute,
    productsRoute,
    ordersRoute,
    refundRequestsRoute,
    financeRoute,
    shopProfileRoute,
    orderDetailRoute
  ])
])

export const router = createRouter({ routeTree, defaultPreload: "intent" })

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}
