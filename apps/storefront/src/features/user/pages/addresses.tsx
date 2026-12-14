import { useSuspenseQuery } from '@tanstack/react-query';
import { Suspense } from 'react';

import { RouteFallback } from '@/components/molecules/RouteFallback/RouteFallback';
import { LoginForm } from '@/components/molecules/LoginForm/LoginForm';
import { UserNavigation } from '@/components/molecules/UserNavigation/UserNavigation';
import { Addresses } from '@/components/organisms/Addressess/Addresses';
import { customerQueryOptions } from '@/lib/data/customer';
import { regionsQueryOptions } from '@/lib/data/regions';

export function AddressesPage() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <AddressesContent />
    </Suspense>
  );
}

function AddressesContent() {
  const { data: user } = useSuspenseQuery(customerQueryOptions());
  const { data: regions } = useSuspenseQuery(regionsQueryOptions());

  if (!user) return <LoginForm />;

  return (
    <main className="container" data-testid="addresses-page">
      <div className="grid grid-cols-1 md:grid-cols-4 mt-6 gap-5 md:gap-8">
        <UserNavigation />
        <Addresses user={user} regions={regions} />
      </div>
    </main>
  );
}
