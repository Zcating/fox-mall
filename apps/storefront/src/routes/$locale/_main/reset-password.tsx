import { createFileRoute } from '@tanstack/react-router';

import { ResetPasswordPage } from '@/features/auth';
import { resetPasswordHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/reset-password')({
  head: resetPasswordHead,
  component: ResetPasswordPage,
});
