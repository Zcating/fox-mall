import { createFileRoute } from '@tanstack/react-router'

import { handleImageRequest } from '@/server/image-optimizer'

export const Route = createFileRoute('/api/img')({
  server: {
    handlers: {
      GET: ({ request }) => handleImageRequest(request),
      HEAD: ({ request }) => handleImageRequest(request),
    },
  },
})
