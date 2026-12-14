import { Suspense } from 'react';

import { Card } from '@/components/atoms/Card/Card';
import { RouteFallback } from '@/components/molecules/RouteFallback/RouteFallback';
import { ProfilePasswordForm } from '@/components/molecules/ProfilePasswordForm/ProfilePasswordForm';
import { useSearchParams } from '@/lib/navigation';

export function ResetPasswordPage() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <ResetPasswordContent />
    </Suspense>
  );
}

function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';

  return (
    <main className="container flex justify-center py-16">
      <Card className="w-full max-w-lg">
        <ProfilePasswordForm token={token} />
      </Card>
    </main>
  );
}
