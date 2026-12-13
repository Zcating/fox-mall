import { createCsrfMiddleware, createStart } from '@tanstack/react-start'

export const startInstance = createStart(() => ({
  requestMiddleware: [
    createCsrfMiddleware({
      secFetchSite: ['same-origin', 'none'],
      allowRequestsWithoutOriginCheck: true,
    }),
  ],
}))
