import "./styles.css"
import { StrictMode } from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { RouterProvider } from "@tanstack/react-router"
import { createRoot } from "react-dom/client"
import { SessionProvider, ToastProvider, Toaster } from "@fox-mall/web-core"
import { api, sessionStore, TENANT_ROLES } from "./app-services"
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
        <ToastProvider>
          <SessionProvider api={api} sessionStore={sessionStore} allowedRoles={TENANT_ROLES}>
            <RouterProvider router={router} />
          </SessionProvider>
          <Toaster />
        </ToastProvider>
      </QueryClientProvider>
    </StrictMode>
  )
}
