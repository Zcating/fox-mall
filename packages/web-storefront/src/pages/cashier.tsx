import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ArrowLeft, Loader2, ShieldCheck } from "lucide-react"
import {
  Alert,
  ApiRequestError,
  Button,
  Card,
  CardContent,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  expectData,
  formatCents,
  messageOfError
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { OrderStatusBadge, Price } from "@/components"
import { canPayOrder } from "@/lib/labels"

interface CashierPageProps {
  readonly tenantId: string
  readonly orderId: string
  readonly paymentId: string
}

const describeOrderError = (error: unknown): string => {
  if (error instanceof ApiRequestError) {
    if (error.status === 404) return "订单不存在或无权查看。"
    if (error.status === 403) return "无权查看该订单。"
  }
  return messageOfError(error)
}

export const CashierPage = ({ tenantId, orderId, paymentId }: CashierPageProps) => {
  const queryClient = useQueryClient()
  const [confirmed, setConfirmed] = useState(false)

  const orderQuery = useQuery({
    queryKey: ["storefront", "order", tenantId, orderId],
    queryFn: async () =>
      expectData(
        await api.GET("/storefront/orders/{tenantId}/{orderId}", {
          params: { path: { tenantId, orderId } }
        })
      )
  })

  const confirmMutation = useMutation({
    mutationFn: async () =>
      expectData(
        await api.POST("/storefront/orders/{tenantId}/{orderId}/payments/{paymentId}/confirm", {
          params: { path: { tenantId, orderId, paymentId } }
        })
      ),
    onSuccess: () => {
      setConfirmed(true)
      void queryClient.invalidateQueries({ queryKey: ["storefront"] })
    }
  })

  const order = orderQuery.data?.order
  const items = orderQuery.data?.items ?? []
  const itemCount = items.reduce((sum, item) => sum + item.qty, 0)
  const closed = order !== undefined && order.status === "cancelled"
  const settled = confirmed || (order !== undefined && !canPayOrder(order.status))

  return (
    <div
      data-testid="cashier-page"
      className="mx-auto flex w-full max-w-lg flex-col gap-4 py-2"
    >
      <PageHeader
        title="收银台"
        description="确认支付后订单将进入商户发货流程。"
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link to="/orders/$tenantId/$orderId" params={{ tenantId, orderId }}>
              <ArrowLeft className="size-3.5" strokeWidth={1.8} />
              返回订单
            </Link>
          </Button>
        }
      />

      {orderQuery.isPending ? (
        <LoadingState label="正在加载支付信息…" />
      ) : orderQuery.isError ? (
        <ErrorState
          message={describeOrderError(orderQuery.error)}
          onRetry={() => void orderQuery.refetch()}
        />
      ) : order === undefined ? (
        <EmptyState
          title="未找到订单"
          description="订单可能不存在或无权查看。"
          action={
            <Button asChild variant="outline" size="sm">
              <Link to="/orders">返回我的订单</Link>
            </Button>
          }
        />
      ) : (
        <Card className="overflow-hidden shadow-md">
          <div className="bg-linear-to-br from-[#3B82F6] to-[#0E9F9B] px-6 py-6 text-white">
            <div className="flex items-center justify-between gap-3">
              <span className="truncate text-xs font-medium tracking-wide text-white/80">
                订单号 {order.orderNo}
              </span>
              <span className="shrink-0 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium text-white">
                模拟收银台
              </span>
            </div>
            <div className="mt-4">
              <p className="text-xs text-white/80">应付金额</p>
              <div data-testid="cashier-amount" className="mt-0.5">
                <Price
                  cents={order.payableCents}
                  currency={order.currency}
                  size="lg"
                  className="text-white"
                />
              </div>
            </div>
            <p className="mt-2 text-xs text-white/80">
              共 {itemCount} 件商品
              {settled && !closed ? " · 已完成支付" : closed ? " · 订单已取消" : " · 等待支付"}
            </p>
          </div>

          <CardContent className="flex flex-col gap-4 pt-5">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
              <div className="flex flex-col gap-1">
                <dt className="text-xs text-muted-foreground">订单状态</dt>
                <dd className="flex">
                  <OrderStatusBadge status={order.status} />
                </dd>
              </div>
              <div className="flex flex-col gap-1">
                <dt className="text-xs text-muted-foreground">已付金额</dt>
                <dd className="text-sm font-medium tabular-nums text-foreground">
                  {formatCents(order.paidCents, order.currency)}
                </dd>
              </div>
              <div className="col-span-2 flex flex-col gap-1">
                <dt className="text-xs text-muted-foreground">支付单号</dt>
                <dd className="break-all font-mono text-xs text-foreground/80">{paymentId}</dd>
              </div>
            </dl>

            {settled ? (
              closed ? (
                <Alert tone="warning" data-testid="cashier-closed" className="flex-col gap-3">
                  <div>
                    <p className="text-sm font-semibold">订单已取消，无法支付</p>
                    <p className="mt-0.5 text-xs opacity-80">
                      该订单已取消，无需支付；如仍需购买请重新下单。
                    </p>
                  </div>
                  <div>
                    <Button asChild size="sm" variant="outline">
                      <Link to="/orders/$tenantId/$orderId" params={{ tenantId, orderId }}>
                        查看订单
                      </Link>
                    </Button>
                  </div>
                </Alert>
              ) : (
                <Alert tone="success" data-testid="cashier-success" className="flex-col gap-3">
                  <div>
                    <p className="text-sm font-semibold">
                      {confirmed ? "支付成功" : "该订单已支付"}
                    </p>
                    <p className="mt-0.5 text-xs opacity-80">
                      {confirmed
                        ? "订单状态已更新，商户将尽快为你备货发货。"
                        : "无需重复支付，可前往订单详情查看最新进度。"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      asChild
                      size="sm"
                      className="bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] text-white hover:opacity-95"
                    >
                      <Link to="/orders/$tenantId/$orderId" params={{ tenantId, orderId }}>
                        查看订单
                      </Link>
                    </Button>
                    <Button asChild size="sm" variant="outline">
                      <Link to="/products">继续购物</Link>
                    </Button>
                  </div>
                </Alert>
              )
            ) : (
              <>
                {confirmMutation.isError ? (
                  <Alert tone="error" data-testid="cashier-error">
                    {messageOfError(confirmMutation.error)}
                  </Alert>
                ) : null}
                <Button
                  type="button"
                  data-testid="cashier-confirm-button"
                  disabled={confirmMutation.isPending}
                  onClick={() => confirmMutation.mutate()}
                  className="h-11 w-full bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] text-base text-white shadow-sm hover:opacity-95"
                >
                  {confirmMutation.isPending ? (
                    <>
                      <Loader2 className="size-4 animate-spin" strokeWidth={1.8} />
                      支付处理中…
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="size-4" strokeWidth={1.8} />
                      确认支付 {formatCents(order.payableCents, order.currency)}
                    </>
                  )}
                </Button>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">
                    这是模拟收银台，不会产生真实扣款。
                  </p>
                  <Button asChild variant="ghost" size="sm">
                    <Link to="/orders/$tenantId/$orderId" params={{ tenantId, orderId }}>
                      稍后支付
                    </Link>
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
