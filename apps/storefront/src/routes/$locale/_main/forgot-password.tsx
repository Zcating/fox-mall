import { createFileRoute } from '@tanstack/react-router';

import { ForgotPasswordPage } from '@/features/auth';
import { forgotPasswordHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/forgot-password')({
  head: forgotPasswordHead,
  component: ForgotPasswordPage,
});
