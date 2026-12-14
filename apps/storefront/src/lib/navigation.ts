import { useLocation, useParams as useTanStackParams, useRouter as useTanStackRouter } from '@tanstack/react-router';
import { useMemo } from 'react';

export { notFound, redirect } from '@tanstack/react-router';

export function localizeHref(href: string, locale: string): string {
  if (!href.startsWith('/') || href.startsWith('//')) return href;
  const pathname = href.split(/[?#]/, 1)[0];
  const first = pathname.split('/').filter(Boolean)[0];
  if (first && /^[a-z]{2}$/i.test(first)) return href;
  return href === '/' ? `/${locale}` : `/${locale}${href}`;
}

export function usePathname(): string {
  return useLocation({ select: (location) => location.pathname });
}

export function useSearchParams(): URLSearchParams {
  const searchStr = useLocation({ select: (location) => location.searchStr });

  return useMemo(() => new URLSearchParams(searchStr), [searchStr]);
}

export function useParams(): Record<string, string> {
  return useTanStackParams({ strict: false }) as Record<string, string>;
}

type NavigateOptions = {
  scroll?: boolean;
  replace?: boolean;
};

export function useRouter() {
  const router = useTanStackRouter();
  const pathname = usePathname();
  const params = useTanStackParams({ strict: false }) as { locale?: string };
  const first = pathname.split('/').filter(Boolean)[0];
  const locale =
    params.locale ||
    (first && /^[a-z]{2}$/i.test(first) ? first : process.env.NEXT_PUBLIC_DEFAULT_REGION || 'us');

  return useMemo(
    () => ({
      push: (href: string, options: NavigateOptions = {}) => {
        const target = localizeHref(href, locale);
        if (options.replace) {
          router.history.replace(target);
        } else {
          router.history.push(target);
        }
      },
      replace: (href: string) => router.history.replace(localizeHref(href, locale)),
      back: () => router.history.back(),
      forward: () => router.history.forward(),
      refresh: () => router.invalidate(),
    }),
    [router, locale],
  );
}
