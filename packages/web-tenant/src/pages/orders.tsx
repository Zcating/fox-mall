import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { RefreshCw } from "lucide-react"
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  PageHeader,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  expectData,
  formatCents,
  messageOfError
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { orderStatusLabels, orderStatusTone, type OrderStatus, type OrderStatusValue } from "@/lib/labels"
import { formatTimestamp } from "@/lib/time"

const ORDER_STATUS_OPTIONS: ReadonlyArray<OrderStatusValue> = [
  "created",
  "pending_payment",
  "paid",
  "fulfilling",
  "shipped",
  "completed",
  "cancelled",
  "refunding",
  "refunded"
]

export const OrdersPage = () => {
  const [statusFilter, setStatusFilter] = useState<OrderStatusValue | "">("")

  const ordersQuery = useQuery({
    queryKey: ["tenant", "orders", statusFilter],
    queryFn: async () => {
      if (statusFilter === "") {
        return expectData(await api.GET("/merchant/orders")).orders
      }
      return expectData(
        await api.GET("/merchant/orders", {
          params: { query: { status: statusFilter as OrderStatus } }
        })
      ).orders
    }
  })

  const orders = ordersQuery.data ?? []

  const handleStatusChange = (value: string) => {
    const matched = ORDER_STATUS_OPTIONS.find((status) => status === value)
    setStatusFilter(matched ?? "")
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="订单与履约" description="查看本店订单，进入详情发货或退款。" />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-full max-w-52">
          <Field label="订单状态" htmlFor="order-status-filter">
            <Select
              id="order-status-filter"
              data-testid="order-status-filter"
              value={statusFilter}
              onChange={(event) => handleStatusChange(event.target.value)}
            >
              <option value="">全部订单</option>
              {ORDER_STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>
                  {orderStatusLabels[status]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">共 {orders.length} 笔订单</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void ordersQuery.refetch()}
            disabled={ordersQuery.isFetching}
          >
            <RefreshCw
              className={ordersQuery.isFetching ? "size-3.5 animate-spin" : "size-3.5"}
              strokeWidth={1.7}
            />
            刷新
          </Button>
        </div>
      </div>

      {ordersQuery.isPending ? (
        <LoadingState label="正在加载订单…" />
      ) : ordersQuery.isError ? (
        <ErrorState message={messageOfError(ordersQuery.error)} onRetry={() => void ordersQuery.refetch()} />
      ) : orders.length === 0 ? (
        <EmptyState
          title={statusFilter === "" ? "暂无订单" : "该状态下暂无订单"}
          description={
            statusFilter === ""
              ? "顾客下单后将在此显示订单。"
              : "可切换订单状态筛选查看其他订单。"
          }
          action={
            statusFilter === "" ? undefined : (
              <Button type="button" variant="outline" size="sm" onClick={() => setStatusFilter("")}>
                清除筛选
              </Button>
            )
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>订单号</TableHead>
                <TableHead>状态</TableHead>
                <TableHead className="text-right">应付金额</TableHead>
                <TableHead className="text-right">实付金额</TableHead>
                <TableHead className="text-right">平台佣金</TableHead>
                <TableHead>优惠券</TableHead>
                <TableHead>下单时间</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.map((order) => (
                <TableRow key={order.id} data-testid="order-row" data-order-id={order.id}>
                  <TableCell className="font-medium text-foreground">{order.orderNo}</TableCell>
                  <TableCell>
                    <Badge variant={orderStatusTone[order.status]}>{orderStatusLabels[order.status]}</Badge>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatCents(order.payableCents, order.currency)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatCents(order.paidCents, order.currency)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatCents(order.commissionCents, order.currency)}
                  </TableCell>
                  <TableCell>{order.couponCode ?? "-"}</TableCell>
                  <TableCell className="text-muted-foreground">{formatTimestamp(order.createdAtMs)}</TableCell>
                  <TableCell className="text-right">
                    <Link
                      to="/orders/$orderId"
                      params={{ orderId: order.id }}
                      data-testid="order-detail-link"
                      className="text-sm font-medium text-primary underline-offset-4 hover:underline"
                    >
                      查看详情
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  )
}
