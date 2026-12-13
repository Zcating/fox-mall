import { createClient, type InferClient } from "@fox-mall/client"
import { getAuthHeaders } from "@fox-mall/vendor"
import type { Routes } from '@fox-mall/core/_generated'

declare const __BACKEND_URL__: string

export const client: InferClient<Routes> = createClient({
    baseUrl: __BACKEND_URL__,
    fetchOptions: {
        credentials: 'omit',
    },
    headers: getAuthHeaders,
})
