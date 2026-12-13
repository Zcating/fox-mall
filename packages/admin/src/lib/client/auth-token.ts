import { adminAuth, adminTokenStore, resolveAuthHeaders } from '@fox-mall/client'

export const getAuthToken = () => adminTokenStore.get()
export const setAuthToken = (token: string) => adminTokenStore.set(token)
export const clearAuthToken = () => adminTokenStore.clear()

export const getAuthHeaders = () => resolveAuthHeaders(adminAuth())
