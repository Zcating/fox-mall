import { useLocation, useParams as useTanStackParams, useRouter as useTanStackRouter } from '@tanstack/react-router';
import { useMemo } from 'react';

export { notFound, redirect } from '@tanstack/react-router';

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

  return useMemo(
    () => ({
      push: (href: string, options: NavigateOptions = {}) => {
        if (options.replace) {
          router.history.replace(href);
        } else {
          router.history.push(href);
        }
      },
      replace: (href: string) => router.history.replace(href),
      back: () => router.history.back(),
      forward: () => router.history.forward(),
      refresh: () => router.invalidate(),
    }),
    [router],
  );
}
