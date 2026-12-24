import createClient from "openapi-fetch"
import { isRecord } from "../lib/utils"
import type { paths } from "./schema"

export class ApiRequestError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = "ApiRequestError"
    this.status = status
  }
}

type UnauthorizedListener = () => void
const unauthorizedListeners = new Set<UnauthorizedListener>()

export const onUnauthorized = (listener: UnauthorizedListener): (() => void) => {
  unauthorizedListeners.add(listener)
  return () => {
    unauthorizedListeners.delete(listener)
  }
}

const notifyUnauthorized = (): void => {
  for (const listener of unauthorizedListeners) listener()
}

export interface ApiClientOptions {
  readonly baseUrl: string
  readonly getToken?: () => string | undefined
  readonly getTenant?: () => string | undefined
}

export const createApiClient = (options: ApiClientOptions) => {
  const client = createClient<paths>({ baseUrl: options.baseUrl, credentials: "omit" })
  client.use({
    onRequest({ request }) {
      const token = options.getToken?.()
      if (token !== undefined && token.length > 0) {
        request.headers.set("authorization", `Bearer ${token}`)
      }
      const tenant = options.getTenant?.()
      if (tenant !== undefined && tenant.length > 0) {
        request.headers.set("x-tenant", tenant)
      }
      return request
    },
    onResponse({ response }) {
      if (response.status === 401) notifyUnauthorized()
      return response
    }
  })
  return client
}

export type FoxApiClient = ReturnType<typeof createApiClient>

export interface RequestResult<T> {
  readonly data?: T
  readonly error?: unknown
  readonly response: Response
}

export const errorMessageOf = (error: unknown, response?: Response): string => {
  if (typeof error === "string" && error.length > 0) return error
  if (isRecord(error)) {
    const message = error["message"]
    if (typeof message === "string" && message.length > 0) return message
    const tag = error["_tag"]
    if (typeof tag === "string" && tag.length > 0) return tag
  }
  if (response !== undefined) return `请求失败（HTTP ${response.status}）`
  return "请求失败"
}

export const expectData = <T>(result: RequestResult<T>): T => {
  if (result.response.ok && result.data !== undefined) return result.data
  throw new ApiRequestError(result.response.status, errorMessageOf(result.error, result.response))
}

export const messageOfError = (error: unknown): string =>
  error instanceof Error && error.message.length > 0 ? error.message : "操作失败，请稍后重试"
