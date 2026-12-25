import { useState } from "react"
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Download, Loader2, Printer, RefreshCw, Truck } from "lucide-react"
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  expectData,
  formatCents,
  messageOfError,
  useToast,
  type MerchantRefundRequest,
  type Order,
  type OrderView,
  type Warehouse
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { exportMerchantCsv } from "@/lib/download"
import { localizeTenantError } from "@/lib/error-text"
import { orderStatusLabels, orderStatusTone } from "@/lib/labels"
import { formatLocalDate, formatLocalDateTime, maskPhone } from "@/lib/merchant-format"

const ORDER_STATUS_VALUES: ReadonlyArray<Order["status"]> = [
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

const PAGE_SIZE = 10

const SHIP_CARRIERS = ["顺丰速运", "京东物流", "同城配送（自送）"] as const

type ShipCarrier = (typeof SHIP_CARRIERS)[number]

type OrderChipKey = "all" | "pending_payment" | "to_deliver" | "shipped" | "completed" | "aftersale"

type OrderFilterKey = "" | Order["status"] | "to_deliver" | "aftersale"

const ORDER_CHIPS: ReadonlyArray<{ readonly key: OrderChipKey; readonly label: string }> = [
  { key: "all", label: "全部" },
  { key: "pending_payment", label: "待付款" },
  { key: "to_deliver", label: "待发货" },
  { key: "shipped", label: "已发货" },
  { key: "completed", label: "已完成" },
  { key: "aftersale", label: "售后" }
]

const ORDER_FILTER_OPTIONS: ReadonlyArray<{ readonly value: OrderFilterKey; readonly label: string }> = [
  { value: "", label: "全部订单" },
  ...ORDER_STATUS_VALUES.map((status) => ({ value: status, label: orderStatusLabels[status] })),
  { value: "to_deliver", label: "待发货（已支付 / 履约中）" },
  { value: "aftersale", label: "售后订单" }
]

interface ShipLine {
  readonly id: string
  readonly orderNo: string
  readonly trackingNo: string
}

interface ShipFailure {
  readonly id: string
  readonly orderNo: string
  readonly message: string
}

interface ShipOutcome {
  readonly shippedIds: ReadonlyArray<string>
  readonly failures: ReadonlyArray<ShipFailure>
}

const msOf = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined

const formatMs = (value: number | string | null | undefined): string => {
  const ms = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN
  return Number.isFinite(ms) ? formatLocalDateTime(ms) : "—"
}

const shortId = (value: string): string => (value.length <= 8 ? value : value.slice(-8))

const canShipOrder = (order: Pick<Order, "status">): boolean =>
  order.status === "paid" || order.status === "fulfilling"

const localizeShipError = (error: unknown): string => {
  const raw = messageOfError(error)
  if (raw.includes("shipment_not_created")) return "该订单尚未生成发货单，暂时无法发货。"
  if (raw.includes("illegal transition")) return "当前订单状态不支持发货，请刷新后重试。"
  return localizeTenantError(error)
}

const copyText = async (text: string): Promise<boolean> => {
  try {
    if (typeof navigator === "undefined" || navigator.clipboard === undefined) return false
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

const mergeOrders = (lists: ReadonlyArray<ReadonlyArray<Order>>): ReadonlyArray<Order> => {
  const seen = new Set<string>()
  const merged: Array<Order> = []
  for (const list of lists) {
    for (const order of list) {
      if (seen.has(order.id)) continue
      seen.add(order.id)
      merged.push(order)
    }
  }
  return merged.sort((left, right) => (msOf(right.createdAtMs) ?? 0) - (msOf(left.createdAtMs) ?? 0))
}

export const OrdersPage = () => {
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [filter, setFilter] = useState<OrderFilterKey>("")
  const [page, setPage] = useState(0)
  const [selectedIds, setSelectedIds] = useState<ReadonlyArray<string>>([])
  const [exporting, setExporting] = useState(false)

  const [shipIds, setShipIds] = useState<ReadonlyArray<string>>([])
  const [shipCarrier, setShipCarrier] = useState<ShipCarrier>("顺丰速运")
  const [shipWarehouseId, setShipWarehouseId] = useState("")
  const [shipTrackings, setShipTrackings] = useState<Readonly<Record<string, string>>>({})
  const [shipFormError, setShipFormError] = useState<string | undefined>(undefined)

  const ordersQuery = useQuery({
    queryKey: ["merchant", "orders", "by-status"],
    queryFn: async () => {
      const lists = await Promise.all(
        ORDER_STATUS_VALUES.map(async (status) => {
          const data = expectData(
            await api.GET("/merchant/orders", {
              params: { query: { status, limit: "100" } }
            })
          )
          return data.orders
        })
      )
      return mergeOrders(lists)
    }
  })

  const refundRequestsQuery = useQuery({
    queryKey: ["merchant", "refund-requests"],
    queryFn: async () =>
      expectData(
        await api.GET("/merchant/refund-requests", { params: { query: { limit: "100" } } })
      ).refundRequests
  })

  const warehousesQuery = useQuery({
    queryKey: ["merchant", "warehouses"],
    queryFn: async () => expectData(await api.GET("/merchant/warehouses")).warehouses
  })

  const shipMutation = useMutation({
    mutationFn: async (input: {
      readonly carrier: string
      readonly lines: ReadonlyArray<ShipLine>
    }): Promise<ShipOutcome> => {
      const shippedIds: Array<string> = []
      const failures: Array<ShipFailure> = []
      for (const line of input.lines) {
        try {
          await expectData(
            await api.POST("/merchant/orders/{id}/deliver", {
              params: { path: { id: line.id } },
              body: { carrier: input.carrier, trackingNo: line.trackingNo }
            })
          )
          shippedIds.push(line.id)
        } catch (error) {
          failures.push({ id: line.id, orderNo: line.orderNo, message: localizeShipError(error) })
        }
      }
      return { shippedIds, failures }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["merchant", "orders"] })
      void queryClient.invalidateQueries({ queryKey: ["merchant", "order"] })
      void queryClient.invalidateQueries({ queryKey: ["merchant", "dashboard"] })
      void queryClient.invalidateQueries({ queryKey: ["merchant", "inventory"] })
    }
  })

  const allOrders: ReadonlyArray<Order> = ordersQuery.data ?? []
  const refundRequests: ReadonlyArray<MerchantRefundRequest> = refundRequestsQuery.data ?? []
  const warehouses: ReadonlyArray<Warehouse> = warehousesQuery.data ?? []

  const aftersaleOrderIds = new Set(refundRequests.map((request) => request.orderId))
  const pendingRefundCount = refundRequests.filter((request) => request.status === "pending").length

  const filteredOrders = allOrders.filter((order) => {
    if (filter === "") return true
    if (filter === "to_deliver") return canShipOrder(order)
    if (filter === "aftersale") return aftersaleOrderIds.has(order.id)
    return order.status === filter
  })

  const pageCount = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount - 1)
  const pageOrders = filteredOrders.slice(currentPage * PAGE_SIZE, currentPage * PAGE_SIZE + PAGE_SIZE)

  const detailQueries = useQueries({
    queries: pageOrders.map((order) => ({
      queryKey: ["merchant", "order", order.id] as const,
      queryFn: async () =>
        expectData(
          await api.GET("/merchant/orders/{id}", { params: { path: { id: order.id } } })
        ),
      staleTime: 30_000
    }))
  })

  const detailStateByOrderId = new Map<
    string,
    { readonly data: OrderView | undefined; readonly pending: boolean }
  >()
  pageOrders.forEach((order, index) => {
    const query = detailQueries[index]
    detailStateByOrderId.set(order.id, {
      data: query?.data,
      pending: query?.isPending ?? false
    })
  })

  const todayKey = formatLocalDate(Date.now())
  const todayCount = allOrders.filter((order) => {
    const ms = msOf(order.createdAtMs)
    return ms !== undefined && formatLocalDate(ms) === todayKey
  }).length
  const toDeliverCount = allOrders.filter(canShipOrder).length

  const chipCounts: Readonly<Record<OrderChipKey, number>> = {
    all: allOrders.length,
    pending_payment: allOrders.filter((order) => order.status === "pending_payment").length,
    to_deliver: toDeliverCount,
    shipped: allOrders.filter((order) => order.status === "shipped").length,
    completed: allOrders.filter((order) => order.status === "completed").length,
    aftersale: allOrders.filter((order) => aftersaleOrderIds.has(order.id)).length
  }

  const subtitleReady = ordersQuery.isSuccess && refundRequestsQuery.isSuccess
  const headerDescription = subtitleReady
    ? `今日 ${todayCount} 单 · 待发货 ${toDeliverCount} · 待售后 ${pendingRefundCount}`
    : "订单履约、发货与售后处理"

  const selectedSet = new Set(selectedIds)
  const selectedShipOrders = allOrders.filter(
    (order) => canShipOrder(order) && selectedSet.has(order.id)
  )
  const pageShippable = pageOrders.filter(canShipOrder)
  const allPageSelected =
    pageShippable.length > 0 && pageShippable.every((order) => selectedSet.has(order.id))

  const shipOrders = shipIds
    .map((id) => allOrders.find((order) => order.id === id))
    .filter((order): order is Order => order !== undefined)
  const shipDialogOpen = shipIds.length > 0 && shipOrders.length > 0
  const singleShipOrder = shipOrders.length === 1 ? shipOrders[0] : undefined
  const shipIsBatch = shipOrders.length > 1
  const shipWarehouseValue =
    shipWarehouseId !== "" && warehouses.some((warehouse) => warehouse.id === shipWarehouseId)
      ? shipWarehouseId
      : (warehouses[0]?.id ?? "")

  const shipErrorText =
    shipFormError ??
    (shipMutation.isError ? localizeTenantError(shipMutation.error) : undefined)

  const refreshing = ordersQuery.isFetching || refundRequestsQuery.isFetching

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const data = await exportMerchantCsv("orders")
      toast({ title: "已导出订单明细", description: data.filename, tone: "success" })
    } catch (error) {
      toast({ title: "导出失败", description: localizeTenantError(error), tone: "error" })
    } finally {
      setExporting(false)
    }
  }

  const refreshAll = () => {
    void ordersQuery.refetch()
    void refundRequestsQuery.refetch()
    void queryClient.invalidateQueries({ queryKey: ["merchant", "order"] })
  }

  const applyChip = (key: OrderChipKey) => {
    setFilter(key === "all" ? "" : key)
    setPage(0)
  }

  const handleStatusFilterChange = (value: string) => {
    const matched = ORDER_FILTER_OPTIONS.find((option) => option.value === value)
    setFilter(matched?.value ?? "")
    setPage(0)
  }

  const clearFilter = () => {
    setFilter("")
    setPage(0)
  }

  const handleToggleAllPage = (checked: boolean) => {
    if (checked) {
      const next = new Set(selectedIds)
      for (const order of pageShippable) next.add(order.id)
      setSelectedIds([...next])
      return
    }
    const removable = new Set(pageShippable.map((order) => order.id))
    setSelectedIds(selectedIds.filter((id) => !removable.has(id)))
  }

  const handleToggleOrder = (orderId: string, checked: boolean) => {
    if (checked) {
      if (!selectedIds.includes(orderId)) setSelectedIds([...selectedIds, orderId])
      return
    }
    setSelectedIds(selectedIds.filter((id) => id !== orderId))
  }

  const openShip = (order: Order) => {
    setShipIds([order.id])
    setShipCarrier("顺丰速运")
    setShipWarehouseId(warehouses[0]?.id ?? "")
    setShipTrackings({})
    setShipFormError(undefined)
    shipMutation.reset()
  }

  const openBatchShip = () => {
    if (selectedShipOrders.length === 0) {
      toast({
        title: "请先勾选待发货订单",
        description: "批量发货仅支持已支付或履约中的订单，勾选后再点击「批量发货」。",
        tone: "default"
      })
      return
    }
    setShipIds(selectedShipOrders.map((order) => order.id))
    setShipCarrier("顺丰速运")
    setShipWarehouseId(warehouses[0]?.id ?? "")
    setShipTrackings({})
    setShipFormError(undefined)
    shipMutation.reset()
  }

  const closeShip = () => {
    if (shipMutation.isPending) return
    setShipIds([])
    setShipTrackings({})
    setShipFormError(undefined)
    shipMutation.reset()
  }

  const handleCarrierChange = (value: string) => {
    const matched = SHIP_CARRIERS.find((carrier) => carrier === value)
    if (matched !== undefined) setShipCarrier(matched)
  }

  const handleTrackingChange = (orderId: string, value: string) => {
    setShipTrackings((previous) => ({ ...previous, [orderId]: value }))
    if (shipFormError !== undefined) setShipFormError(undefined)
    if (shipMutation.isError) shipMutation.reset()
  }

  const handleShipConfirm = () => {
    if (shipMutation.isPending || shipOrders.length === 0) return
    setShipFormError(undefined)
    const lines: Array<ShipLine> = []
    for (const order of shipOrders) {
      const trackingNo = (shipTrackings[order.id] ?? "").trim()
      if (trackingNo.length === 0) {
        setShipFormError(`请填写订单 ${order.orderNo} 的运单号。`)
        return
      }
      lines.push({ id: order.id, orderNo: order.orderNo, trackingNo })
    }
    const carrier = shipCarrier
    const attempted = shipOrders
    shipMutation.mutate(
      { carrier, lines },
      {
        onSuccess: (outcome) => {
          const succeeded = new Set(outcome.shippedIds)
          setSelectedIds((previous) => previous.filter((id) => !succeeded.has(id)))
          if (outcome.failures.length === 0) {
            const shippedCount = outcome.shippedIds.length
            setShipIds([])
            setShipTrackings({})
            setShipFormError(undefined)
            const first = attempted[0]
            toast({
              title: "发货成功，库存已扣减，C 端已同步物流",
              description:
                shippedCount === 1 && first !== undefined
                  ? `订单 ${first.orderNo} 已通过${carrier}发货，运单号 ${lines[0]?.trackingNo ?? ""}。`
                  : `共 ${shippedCount} 笔订单已发货，物流信息已同步至 C 端。`,
              tone: "success"
            })
            return
          }
          const failureIds = outcome.failures.map((failure) => failure.id)
          setShipIds(failureIds)
          setShipTrackings((previous) => {
            const next: Record<string, string> = {}
            for (const id of failureIds) {
              const value = previous[id]
              if (value !== undefined) next[id] = value
            }
            return next
          })
          const failureSummary = outcome.failures
            .map((failure) => `${failure.orderNo}：${failure.message}`)
            .join("；")
          const shippedCount = outcome.shippedIds.length
          if (shippedCount === 0) {
            setShipFormError(failureSummary)
            toast({
              title: "发货失败",
              description: outcome.failures[0]?.message,
              tone: "error"
            })
            return
          }
          setShipFormError(`已发货 ${shippedCount} 笔，${outcome.failures.length} 笔发货失败：${failureSummary}`)
          toast({
            title: `已发货 ${shippedCount} 笔，${outcome.failures.length} 笔失败`,
            description: failureSummary,
            tone: "default"
          })
        },
        onError: (error) => {
          const message = localizeTenantError(error)
          setShipFormError(message)
          toast({ title: "发货失败", description: message, tone: "error" })
        }
      }
    )
  }

  const handleCopyRemark = async (order: Order) => {
    const address = order.shippingAddress
    const recipientLine =
      address === null
        ? "收货信息：—"
        : `收货人：${address.recipientName.trim() === "" ? "—" : address.recipientName} ${maskPhone(address.phone)}`
    const summary = [
      `订单号：${order.orderNo}`,
      `状态：${orderStatusLabels[order.status]}`,
      `应付金额：${formatCents(order.payableCents, order.currency)}`,
      `实付金额：${formatCents(order.paidCents, order.currency)}`,
      `下单时间：${formatMs(order.createdAtMs)}`,
      `优惠券：${order.couponCode ?? "未使用"}`,
      recipientLine,
      order.cancelReason === null ? null : `取消原因：${order.cancelReason}`
    ]
      .filter((line): line is string => line !== null)
      .join("；")
    const copied = await copyText(summary)
    toast({
      title: "已复制订单备注",
      description: copied ? summary : `${summary}（浏览器未授权剪贴板，已在此展示）`,
      tone: "success"
    })
  }

  return (
    <div data-testid="page-orders" className="flex flex-col gap-5">
      <PageHeader
        title="订单中心"
        description={headerDescription}
        actions={
          <>
            <Button type="button" variant="outline" data-testid="print-page" onClick={() => window.print()}>
              <Printer className="size-4" strokeWidth={1.7} />
              打印
            </Button>
            <Button
              type="button"
              variant="outline"
              data-testid="export-csv"
              disabled={exporting}
              onClick={() => void handleExport()}
            >
              {exporting ? (
                <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
              ) : (
                <Download className="size-4" strokeWidth={1.7} />
              )}
              导出
            </Button>
            <Button type="button" data-testid="orders-batch-ship-button" onClick={openBatchShip}>
              <Truck className="size-4" strokeWidth={1.7} />
              批量发货
              {selectedShipOrders.length > 0 ? `（${selectedShipOrders.length}）` : ""}
            </Button>
          </>
        }
      />

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="订单快捷筛选">
          {ORDER_CHIPS.map((chip) => {
            const active = chip.key === "all" ? filter === "" : filter === chip.key
            return (
              <button
                key={chip.key}
                type="button"
                data-testid={`order-chip-${chip.key}`}
                aria-pressed={active}
                onClick={() => applyChip(chip.key)}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  active
                    ? "border-primary bg-primary font-medium text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                {chip.label}{" "}
                <span
                  className={cn(
                    "rounded-full px-1.5 text-xs leading-5 tabular-nums",
                    active
                      ? "bg-primary-foreground/20 text-primary-foreground"
                      : "bg-muted text-muted-foreground"
                  )}
                >
                  {chipCounts[chip.key]}
                </span>
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="w-full max-w-64">
            <Field label="订单状态" htmlFor="order-status-filter">
              <Select
                id="order-status-filter"
                data-testid="order-status-filter"
                value={filter}
                onChange={(event) => handleStatusFilterChange(event.target.value)}
              >
                {ORDER_FILTER_OPTIONS.map((option) => (
                  <option key={option.value === "" ? "all" : option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground tabular-nums">
              共 {filteredOrders.length} 笔订单
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="orders-refresh-button"
              disabled={refreshing}
              onClick={refreshAll}
            >
              <RefreshCw className={cn("size-3.5", refreshing && "animate-spin")} strokeWidth={1.7} />
              刷新
            </Button>
          </div>
        </div>
      </div>

      <Card className="overflow-hidden">
        {ordersQuery.isPending ? (
          <LoadingState label="正在加载订单…" />
        ) : ordersQuery.isError ? (
          <ErrorState
            message={localizeTenantError(ordersQuery.error)}
            onRetry={() => void ordersQuery.refetch()}
            className="m-4"
          />
        ) : filteredOrders.length === 0 ? (
          <EmptyState
            title={filter === "" ? "暂无订单" : "该筛选下暂无订单"}
            description={
              filter === ""
                ? "顾客下单后将在此显示订单，可在订单详情中发货或发起退款。"
                : "可切换快捷筛选或订单状态查看其他订单。"
            }
            className="m-4"
            action={
              filter === "" ? undefined : (
                <Button type="button" variant="outline" size="sm" onClick={clearFilter}>
                  清除筛选
                </Button>
              )
            }
          />
        ) : (
          <>
            <Table className="min-w-[980px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 pr-1">
                    <Checkbox
                      checked={allPageSelected}
                      disabled={pageShippable.length === 0 || shipMutation.isPending}
                      aria-label="选择本页待发货订单"
                      data-testid="order-select-all"
                      onCheckedChange={handleToggleAllPage}
                    />
                  </TableHead>
                  <TableHead>订单号</TableHead>
                  <TableHead>买家</TableHead>
                  <TableHead>商品</TableHead>
                  <TableHead className="text-right">金额</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>下单时间</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageOrders.map((order) => {
                  const shippable = canShipOrder(order)
                  const detailState = detailStateByOrderId.get(order.id)
                  const detail = detailState?.data
                  const firstItem = detail?.items[0]
                  const address = order.shippingAddress
                  const recipientName = address?.recipientName.trim() ?? ""
                  const buyerSecondary =
                    address === null ? `客户 ${shortId(order.customerId)}` : maskPhone(address.phone)
                  return (
                    <TableRow
                      key={order.id}
                      data-testid="order-row"
                      data-order-id={order.id}
                      data-order-status={order.status}
                    >
                      <TableCell className="align-top">
                        <Checkbox
                          checked={selectedSet.has(order.id)}
                          disabled={!shippable || shipMutation.isPending}
                          aria-label={`选择待发货订单：${order.orderNo}`}
                          title={shippable ? "选择用于批量发货" : "仅待发货订单可批量发货"}
                          data-testid="order-select-checkbox"
                          onCheckedChange={(checked) => handleToggleOrder(order.id, checked)}
                        />
                      </TableCell>
                      <TableCell className="align-top font-medium whitespace-nowrap text-foreground">
                        {order.orderNo}
                      </TableCell>
                      <TableCell className="max-w-[150px] align-top">
                        <p className="truncate text-sm text-foreground" title={recipientName || undefined}>
                          {recipientName === "" ? "—" : recipientName}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground tabular-nums">
                          {buyerSecondary}
                        </p>
                      </TableCell>
                      <TableCell className="max-w-[220px] align-top">
                        {firstItem !== undefined ? (
                          <>
                            <p className="truncate text-sm text-foreground" title={firstItem.productTitle}>
                              {firstItem.productTitle}{" "}
                              <span className="text-muted-foreground">× {firstItem.qty}</span>
                            </p>
                            {detail !== undefined && detail.items.length > 1 ? (
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                共 {detail.items.length} 种商品
                              </p>
                            ) : null}
                          </>
                        ) : detailState?.pending === true ? (
                          <span className="text-xs text-muted-foreground">加载中…</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right align-top whitespace-nowrap tabular-nums">
                        <p className="text-sm font-semibold text-foreground">
                          {formatCents(order.payableCents, order.currency)}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          实付 {formatCents(order.paidCents, order.currency)}
                        </p>
                      </TableCell>
                      <TableCell className="align-top">
                        <Badge variant={orderStatusTone[order.status]}>
                          {orderStatusLabels[order.status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="align-top text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                        {formatMs(order.createdAtMs)}
                      </TableCell>
                      <TableCell className="text-right align-top">
                        <div className="flex items-center justify-end gap-0.5 whitespace-nowrap">
                          {shippable ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="px-1.5 text-primary hover:text-primary"
                              data-testid="order-ship-button"
                              disabled={shipMutation.isPending}
                              onClick={() => openShip(order)}
                            >
                              发货
                            </Button>
                          ) : null}
                          <Button
                            asChild
                            variant="ghost"
                            size="xs"
                            className="px-1.5 text-primary hover:text-primary"
                          >
                            <Link
                              to="/orders/$orderId"
                              params={{ orderId: order.id }}
                              data-testid="order-detail-link"
                            >
                              详情
                            </Link>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            className="px-1.5 text-muted-foreground hover:text-foreground"
                            data-testid="order-remark-button"
                            onClick={() => void handleCopyRemark(order)}
                          >
                            备注
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5">
              <span className="text-xs text-muted-foreground tabular-nums">
                第 {currentPage + 1} / {pageCount} 页 · 每页 {PAGE_SIZE} 单 · 共 {filteredOrders.length} 单
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  data-testid="order-page-prev"
                  disabled={currentPage <= 0}
                  onClick={() => setPage(Math.max(0, currentPage - 1))}
                >
                  上一页
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  data-testid="order-page-next"
                  disabled={currentPage >= pageCount - 1}
                  onClick={() => setPage(Math.min(pageCount - 1, currentPage + 1))}
                >
                  下一页
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      <Dialog
        open={shipDialogOpen}
        onOpenChange={(open) => {
          if (!open) closeShip()
        }}
      >
        <DialogContent
          data-testid="order-ship-dialog"
          className="max-h-[88vh] w-[calc(100vw-2rem)] max-w-lg overflow-y-auto"
        >
          <DialogHeader>
            <DialogTitle>
              {singleShipOrder === undefined
                ? `批量发货 · ${shipOrders.length} 单`
                : `发货 · ${singleShipOrder.orderNo}`}
            </DialogTitle>
            <DialogDescription>
              {shipIsBatch
                ? "为所选待发货订单填写运单号，发货后将自动扣减成品仓库存，并同步物流状态到 C 端商城。"
                : "填写物流公司、运单号与发货仓库，发货后将自动扣减成品仓库存，并同步物流状态到 C 端商城。"}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="物流公司" htmlFor="order-ship-carrier">
              <Select
                id="order-ship-carrier"
                data-testid="order-ship-carrier-select"
                value={shipCarrier}
                disabled={shipMutation.isPending}
                onChange={(event) => handleCarrierChange(event.target.value)}
              >
                {SHIP_CARRIERS.map((carrier) => (
                  <option key={carrier} value={carrier}>
                    {carrier}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="发货仓库"
              htmlFor="order-ship-warehouse"
              hint={
                warehousesQuery.isPending
                  ? "正在加载仓库…"
                  : warehouses.length === 0
                    ? "暂无可用仓库，可先在「商品管理 › 库存与流水」中新建仓库"
                    : "发货后将自动扣减成品仓库存，并同步物流状态到 C 端商城"
              }
            >
              <Select
                id="order-ship-warehouse"
                data-testid="order-ship-warehouse-select"
                value={shipWarehouseValue}
                disabled={shipMutation.isPending || warehouses.length === 0}
                onChange={(event) => setShipWarehouseId(event.target.value)}
              >
                {warehouses.length === 0 ? (
                  <option value="">暂无仓库</option>
                ) : (
                  warehouses.map((warehouse) => (
                    <option key={warehouse.id} value={warehouse.id}>
                      {warehouse.name}
                    </option>
                  ))
                )}
              </Select>
            </Field>
          </div>

          {singleShipOrder !== undefined ? (
            <Field
              label="运单号"
              htmlFor="order-ship-tracking"
              hint={`订单 ${singleShipOrder.orderNo} · 应付 ${formatCents(singleShipOrder.payableCents, singleShipOrder.currency)}`}
            >
              <Input
                id="order-ship-tracking"
                data-testid="order-ship-tracking-input"
                placeholder="请输入运单号"
                autoComplete="off"
                value={shipTrackings[singleShipOrder.id] ?? ""}
                disabled={shipMutation.isPending}
                onChange={(event) => handleTrackingChange(singleShipOrder.id, event.target.value)}
              />
            </Field>
          ) : (
            <div className="flex max-h-64 flex-col gap-2 overflow-y-auto pr-0.5">
              {shipOrders.map((order, index) => (
                <div
                  key={order.id}
                  className="rounded-lg border border-border bg-muted/25 px-3 py-2.5"
                  data-testid="order-ship-batch-item"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium text-foreground">{order.orderNo}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {orderStatusLabels[order.status]} · {formatCents(order.payableCents, order.currency)}
                    </span>
                  </div>
                  <Field className="mt-2" label="运单号" htmlFor={`order-ship-tracking-${index}`}>
                    <Input
                      id={`order-ship-tracking-${index}`}
                      data-testid="order-ship-tracking-input"
                      placeholder="请输入运单号"
                      autoComplete="off"
                      value={shipTrackings[order.id] ?? ""}
                      disabled={shipMutation.isPending}
                      onChange={(event) => handleTrackingChange(order.id, event.target.value)}
                    />
                  </Field>
                </div>
              ))}
            </div>
          )}

          {shipErrorText === undefined ? null : (
            <Alert tone="error" data-testid="order-ship-error">
              {shipErrorText}
            </Alert>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              data-testid="order-ship-cancel"
              disabled={shipMutation.isPending}
              onClick={closeShip}
            >
              取消
            </Button>
            <Button
              type="button"
              data-testid="order-ship-confirm"
              disabled={shipMutation.isPending}
              onClick={handleShipConfirm}
            >
              {shipMutation.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                  发货中…
                </>
              ) : (
                "确认发货"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
