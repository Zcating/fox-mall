import { Button } from '@/components/atoms/Button/Button';
import LocalizedClientLink from '@/components/molecules/LocalizedLink/LocalizedLink';
import { ArrowLeftIcon } from '@/icons';

export function BackToOrdersLink() {
  return (
    <LocalizedClientLink href="/user/orders">
      <Button
        variant="tonal"
        className="label-md text-action-on-secondary uppercase flex items-center gap-2"
      >
        <ArrowLeftIcon className="size-4" />
        All orders
      </Button>
    </LocalizedClientLink>
  );
}
