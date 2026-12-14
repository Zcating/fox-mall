import { describe, expect, it } from 'bun:test';

import { LocaleShell } from '@/features/shell';

import { Route } from './$locale';

describe('/$locale route', () => {
  it('mounts LocaleShell', () => {
    expect(Route.options.component).toBe(LocaleShell);
  });
});
