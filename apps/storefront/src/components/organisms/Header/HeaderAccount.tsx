import { useQuery } from '@tanstack/react-query';

import { UserDropdown } from '@/components/cells/UserDropdown/UserDropdown';
import { MessageButton } from '@/components/molecules/MessageButton/MessageButton';
import { CustomerTalkJsProvider } from '@/components/providers/TalkJs/CustomerTalkJsProvider';
import { customerQueryOptions } from '@/lib/data/customer';

export const HeaderAccount = () => {
  const { data: user } = useQuery(customerQueryOptions());
  const isLoggedIn = Boolean(user);

  return (
    <CustomerTalkJsProvider>
      {isLoggedIn && <MessageButton />}
      <UserDropdown isLoggedIn={isLoggedIn} />
    </CustomerTalkJsProvider>
  );
};

export const HeaderAccountFallback = () => <UserDropdown isLoggedIn={false} />;
