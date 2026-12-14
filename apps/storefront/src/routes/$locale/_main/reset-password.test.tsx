import { describe, expect, it } from 'bun:test';

import { ResetPasswordPage } from '@/features/auth';

import { Route } from './reset-password';

describe('/$locale/_main/reset-password route', () => {
  it('mounts ResetPasswordPage', () => {
    expect(Route.options.component).toBe(ResetPasswordPage);
  });
});
