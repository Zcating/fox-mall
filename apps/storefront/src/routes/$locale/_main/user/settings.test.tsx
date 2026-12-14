import { describe, expect, it } from 'bun:test';

import { SettingsPage } from '@/features/user';

import { Route } from './settings';

describe('/$locale/_main/user/settings route', () => {
  it('mounts SettingsPage', () => {
    expect(Route.options.component).toBe(SettingsPage);
  });
});
