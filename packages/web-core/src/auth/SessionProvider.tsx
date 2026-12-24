import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from "react"
import { ApiRequestError, expectData, onUnauthorized, type FoxApiClient } from "../api/client"
import type { Role } from "../api/types"
import { sessionFromLogin, type Session, type SessionStore } from "./session"

export interface SessionContextValue {
  readonly session: Session | undefined
  readonly authReady: boolean
  readonly login: (username: string, password: string) => Promise<Session>
  readonly logout: () => void
}

const SessionContext = createContext<SessionContextValue | undefined>(undefined)

export const useSession = (): SessionContextValue => {
  const value = useContext(SessionContext)
  if (value === undefined) {
    throw new Error("useSession must be used within SessionProvider")
  }
  return value
}

export interface SessionProviderProps {
  readonly api: FoxApiClient
  readonly sessionStore: SessionStore
  readonly allowedRoles: ReadonlyArray<Role>
  readonly loginEndpoint?: "/auth/login" | "/storefront/auth/login" | undefined
  readonly children: ReactNode
}

const hasAllowedRole = (session: Session, allowedRoles: ReadonlyArray<Role>): boolean =>
  session.actor.roles.some((role) => allowedRoles.some((allowed) => allowed === role))

export const SessionProvider = ({
  api,
  sessionStore,
  allowedRoles,
  loginEndpoint = "/auth/login",
  children
}: SessionProviderProps) => {
  const [session, setSession] = useState<Session | undefined>(() => {
    const stored = sessionStore.load()
    if (stored === undefined) return undefined
    if (!hasAllowedRole(stored, allowedRoles)) {
      sessionStore.clear()
      return undefined
    }
    return stored
  })
  const [authReady, setAuthReady] = useState(false)

  const logout = useCallback(() => {
    sessionStore.clear()
    setSession(undefined)
  }, [sessionStore])

  useEffect(() => onUnauthorized(logout), [logout])

  useEffect(() => {
    let cancelled = false
    const stored = sessionStore.load()
    if (stored === undefined || !hasAllowedRole(stored, allowedRoles)) {
      setAuthReady(true)
      return
    }
    void api
      .GET("/auth/me")
      .then((result) => {
        if (cancelled) return
        if (result.response.ok && result.data !== undefined) {
          setSession((previous) =>
            previous === undefined ? previous : { ...previous, actor: result.data }
          )
        } else if (result.response.status === 401 || result.response.status === 403) {
          logout()
        }
        setAuthReady(true)
      })
      .catch(() => {
        if (!cancelled) setAuthReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [api, logout, sessionStore, allowedRoles])

  const login = useCallback(
    async (username: string, password: string): Promise<Session> => {
      const result =
        loginEndpoint === "/storefront/auth/login"
          ? await api.POST("/storefront/auth/login", { body: { username, password } })
          : await api.POST("/auth/login", { body: { username, password } })
      const data = expectData(result)
      const next = sessionFromLogin(data)
      if (next === undefined) {
        throw new ApiRequestError(500, "登录响应格式异常")
      }
      if (!hasAllowedRole(next, allowedRoles)) {
        throw new ApiRequestError(403, "当前账号无权登录本端")
      }
      sessionStore.save(next)
      setSession(next)
      return next
    },
    [api, allowedRoles, loginEndpoint, sessionStore]
  )

  const value = useMemo<SessionContextValue>(
    () => ({ session, authReady, login, logout }),
    [session, authReady, login, logout]
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}
