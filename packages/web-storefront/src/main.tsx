import "./styles.css"
import { StrictMode } from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { RouterProvider } from "@tanstack/react-router"
import { createRoot } from "react-dom/client"
import { SessionProvider } from "@fox-mall/web-core"
import { api, CUSTOMER_ROLES, sessionStore } from "./app-services"
import { router } from "./router"

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false
    }
  }
})

const container = document.getElementById("root")

if (container !== null) {
  createRoot(container).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <SessionProvider
          api={api}
          sessionStore={sessionStore}
          allowedRoles={CUSTOMER_ROLES}
          loginEndpoint="/storefront/auth/login"
        >
          <RouterProvider router={router} />
        </SessionProvider>
      </QueryClientProvider>
    </StrictMode>
  )
}
