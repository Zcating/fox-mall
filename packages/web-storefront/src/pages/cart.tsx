import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import { ArrowRight, Info, Loader2, ShoppingCart, Ticket, Trash2 } from "lucide-react"
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  cn,
  expectData,
  formatCents,
  formatDateTime,
  messageOfError,
  type CartCoupon,
  type CartGroup,
  type CartItem
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { Price, ProductImage, PromoBadgeBar, ShopHeader, Stepper } from "@/components"
import {
  effectiveCouponSelection,
  groupDiscountCents,
  groupPayableCents,
  readCouponSelection,
  selectedCouponForGroup,
  setGroupCoupon,
  writeCouponSelection,
  type CouponSelection
} from "@/lib/checkout-selection"
import { couponIneligibleReason } from "@/lib/labels"

const formatTime = (value: number | string | null | undefined): string =>
  typeof value === "number" ? formatDateTime(value) : "-"

const isItemInvalid = (item: CartItem): boolean => !item.inStock || item.qty > item.available

interface CouponPickerProps {
  readonly group: CartGroup
  readonly selected: CartCoupon | undefined
  readonly disabled: boolean
  readonly onSelect: (code: string | undefined) => void
}

const CouponPicker = ({ group, selected, disabled, onSelect }: CouponPickerProps) => (
  <div className="flex flex-col gap-2.5 border-t border-border bg-muted/20 px-4 py-4 sm:px-5">
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
      <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
        <Ticket className="size-3.5 text-[#0E9F9B]" strokeWidth={1.8} />
        店铺优惠券
      </span>
      <span className="text-muted-foreground">选择后可立即抵扣本店商品金额</span>
    </div>
    <div role="radiogroup" aria-label={`${group.shop.displayName}优惠券`} className="flex flex-col gap-2">
      <button
        type="button"
        role="radio"
        aria-checked={selected === undefined}
        data-testid="cart-coupon-none"
        disabled={disabled}
        onClick={() => onSelect(undefined)}
        className={cn(
          "flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-60",
          selected === undefined
            ? "border-[#3B82F6] bg-[#3B82F6]/5 text-foreground"
            : "border-border bg-background text-muted-foreground hover:border-[#3B82F6]/40 hover:text-foreground"
        )}
      >
        <span
          className={cn(
            "flex size-4 shrink-0 items-center justify-center rounded-full border",
            selected === undefined ? "border-[#3B82F6]" : "border-input"
          )}
        >
          {selected === undefined ? <span className="size-2 rounded-full bg-[#3B82F6]" /> : null}
        </span>
        不使用优惠券
      </button>
      {group.coupons.map((coupon) => {
        const active = selected?.code === coupon.code
        return (
          <button
            key={coupon.code}
            type="button"
            role="radio"
            aria-checked={active}
            data-testid="cart-coupon-option"
            data-code={coupon.code}
            disabled={disabled || !coupon.eligible}
            onClick={() => onSelect(coupon.code)}
            className={cn(
              "flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed",
              active
                ? "border-[#3B82F6] bg-[#3B82F6]/5"
                : coupon.eligible
                  ? "border-border bg-background hover:border-[#3B82F6]/40 hover:bg-muted/40"
                  : "border-dashed border-border bg-muted/30 opacity-70"
            )}
          >
            <span
              className={cn(
                "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                active ? "border-[#3B82F6]" : "border-input"
              )}
            >
              {active ? <span className="size-2 rounded-full bg-[#3B82F6]" /> : null}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-sm font-semibold tracking-wide text-foreground">{coupon.code}</span>
                {coupon.eligible ? (
                  <span className="rounded bg-rose-500/10 px-1.5 py-0.5 text-[11px] font-medium text-rose-600">
                    立减 {formatCents(coupon.discountCents)}
                  </span>
                ) : (
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                    不可用
                  </span>
                )}
              </span>
              <span className="text-xs text-muted-foreground">
                满 {formatCents(coupon.minSubtotalCents)} 可用 · 有效期至 {formatTime(coupon.validUntilMs)}
              </span>
              {coupon.eligible ? null : (
                <span className="text-xs text-amber-700">{couponIneligibleReason(coupon.reason)}</span>
              )}
            </span>
            {coupon.eligible ? (
              <span className="ml-auto shrink-0 text-sm font-semibold tabular-nums text-rose-600">
                -{formatCents(coupon.applicableDiscountCents)}
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  </div>
)

export const CartPage = () => {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [selection, setSelection] = useState<CouponSelection>(() => readCouponSelection())
  const [actionError, setActionError] = useState<string | undefined>(undefined)

  const cartQuery = useQuery({
    queryKey: ["storefront", "cart", "detail"],
    queryFn: async () => expectData(await api.GET("/storefront/cart"))
  })

  const cart = cartQuery.data

  useEffect(() => {
    if (cart === undefined) return
    writeCouponSelection(effectiveCouponSelection(cart.groups, selection))
  }, [cart, selection])

  const updateQtyMutation = useMutation({
    mutationFn: async (input: { readonly skuId: string; readonly qty: number }) =>
      expectData(
        await api.PUT("/storefront/cart/items/{skuId}", {
          params: { path: { skuId: input.skuId } },
          body: { qty: input.qty }
        })
      ),
    onSuccess: (nextCart) => {
      queryClient.setQueryData(["storefront", "cart", "detail"], nextCart)
      void queryClient.invalidateQueries({ queryKey: ["storefront", "cart"] })
    }
  })

  const removeItemMutation = useMutation({
    mutationFn: async (skuId: string) =>
      expectData(
        await api.DELETE("/storefront/cart/items/{skuId}", { params: { path: { skuId } } })
      ),
    onSuccess: (nextCart) => {
      queryClient.setQueryData(["storefront", "cart", "detail"], nextCart)
      void queryClient.invalidateQueries({ queryKey: ["storefront", "cart"] })
    }
  })

  const pendingSkuId = updateQtyMutation.isPending
    ? updateQtyMutation.variables?.skuId
    : removeItemMutation.isPending
      ? removeItemMutation.variables
      : undefined

  const handleQtyChange = (item: CartItem, qty: number) => {
    if (pendingSkuId !== undefined) return
    if (!Number.isInteger(qty) || qty < 1) return
    if (qty > item.available && qty > item.qty) return
    if (qty === item.qty) return
    setActionError(undefined)
    updateQtyMutation.mutate(
      { skuId: item.skuId, qty },
      { onError: (error) => setActionError(messageOfError(error)) }
    )
  }

  const handleRemove = (item: CartItem) => {
    if (pendingSkuId !== undefined) return
    setActionError(undefined)
    removeItemMutation.mutate(item.skuId, {
      onError: (error) => setActionError(messageOfError(error))
    })
  }

  const handleSelectCoupon = (group: CartGroup, code: string | undefined) => {
    setSelection((previous) => setGroupCoupon(previous, group.tenantId, code))
  }

  const hasInvalidItem =
    cart !== undefined && cart.groups.some((group) => group.items.some(isItemInvalid))

  const totalDiscount =
    cart === undefined
      ? 0
      : cart.groups.reduce((sum, group) => sum + groupDiscountCents(group, selection), 0)

  const estimatedTotal =
    cart === undefined ? 0 : Math.max(cart.totalSubtotalCents - totalDiscount, 0)

  return (
    <div data-testid="cart-page" className="flex flex-col gap-6">
      <PageHeader
        title="购物车"
        description={
          cart === undefined || cart.groups.length === 0
            ? "跨店商品合并下单，按店铺分别结算与配送。"
            : `共 ${cart.totalItems} 件商品，来自 ${cart.groups.length} 家店铺，按店铺分别结算。`
        }
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/products">继续购物</Link>
          </Button>
        }
      />

      <PromoBadgeBar checkoutNote />

      {cartQuery.isPending ? (
        <LoadingState label="正在加载购物车…" />
      ) : cartQuery.isError ? (
        <ErrorState
          message={messageOfError(cartQuery.error)}
          onRetry={() => void cartQuery.refetch()}
        />
      ) : cart === undefined ? (
        <ErrorState message="购物车数据异常，请稍后刷新重试。" />
      ) : cart.groups.length === 0 ? (
        <div data-testid="cart-empty">
          <EmptyState
            title="购物车还是空的"
            description="去挑选几件喜欢的商品吧，加入购物车后可在这里合并结算。"
            action={
              <Button
                asChild
                className="bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] text-white shadow-sm hover:opacity-95"
              >
                <Link to="/products">去逛逛</Link>
              </Button>
            }
          />
        </div>
      ) : (
        <>
          {actionError === undefined ? null : (
            <Alert tone="error" data-testid="cart-error">
              {actionError}
            </Alert>
          )}
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="flex flex-col gap-5">
              {cart.groups.map((group) => {
                const applied = selectedCouponForGroup(group, selection)
                const discount = groupDiscountCents(group, selection)
                const payable = groupPayableCents(group, selection)
                return (
                  <Card
                    key={group.tenantId}
                    data-testid="cart-group"
                    data-tenant-id={group.tenantId}
                    className="overflow-hidden"
                  >
                    <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/30 pb-4">
                      <ShopHeader shop={group.shop} compact className="min-w-0" />
                      <Link
                        to="/shops/$slug"
                        params={{ slug: group.shop.slug }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-[#3B82F6]"
                      >
                        进入店铺
                        <ArrowRight className="size-3.5" strokeWidth={1.8} />
                      </Link>
                    </CardHeader>
                    <CardContent className="p-0">
                      <ul className="divide-y divide-border">
                        {group.items.map((item) => {
                          const qtyPending =
                            updateQtyMutation.isPending &&
                            updateQtyMutation.variables?.skuId === item.skuId
                          const removePending =
                            removeItemMutation.isPending &&
                            removeItemMutation.variables === item.skuId
                          const pending = qtyPending || removePending
                          const lowStock =
                            item.inStock &&
                            item.available > 0 &&
                            item.available <= 5 &&
                            item.qty <= item.available
                          return (
                            <li
                              key={item.skuId}
                              data-testid="cart-item"
                              data-sku-id={item.skuId}
                              className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 sm:p-5"
                            >
                              <Link
                                to="/products/$productId"
                                params={{ productId: item.productId }}
                                className="shrink-0 transition-opacity hover:opacity-90"
                              >
                                <ProductImage title={item.productTitle} className="size-20 rounded-lg" />
                              </Link>
                              <div className="min-w-0 flex-1 basis-44">
                                <Link
                                  to="/products/$productId"
                                  params={{ productId: item.productId }}
                                  className="line-clamp-2 text-sm font-medium text-foreground transition-colors hover:text-[#3B82F6]"
                                >
                                  {item.productTitle}
                                </Link>
                                <p className="mt-1 text-xs text-muted-foreground">{item.skuName}</p>
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                  单价 <span className="tabular-nums">{formatCents(item.unitPriceCents)}</span>
                                </p>
                                {!item.inStock ? (
                                  <p className="mt-1.5 inline-flex items-center gap-1 text-xs text-destructive">
                                    <Info className="size-3.5" strokeWidth={1.8} />
                                    暂时缺货，请移除该商品
                                  </p>
                                ) : item.qty > item.available ? (
                                  <p className="mt-1.5 inline-flex items-center gap-1 text-xs text-destructive">
                                    <Info className="size-3.5" strokeWidth={1.8} />
                                    库存不足，仅剩 {item.available} 件
                                  </p>
                                ) : lowStock ? (
                                  <p className="mt-1.5 text-xs text-amber-700">仅剩 {item.available} 件</p>
                                ) : null}
                              </div>
                              <div className="flex items-center gap-2">
                                <Stepper
                                  value={item.qty}
                                  min={1}
                                  max={item.available}
                                  size="sm"
                                  disabled={pending || !item.inStock || item.available < 1}
                                  onChange={(next) => handleQtyChange(item, next)}
                                />
                              </div>
                              <div className="ml-auto flex items-center gap-2 sm:gap-3">
                                <Price cents={item.lineTotalCents} size="md" className="min-w-20 text-right" />
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  data-testid="cart-item-remove"
                                  disabled={pending}
                                  onClick={() => handleRemove(item)}
                                  className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                >
                                  {removePending ? (
                                    <Loader2 className="size-3.5 animate-spin" strokeWidth={1.8} />
                                  ) : (
                                    <Trash2 className="size-3.5" strokeWidth={1.8} />
                                  )}
                                  {removePending ? "移除中…" : "移除"}
                                </Button>
                              </div>
                            </li>
                          )
                        })}
                      </ul>
                      {group.couponsEnabled && group.coupons.length > 0 ? (
                        <CouponPicker
                          group={group}
                          selected={applied}
                          disabled={pendingSkuId !== undefined}
                          onSelect={(code) => handleSelectCoupon(group, code)}
                        />
                      ) : null}
                      <div className="flex flex-col gap-1.5 border-t border-border bg-muted/20 px-4 py-3.5 text-sm sm:px-5">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-muted-foreground">商品小计</span>
                          <span className="tabular-nums text-foreground">
                            {formatCents(group.subtotalCents)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-muted-foreground">
                            优惠券折扣{applied === undefined ? "" : `（${applied.code}）`}
                          </span>
                          <span
                            className={cn(
                              "tabular-nums",
                              discount > 0 ? "text-rose-600" : "text-muted-foreground"
                            )}
                          >
                            {discount > 0 ? `-${formatCents(discount)}` : formatCents(0)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3 pt-1">
                          <span className="font-medium text-foreground">店铺应付</span>
                          <Price cents={payable} size="md" />
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>

            <aside className="lg:sticky lg:top-24">
              <Card className="overflow-hidden">
                <CardHeader className="flex-row items-center gap-2 border-b border-border bg-muted/30 pb-4">
                  <ShoppingCart className="size-4 text-[#0E9F9B]" strokeWidth={1.8} />
                  <CardTitle className="text-base">订单摘要</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-3 pt-4">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">商品件数</span>
                    <span className="tabular-nums text-foreground">{cart.totalItems} 件</span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">商品金额</span>
                    <span className="tabular-nums text-foreground">
                      {formatCents(cart.totalSubtotalCents)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">优惠金额</span>
                    <span
                      className={cn(
                        "tabular-nums",
                        totalDiscount > 0 ? "text-rose-600" : "text-muted-foreground"
                      )}
                    >
                      {totalDiscount > 0 ? `-${formatCents(totalDiscount)}` : formatCents(0)}
                    </span>
                  </div>
                  <div className="mt-1 flex items-end justify-between gap-3 border-t border-border pt-3">
                    <span className="text-sm font-medium text-foreground">预计应付</span>
                    <Price cents={estimatedTotal} size="lg" />
                  </div>
                  <Button
                    type="button"
                    data-testid="cart-checkout-button"
                    disabled={hasInvalidItem || pendingSkuId !== undefined}
                    onClick={() => void navigate({ to: "/checkout" })}
                    className="mt-1 h-10 w-full bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] text-[15px] text-white shadow-sm hover:opacity-95"
                  >
                    <ShoppingCart className="size-4" strokeWidth={1.8} />
                    去结算（{cart.totalItems} 件）
                  </Button>
                  {hasInvalidItem ? (
                    <p className="text-xs leading-relaxed text-destructive">
                      部分商品库存不足或已下架，请调整数量或移除后再结算。
                    </p>
                  ) : (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      下一步填写收货地址并确认优惠券，提交后按店铺拆分为独立订单。
                    </p>
                  )}
                </CardContent>
              </Card>
            </aside>
          </div>
        </>
      )}
    </div>
  )
}
