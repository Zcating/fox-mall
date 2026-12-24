import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import { CreditCard, Loader2, PackageCheck, RotateCcw, XCircle } from "lucide-react"
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  PageHeader,
  Select,
  expectData,
  formatCents,
  formatDateTime,
  makeIdempotencyKey,
  messageOfError,
  type CustomerOrderSummary
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { OrderStatusBadge, Price } from "@/components"
import {
  canCancelOrder,
  canConfirmReceipt,
  canPayOrder,
  canRequestRefund,
  orderStatusFilterOptions,
  type OrderStatus
} from "@/lib/labels"

const formatTime = (value: number | string | null | undefined): string =>
  typeof value === "number" ? formatDateTime(value) : "-"

export const OrdersPage = () => {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<OrderStatus | "">("")
  const [actionError, setActionError] = useState<string | undefined>(undefined)

  const ordersQuery = useQuery({
    queryKey: ["storefront", "orders", status],
    queryFn: async () =>
      expectData(
        await api.GET("/storefront/orders", {
          params: { query: status === "" ? { limit: "50" } : { status, limit: "50" } }
        })
      ).orders
  })

  const refreshOrders = () => {
    void queryClient.invalidateQueries({ queryKey: ["storefront", "orders"] })
    void queryClient.invalidateQueries({ queryKey: ["storefront", "order"] })
  }

  const payMutation = useMutation({
    mutationFn: async (input: {
      readonly tenantId: string
      readonly orderId: string
      readonly idempotencyKey: string
    }) =>
      expectData(
        await api.POST("/storefront/orders/{tenantId}/{orderId}/pay", {
          params: { path: { tenantId: input.tenantId, orderId: input.orderId } },
          body: { idempotencyKey: input.idempotencyKey }
        })
      )
  })

  const cancelMutation = useMutation({
    mutationFn: async (input: { readonly tenantId: string; readonly orderId: string }) =>
      expectData(
        await api.POST("/storefront/orders/{tenantId}/{orderId}/cancel", {
          params: { path: { tenantId: input.tenantId, orderId: input.orderId } }
        })
      ),
    onSuccess: refreshOrders
  })

  const receiveMutation = useMutation({
    mutationFn: async (input: { readonly tenantId: string; readonly orderId: string }) =>
      expectData(
        await api.POST("/storefront/orders/{tenantId}/{orderId}/confirm-receipt", {
          params: { path: { tenantId: input.tenantId, orderId: input.orderId } }
        })
      ),
    onSuccess: refreshOrders
  })

  const orders = ordersQuery.data ?? []

  const handleStatusChange = (value: string) => {
    const matched = orderStatusFilterOptions.find((option) => option.value === value)
    setStatus(matched === undefined ? "" : matched.value)
    setActionError(undefined)
  }

  const handlePay = (order: CustomerOrderSummary["order"]) => {
    if (payMutation.isPending) return
    setActionError(undefined)
    payMutation.mutate(
      {
        tenantId: order.tenantId,
        orderId: order.id,
        idempotencyKey: makeIdempotencyKey("pay")
      },
      {
        onSuccess: (payment) => {
          void navigate({
            to: "/pay/$tenantId/$orderId/$paymentId",
            params: { tenantId: order.tenantId, orderId: order.id, paymentId: payment.id }
          })
        },
        onError: (error) => setActionError(messageOfError(error))
      }
    )
  }

  const handleCancel = (order: CustomerOrderSummary["order"]) => {
    if (cancelMutation.isPending) return
    setActionError(undefined)
    cancelMutation.mutate(
      { tenantId: order.tenantId, orderId: order.id },
      { onError: (error) => setActionError(messageOfError(error)) }
    )
  }

  const handleReceive = (order: CustomerOrderSummary["order"]) => {
    if (receiveMutation.isPending) return
    setActionError(undefined)
    receiveMutation.mutate(
      { tenantId: order.tenantId, orderId: order.id },
      { onError: (error) => setActionError(messageOfError(error)) }
    )
  }

  const isPayPending = (order: CustomerOrderSummary["order"]): boolean =>
    payMutation.isPending &&
    payMutation.variables?.tenantId === order.tenantId &&
    payMutation.variables?.orderId === order.id

  const isCancelPending = (order: CustomerOrderSummary["order"]): boolean =>
    cancelMutation.isPending &&
    cancelMutation.variables?.tenantId === order.tenantId &&
    cancelMutation.variables?.orderId === order.id

  const isReceivePending = (order: CustomerOrderSummary["order"]): boolean =>
    receiveMutation.isPending &&
    receiveMutation.variables?.tenantId === order.tenantId &&
    receiveMutation.variables?.orderId === order.id

  return (
    <div data-testid="orders-page" className="flex flex-col gap-5">
      <PageHeader
        title="我的订单"
        description="查看订单进度，完成支付、确认收货或申请退款。"
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/products">继续购物</Link>
          </Button>
        }
      />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <Field label="订单状态" htmlFor="orders-status-filter" className="w-full max-w-52">
          <Select
            id="orders-status-filter"
            data-testid="orders-status-filter"
            value={status}
            onChange={(event) => handleStatusChange(event.target.value)}
          >
            {orderStatusFilterOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
        <span className="pb-1.5 text-xs text-muted-foreground">
          {ordersQuery.isSuccess ? `共 ${orders.length} 笔订单` : "按时间倒序展示最近 50 笔订单"}
        </span>
      </div>

      {actionError === undefined ? null : (
        <Alert tone="error" data-testid="orders-error">
          {actionError}
        </Alert>
      )}

      {ordersQuery.isPending ? (
        <LoadingState label="正在加载订单…" />
      ) : ordersQuery.isError ? (
        <ErrorState
          message={messageOfError(ordersQuery.error)}
          onRetry={() => void ordersQuery.refetch()}
        />
      ) : orders.length === 0 ? (
        <EmptyState
          title={status === "" ? "还没有订单" : "该状态下暂无订单"}
          description={
            status === ""
              ? "快去挑选心仪的商品，下单后可在这里查看订单进度。"
              : "切换订单状态筛选，查看其他订单。"
          }
          action={
            status === "" ? (
              <Button
                asChild
                className="bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] text-white shadow-sm hover:opacity-95"
              >
                <Link to="/products">去逛逛</Link>
              </Button>
            ) : (
              <Button type="button" variant="outline" size="sm" onClick={() => setStatus("")}>
                查看全部订单
              </Button>
            )
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          {orders.map((summary) => {
            const order = summary.order
            const paying = isPayPending(order)
            const cancelling = isCancelPending(order)
            const receiving = isReceivePending(order)
            return (
              <Card
                key={`${order.tenantId}:${order.id}`}
                data-testid="order-row"
                data-order-id={order.id}
                data-tenant-id={order.tenantId}
                className="overflow-hidden transition-shadow hover:shadow-md"
              >
                <CardHeader className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-border bg-muted/30 py-3.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="text-sm font-semibold text-foreground">
                      订单号 {order.orderNo}
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      下单于 {formatTime(order.createdAtMs)}
                    </span>
                  </div>
                  <OrderStatusBadge status={order.status} />
                </CardHeader>
                <CardContent className="flex flex-wrap items-start justify-between gap-4 py-4">
                  <ul className="flex min-w-0 flex-1 basis-60 flex-col gap-1.5">
                    {summary.items.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-baseline justify-between gap-3 text-sm"
                      >
                        <span className="min-w-0 truncate text-foreground">
                          <span className="font-medium">{item.productTitle}</span>
                          <span className="text-muted-foreground"> × {item.qty}</span>
                          <span className="ml-2 text-xs text-muted-foreground">{item.skuName}</span>
                        </span>
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                          {formatCents(item.unitPriceCents * item.qty, order.currency)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="flex shrink-0 flex-col items-end gap-0.5">
                    <span className="text-xs text-muted-foreground">应付金额</span>
                    <Price cents={order.payableCents} currency={order.currency} size="md" />
                  </div>
                </CardContent>
                <CardFooter className="flex-wrap gap-2 bg-muted/20">
                  <Button asChild variant="ghost" size="sm" data-testid="order-detail-link">
                    <Link
                      to="/orders/$tenantId/$orderId"
                      params={{ tenantId: order.tenantId, orderId: order.id }}
                    >
                      查看详情
                    </Link>
                  </Button>
                  {canRequestRefund(order.status) ? (
                    <Button asChild variant="ghost" size="sm">
                      <Link
                        to="/orders/$tenantId/$orderId"
                        params={{ tenantId: order.tenantId, orderId: order.id }}
                      >
                        <RotateCcw className="size-3.5" strokeWidth={1.8} />
                        申请退款
                      </Link>
                    </Button>
                  ) : null}
                  <div className="ml-auto flex flex-wrap items-center gap-2">
                    {canCancelOrder(order.status) ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="order-row-cancel-button"
                        disabled={cancelling}
                        onClick={() => handleCancel(order)}
                        className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        {cancelling ? (
                          <Loader2 className="size-3.5 animate-spin" strokeWidth={1.8} />
                        ) : (
                          <XCircle className="size-3.5" strokeWidth={1.8} />
                        )}
                        {cancelling ? "取消中…" : "取消订单"}
                      </Button>
                    ) : null}
                    {canConfirmReceipt(order.status) ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="order-row-receive-button"
                        disabled={receiving}
                        onClick={() => handleReceive(order)}
                      >
                        {receiving ? (
                          <Loader2 className="size-3.5 animate-spin" strokeWidth={1.8} />
                        ) : (
                          <PackageCheck className="size-3.5" strokeWidth={1.8} />
                        )}
                        {receiving ? "确认中…" : "确认收货"}
                      </Button>
                    ) : null}
                    {canPayOrder(order.status) ? (
                      <Button
                        type="button"
                        size="sm"
                        data-testid="order-row-pay-button"
                        disabled={paying}
                        onClick={() => handlePay(order)}
                        className="bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] text-white shadow-sm hover:opacity-95"
                      >
                        {paying ? (
                          <Loader2 className="size-3.5 animate-spin" strokeWidth={1.8} />
                        ) : (
                          <CreditCard className="size-3.5" strokeWidth={1.8} />
                        )}
                        {paying ? "正在发起支付…" : "去支付"}
                      </Button>
                    ) : null}
                  </div>
                </CardFooter>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
