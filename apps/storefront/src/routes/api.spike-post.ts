import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/api/spike-post')({
  server: {
    handlers: {
      POST: async () =>
        Response.json({
          ok: true,
          note: 'POST accepted (CSRF middleware allowed this request)',
        }),
    },
  },
})
