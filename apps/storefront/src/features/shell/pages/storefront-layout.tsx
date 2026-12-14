import { Outlet } from '@tanstack/react-router';

import { CartDrawer } from '@/components/cells/CartDrawer/CartDrawer';
import { AppToaster } from '@/components/providers/AppToaster/AppToaster';
import { Footer } from '@/components/organisms/Footer/Footer';
import { Header } from '@/components/organisms/Header/Header';
import { CartProvider } from '@/components/providers';
import { LocaleProvider } from '@/components/providers/Locale/LocaleProvider';
import { useParams } from '@/lib/navigation';

export function LocaleShell() {
  const { locale } = useParams();

  return (
    <LocaleProvider locale={locale}>
      <CartProvider>
        <Outlet />
        <CartDrawer />
        <AppToaster />
      </CartProvider>
    </LocaleProvider>
  );
}

export function MainLayout() {
  return (
    <>
      <Header />
      <Outlet />
      <Footer />
    </>
  );
}

export function UserLayout() {
  return (
    <div className="-mt-6">
      <Outlet />
    </div>
  );
}
