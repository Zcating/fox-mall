import { createFileRoute } from '@tanstack/react-router';

type RevalidatePayload = { tags?: string[] };

export const Route = createFileRoute('/api/revalidate')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env.REVALIDATE_SECRET;

        if (!secret) {
          return Response.json({ revalidated: false, error: 'REVALIDATE_SECRET not configured' }, { status: 500 });
        }

        if (request.headers.get('x-revalidate-secret') !== secret) {
          return Response.json({ revalidated: false, error: 'Unauthorized' }, { status: 401 });
        }

        let body: RevalidatePayload;
        try {
          body = (await request.json()) as RevalidatePayload;
        } catch {
          return Response.json({ revalidated: false, error: 'Invalid JSON body' }, { status: 400 });
        }

        const tags = Array.isArray(body.tags)
          ? body.tags.filter((tag): tag is string => typeof tag === 'string' && !!tag)
          : [];

        if (tags.length === 0) {
          return Response.json({ revalidated: false, error: 'No tags provided' }, { status: 400 });
        }

        return Response.json({ revalidated: true, tags });
      },
    },
  },
});
