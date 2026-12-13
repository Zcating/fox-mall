import { createContext } from "react"
import type { PermissionsContextValue } from "@fox-mall/dashboard-sdk"

export const PermissionsContext = createContext<PermissionsContextValue | null>(
  null
)
