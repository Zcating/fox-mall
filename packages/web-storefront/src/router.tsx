import { Navigate, Outlet, createRootRoute, createRoute, createRouter, useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { LoadingState, useSession } from "@fox-mall/web-core"
import { StorefrontLayout } from "./components/layout"
import { parseProductListSearch, type ProductListSearch } from "./lib/search"
import { ActivityDetailPage } from "./pages/activity-detail"
import { AddressesPage } from "./pages/addresses"
import { CartPage } from "./pages/cart"
import { CashierPage } from "./pages/cashier"
import { CheckoutPage } from "./pages/checkout"
import { FavoritesPage } from "./pages/favorites"
import { HomePage } from "./pages/home"
import { LoginPage } from "./pages/login"
import { OrderDetailPage } from "./pages/order-detail"
import { OrdersPage } from "./pages/orders"
import { ProductDetailPage } from "./pages/product-detail"
import { ProductsPage } from "./pages/products"
import { RegisterPage } from "./pages/register"
import { ShopDetailPage } from "./pages/shop-detail"
import { ShopsPage } from "./pages/shops"

const CustomerGuard = () => {
  const { session, authReady } = useSession()
  if (!authReady) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <LoadingState label="正在验证登录状态…" />
      </div>
    )
  }
  if (session === undefined) {
    return <Navigate to="/login" replace />
  }
  return <Outlet />
}

const ProductsRoute = () => {
  const rawSearch = useSearch({ strict: false })
  const search = parseProductListSearch(rawSearch)
  const navigate = useNavigate()
  return (
    <ProductsPage
      search={search}
      onSearchChange={(next: ProductListSearch) => {
        void navigate({ to: "/products", search: next, replace: true })
      }}
    />
  )
}

const ProductDetailRoute = () => {
  const { productId } = useParams({ from: "/_store/products/$productId" })
  return <ProductDetailPage productId={productId} />
}

const ShopDetailRoute = () => {
  const { slug } = useParams({ from: "/_store/shops/$slug" })
  return <ShopDetailPage slug={slug} />
}

const ActivityDetailRoute = () => {
  const { activityId } = useParams({ from: "/_store/activities/$activityId" })
  return <ActivityDetailPage activityId={activityId} />
}

const OrderDetailRoute = () => {
  const { tenantId, orderId } = useParams({ from: "/_store/_auth/orders/$tenantId/$orderId" })
  return <OrderDetailPage tenantId={tenantId} orderId={orderId} />
}

const CashierRoute = () => {
  const { tenantId, orderId, paymentId } = useParams({
    from: "/_store/_auth/pay/$tenantId/$orderId/$paymentId"
  })
  return <CashierPage tenantId={tenantId} orderId={orderId} paymentId={paymentId} />
}

const rootRoute = createRootRoute({ component: () => <Outlet /> })

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  component: LoginPage
})

const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/register",
  component: RegisterPage
})

const storeRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "_store",
  component: StorefrontLayout
})

const homeRoute = createRoute({
  getParentRoute: () => storeRoute,
  path: "/",
  component: HomePage
})

const productsRoute = createRoute({
  getParentRoute: () => storeRoute,
  path: "/products",
  validateSearch: parseProductListSearch,
  component: ProductsRoute
})

const productDetailRoute = createRoute({
  getParentRoute: () => storeRoute,
  path: "/products/$productId",
  component: ProductDetailRoute
})

const shopsRoute = createRoute({
  getParentRoute: () => storeRoute,
  path: "/shops",
  component: ShopsPage
})

const shopDetailRoute = createRoute({
  getParentRoute: () => storeRoute,
  path: "/shops/$slug",
  component: ShopDetailRoute
})

const activityDetailRoute = createRoute({
  getParentRoute: () => storeRoute,
  path: "/activities/$activityId",
  component: ActivityDetailRoute
})

const authRoute = createRoute({
  getParentRoute: () => storeRoute,
  id: "_auth",
  component: CustomerGuard
})

const cartRoute = createRoute({
  getParentRoute: () => authRoute,
  path: "/cart",
  component: CartPage
})

const checkoutRoute = createRoute({
  getParentRoute: () => authRoute,
  path: "/checkout",
  component: CheckoutPage
})

const cashierRoute = createRoute({
  getParentRoute: () => authRoute,
  path: "/pay/$tenantId/$orderId/$paymentId",
  component: CashierRoute
})

const ordersRoute = createRoute({
  getParentRoute: () => authRoute,
  path: "/orders",
  component: OrdersPage
})

const orderDetailRoute = createRoute({
  getParentRoute: () => authRoute,
  path: "/orders/$tenantId/$orderId",
  component: OrderDetailRoute
})

const favoritesRoute = createRoute({
  getParentRoute: () => authRoute,
  path: "/favorites",
  component: FavoritesPage
})

const addressesRoute = createRoute({
  getParentRoute: () => authRoute,
  path: "/addresses",
  component: AddressesPage
})

const routeTree = rootRoute.addChildren([
  loginRoute,
  registerRoute,
  storeRoute.addChildren([
    homeRoute,
    productsRoute,
    productDetailRoute,
    shopsRoute,
    shopDetailRoute,
    activityDetailRoute,
    authRoute.addChildren([
      cartRoute,
      checkoutRoute,
      cashierRoute,
      ordersRoute,
      orderDetailRoute,
      favoritesRoute,
      addressesRoute
    ])
  ])
])

export const router = createRouter({ routeTree, defaultPreload: "intent" })

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}
