import { useSuspenseQuery } from '@tanstack/react-query';
import { Suspense } from 'react';

import { LoginForm } from '@/components/molecules/LoginForm/LoginForm';
import { RouteFallback } from '@/components/molecules/RouteFallback/RouteFallback';
import { UserNavigation } from '@/components/molecules/UserNavigation/UserNavigation';
import { UserMessagesSection } from '@/components/sections/UserMessagesSection/UserMessagesSection';
import { customerQueryOptions } from '@/lib/data/customer';

export function MessagesPage() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <MessagesContent />
    </Suspense>
  );
}

function MessagesContent() {
  const { data: user } = useSuspenseQuery(customerQueryOptions());

  if (!user) return <LoginForm />;

  return (
    <main className="container">
      <div className="grid grid-cols-1 md:grid-cols-4 mt-6 gap-5 md:gap-8">
        <UserNavigation />
        <div className="md:col-span-3 space-y-8">
          <UserMessagesSection />
        </div>
      </div>
    </main>
  );
}
