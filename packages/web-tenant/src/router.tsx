import { Navigate, Outlet, createRootRoute, createRoute, createRouter, useParams } from "@tanstack/react-router"
import { MerchantLayout } from "./components/merchant-shell"
import { ApplyPage } from "./pages/apply"
import { ChatPage } from "./pages/chat"
import { CollabPage } from "./pages/collab"
import { CompletenessPage } from "./pages/completeness"
import { ContractPage } from "./pages/contract"
import { CrmPage } from "./pages/crm"
import { DashboardPage } from "./pages/dashboard"
import { FinancePage } from "./pages/finance"
import { LedgerPage } from "./pages/ledger"
import { LoginPage } from "./pages/login"
import { MarketingPage } from "./pages/marketing"
import { MyPage } from "./pages/my"
import { OfflinePage } from "./pages/offline"
import { OrderDetailPage } from "./pages/order-detail"
import { OrdersPage } from "./pages/orders"
import { ProductsPage } from "./pages/products"
import { PurchasePage } from "./pages/purchase"
import { RefundRequestsPage } from "./pages/refund-requests"
import { ReviewsPage } from "./pages/reviews"
import { ShopProfilePage } from "./pages/shop-profile"
import { TemplatesPage } from "./pages/templates"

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
  component: MerchantLayout
})

const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/",
  component: () => <Navigate to="/dashboard" replace />
})

const myRoute = createRoute({ getParentRoute: () => appRoute, path: "/my", component: MyPage })
const dashboardRoute = createRoute({ getParentRoute: () => appRoute, path: "/dashboard", component: DashboardPage })
const completenessRoute = createRoute({ getParentRoute: () => appRoute, path: "/completeness", component: CompletenessPage })
const productsRoute = createRoute({ getParentRoute: () => appRoute, path: "/products", component: ProductsPage })
const ordersRoute = createRoute({ getParentRoute: () => appRoute, path: "/orders", component: OrdersPage })
const refundRequestsRoute = createRoute({ getParentRoute: () => appRoute, path: "/refund-requests", component: RefundRequestsPage })
const crmRoute = createRoute({ getParentRoute: () => appRoute, path: "/crm", component: CrmPage })
const reviewsRoute = createRoute({ getParentRoute: () => appRoute, path: "/reviews", component: ReviewsPage })
const marketingRoute = createRoute({ getParentRoute: () => appRoute, path: "/marketing", component: MarketingPage })
const purchaseRoute = createRoute({ getParentRoute: () => appRoute, path: "/purchase", component: PurchasePage })
const contractRoute = createRoute({ getParentRoute: () => appRoute, path: "/contract", component: ContractPage })
const financeRoute = createRoute({ getParentRoute: () => appRoute, path: "/finance", component: FinancePage })
const ledgerRoute = createRoute({ getParentRoute: () => appRoute, path: "/ledger", component: LedgerPage })
const templatesRoute = createRoute({ getParentRoute: () => appRoute, path: "/templates", component: TemplatesPage })
const collabRoute = createRoute({ getParentRoute: () => appRoute, path: "/collab", component: CollabPage })
const chatRoute = createRoute({ getParentRoute: () => appRoute, path: "/chat", component: ChatPage })
const offlineRoute = createRoute({ getParentRoute: () => appRoute, path: "/offline", component: OfflinePage })
const shopProfileRoute = createRoute({ getParentRoute: () => appRoute, path: "/shop-profile", component: ShopProfilePage })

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
    myRoute,
    dashboardRoute,
    completenessRoute,
    productsRoute,
    ordersRoute,
    orderDetailRoute,
    refundRequestsRoute,
    crmRoute,
    reviewsRoute,
    marketingRoute,
    purchaseRoute,
    contractRoute,
    financeRoute,
    ledgerRoute,
    templatesRoute,
    collabRoute,
    chatRoute,
    offlineRoute,
    shopProfileRoute
  ])
])

export const router = createRouter({ routeTree, defaultPreload: "intent" })

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}
