import type { QueryClient } from '@tanstack/react-query';
import { HeadContent, Outlet, Scripts, createRootRouteWithContext, redirect } from '@tanstack/react-router';

import { regionsQueryOptions } from '@/lib/data/regions';
import appCss from '@/styles/globals.css?url';

export interface StorefrontRouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<StorefrontRouterContext>()({
  beforeLoad: async ({ context, location }) => {
    if (location.pathname.startsWith('/api/')) return;

    const regions = await context.queryClient.ensureQueryData(regionsQueryOptions());
    const countryCodes = regions.flatMap((region) =>
      (region.countries ?? []).map((country) => country.iso_2).filter((code): code is string => !!code),
    );
    const first = location.pathname.split('/').filter(Boolean)[0]?.toLowerCase();

    if (first && countryCodes.includes(first)) return;

    const fallback = process.env.NEXT_PUBLIC_DEFAULT_REGION || process.env.DEFAULT_REGION || 'us';

    throw redirect({
      to: '/$locale',
      params: { locale: countryCodes.includes(fallback) ? fallback : (countryCodes[0] ?? fallback) },
      statusCode: 307,
    });
  },
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      {
        title:
          process.env.NEXT_PUBLIC_SITE_NAME || 'fox-mall B2C Demo - Marketplace Storefront',
      },
      {
        name: 'description',
        content:
          process.env.NEXT_PUBLIC_SITE_DESCRIPTION || 'fox-mall B2C Demo - Marketplace Storefront',
      },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'preconnect', href: 'https://i.imgur.com', crossOrigin: 'anonymous' },
      { rel: 'dns-prefetch', href: 'https://i.imgur.com' },
      {
        rel: 'preconnect',
        href: 'https://medusa-public-images.s3.eu-west-1.amazonaws.com',
        crossOrigin: 'anonymous',
      },
      {
        rel: 'dns-prefetch',
        href: 'https://medusa-public-images.s3.eu-west-1.amazonaws.com',
      },
      {
        rel: 'preconnect',
        href: 'https://mercur-connect.s3.eu-central-1.amazonaws.com',
        crossOrigin: 'anonymous',
      },
      {
        rel: 'dns-prefetch',
        href: 'https://mercur-connect.s3.eu-central-1.amazonaws.com',
      },
      {
        rel: 'preconnect',
        href: 'https://s3.eu-central-1.amazonaws.com',
        crossOrigin: 'anonymous',
      },
      { rel: 'dns-prefetch', href: 'https://s3.eu-central-1.amazonaws.com' },
      { rel: 'preconnect', href: 'https://api.mercurjs.com', crossOrigin: 'anonymous' },
      { rel: 'dns-prefetch', href: 'https://api.mercurjs.com' },
    ],
  }),
  component: RootComponent,
});

function RootComponent() {
  return (
    <RootDocument>
      <Outlet />
    </RootDocument>
  );
}

function RootDocument({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body className="relative bg-primary text-secondary antialiased">
        {children}
        <Scripts />
      </body>
    </html>
  );
}
