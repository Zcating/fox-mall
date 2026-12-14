import { describe, expect, it } from 'bun:test';

import { LocaleShell } from '@/features/shell';
import { localizeHref } from '@/lib/navigation';

import { Route } from './$locale';

describe('/$locale route', () => {
  it('mounts LocaleShell', () => {
    expect(Route.options.component).toBe(LocaleShell);
  });

  it('localizes internal hrefs and preserves external hrefs', () => {
    expect(localizeHref('/user', 'de')).toBe('/de/user');
    expect(localizeHref('/de/user', 'de')).toBe('/de/user');
    expect(localizeHref('/de/checkout?step=payment', 'de')).toBe('/de/checkout?step=payment');
    expect(localizeHref('/', 'de')).toBe('/de');
    expect(localizeHref('http://localhost:7002', 'de')).toBe('http://localhost:7002');
  });
});
