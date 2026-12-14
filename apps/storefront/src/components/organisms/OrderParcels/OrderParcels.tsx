import { Avatar } from '@/components/atoms/Avatar/Avatar';
import { Chat } from "../Chat/Chat"
import { useQuery } from '@tanstack/react-query';

import { customerQueryOptions } from '@/lib/data/customer'
import { OrderParcelItems } from "@/components/molecules/OrderParcelItems/OrderParcelItems"
import { OrderParcelStatus } from "@/components/molecules/OrderParcelStatus/OrderParcelStatus"
import { OrderParcelActions } from "@/components/molecules/OrderParcelActions/OrderParcelActions"

export const OrderParcels = ({ orders }: { orders: any[] }) => {
  const { data: user } = useQuery(customerQueryOptions())

  return (
    <>
      {orders.map((order) => (
        <div key={order.id} className="w-full mb-8">
          <div className="border rounded-sm p-4 bg-component-secondary font-semibold text-secondary uppercase">
            Order #{order.display_id}
          </div>
          <div className="border rounded-sm">
            <div className="p-4 border-b">
              <OrderParcelStatus order={order} />
            </div>
            <div className="p-4 border-b md:flex items-center justify-between">
              <div className="flex items-center gap-4 mb-4 md:mb-0">
                <Avatar src={order.seller?.logo || undefined} />
                <p className="text-primary">{order.seller?.name}</p>
              </div>
              <Chat
                user={user ?? null}
                seller={order.seller}
                order_id={order.id}
                buttonClassNames="label-md text-action-on-secondary uppercase flex items-center gap-2"
              />
            </div>
            <div className="p-4 border-b">
              <OrderParcelItems
                items={order.items}
                currency_code={order.currency_code}
              />
            </div>
            <div className="p-4">
              <OrderParcelActions order={order} />
            </div>
          </div>
        </div>
      ))}
    </>
  )
}
