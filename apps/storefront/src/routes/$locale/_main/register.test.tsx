import { describe, expect, it } from 'bun:test';

import { RegisterPage } from '@/features/auth';

import { Route } from './register';

describe('/$locale/_main/register route', () => {
  it('mounts RegisterPage', () => {
    expect(Route.options.component).toBe(RegisterPage);
  });
});
