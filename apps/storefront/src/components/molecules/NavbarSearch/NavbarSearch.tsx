import clsx from 'clsx';
import { Suspense, useState } from 'react';

import { Input } from '@/components/atoms/Input/Input';
import { useLocale } from '@/components/providers/Locale/LocaleProvider';
import { SearchIcon } from '@/icons';
import { useRouter, useSearchParams } from '@/lib/navigation';

interface Props {
  className?: string;
}

export const NavbarSearch = ({ className }: Props) => (
  <Suspense fallback={<NavbarSearchForm className={className} initialQuery="" />}>
    <NavbarSearchWithQuery className={className} />
  </Suspense>
);

const NavbarSearchWithQuery = ({ className }: Props) => {
  const searchParams = useSearchParams();
  return <NavbarSearchForm className={className} initialQuery={searchParams.get('query') || ''} />;
};

const NavbarSearchForm = ({ className, initialQuery }: Props & { initialQuery: string }) => {
  const [search, setSearch] = useState(initialQuery);
  const locale = useLocale();
  const router = useRouter();

  const handleSearch = () => {
    router.push(search ? `/${locale}/categories?query=${search}` : `/${locale}/categories`);
  };

  const submitHandler = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    handleSearch();
  };

  return (
    <form className={clsx('w-full', className)} method="POST" onSubmit={submitHandler}>
      <Input
        icon={<SearchIcon />}
        onIconClick={handleSearch}
        iconAriaLabel="Search"
        placeholder="Search product"
        value={search}
        changeValue={setSearch}
        type="search"
      />
      <input type="submit" className="hidden" />
    </form>
  );
};
