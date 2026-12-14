import { createFileRoute } from '@tanstack/react-router';

import { ResetPasswordPage } from '@/features/auth';

export const Route = createFileRoute('/$locale/_main/reset-password')({
  component: ResetPasswordPage,
});
