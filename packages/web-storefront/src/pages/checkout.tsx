import { useEffect, useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import { ArrowLeft, Check, CreditCard, Loader2, MapPin, Plus, Ticket } from "lucide-react"
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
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
  Textarea,
  cn,
  expectData,
  formatCents,
  formatDateTime,
  makeIdempotencyKey,
  messageOfError,
  type CartCoupon,
  type CartGroup,
  type CheckoutOrder,
  type CheckoutResponse,
  type CustomerAddress
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { OrderStatusBadge, Price, PromoBadgeBar, ShopHeader } from "@/components"
import { canPayOrder, couponIneligibleReason } from "@/lib/labels"
import {
  clearCouponSelection,
  effectiveCouponSelection,
  groupDiscountCents,
  groupPayableCents,
  readCouponSelection,
  selectedCouponForGroup,
  setGroupCoupon,
  writeCouponSelection,
  type CouponSelection
} from "@/lib/checkout-selection"

interface AddressFormState {
  readonly recipientName: string
  readonly phone: string
  readonly province: string
  readonly city: string
  readonly district: string
  readonly detail: string
  readonly isDefault: boolean
}

type AddressTextField = "recipientName" | "phone" | "province" | "city" | "district" | "detail"

const EMPTY_ADDRESS_FORM: AddressFormState = {
  recipientName: "",
  phone: "",
  province: "",
  city: "",
  district: "",
  detail: "",
  isDefault: false
}

const ADDRESS_TEXT_FIELDS: ReadonlyArray<{
  readonly key: AddressTextField
  readonly label: string
}> = [
  { key: "recipientName", label: "收货人姓名" },
  { key: "phone", label: "手机号" },
  { key: "province", label: "省份" },
  { key: "city", label: "城市" },
  { key: "district", label: "区县" },
  { key: "detail", label: "详细地址" }
]

const firstMissingAddressField = (form: AddressFormState): string | undefined => {
  const missing = ADDRESS_TEXT_FIELDS.find((field) => form[field.key].trim().length === 0)
  return missing?.label
}

const formatTime = (value: number | string | null | undefined): string =>
  typeof value === "number" ? formatDateTime(value) : "-"

interface CheckoutCouponPickerProps {
  readonly group: CartGroup
  readonly selected: CartCoupon | undefined
  readonly disabled: boolean
  readonly onSelect: (code: string | undefined) => void
}

const CheckoutCouponPicker = ({
  group,
  selected,
  disabled,
  onSelect
}: CheckoutCouponPickerProps) => (
  <div className="flex flex-col gap-2.5 rounded-lg border border-dashed border-border bg-muted/20 px-3.5 py-3">
    <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
      <Ticket className="size-3.5 text-[#0E9F9B]" strokeWidth={1.8} />
      店铺优惠券
    </div>
    <div role="radiogroup" aria-label={`${group.shop.displayName}优惠券`} className="flex flex-col gap-2">
      <button
        type="button"
        role="radio"
        aria-checked={selected === undefined}
        data-testid="checkout-coupon-none"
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
            data-testid="checkout-coupon-option"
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
                <span className="text-sm font-semibold tracking-wide text-foreground">
                  {coupon.code}
                </span>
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
                满 {formatCents(coupon.minSubtotalCents)} 可用 · 有效期至{" "}
                {formatTime(coupon.validUntilMs)}
              </span>
              {coupon.eligible ? null : (
                <span className="text-xs text-amber-700">
                  {couponIneligibleReason(coupon.reason)}
                </span>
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

export const CheckoutPage = () => {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [selection, setSelection] = useState<CouponSelection>(() => readCouponSelection())
  const [selectedAddressId, setSelectedAddressId] = useState<string | undefined>(undefined)
  const [addressDialogOpen, setAddressDialogOpen] = useState(false)
  const [addressForm, setAddressForm] = useState<AddressFormState>(EMPTY_ADDRESS_FORM)
  const [addressFormError, setAddressFormError] = useState<string | undefined>(undefined)
  const [idempotencyKey, setIdempotencyKey] = useState(() => makeIdempotencyKey("checkout"))
  const [result, setResult] = useState<CheckoutResponse | undefined>(undefined)
  const [shopNames, setShopNames] = useState<Readonly<Record<string, string>>>({})
  const [payError, setPayError] = useState<
    { readonly key: string; readonly message: string } | undefined
  >(undefined)

  const cartQuery = useQuery({
    queryKey: ["storefront", "cart", "detail"],
    queryFn: async () => expectData(await api.GET("/storefront/cart"))
  })

  const addressesQuery = useQuery({
    queryKey: ["storefront", "addresses"],
    queryFn: async () => expectData(await api.GET("/storefront/addresses"))
  })

  const cart = cartQuery.data
  const addresses = addressesQuery.data?.addresses ?? []
  const selectedAddress =
    addresses.find((address) => address.id === selectedAddressId) ??
    addresses.find((address) => address.isDefault) ??
    addresses[0]

  useEffect(() => {
    if (cart === undefined) return
    writeCouponSelection(effectiveCouponSelection(cart.groups, selection))
  }, [cart, selection])

  const createAddressMutation = useMutation({
    mutationFn: async (input: AddressFormState) =>
      expectData(
        await api.POST("/storefront/addresses", {
          body: {
            recipientName: input.recipientName.trim(),
            phone: input.phone.trim(),
            province: input.province.trim(),
            city: input.city.trim(),
            district: input.district.trim(),
            detail: input.detail.trim(),
            isDefault: input.isDefault
          }
        })
      ),
    onSuccess: (created) => {
      queryClient.setQueryData<{ addresses: CustomerAddress[] }>(
        ["storefront", "addresses"],
        (previous) => {
          const base = previous?.addresses ?? []
          const adjusted = created.isDefault
            ? base.map((address) =>
                address.isDefault ? { ...address, isDefault: false } : address
              )
            : base
          return { addresses: [...adjusted, created] }
        }
      )
      void queryClient.invalidateQueries({ queryKey: ["storefront", "addresses"] })
      setSelectedAddressId(created.id)
      setAddressDialogOpen(false)
      setAddressForm(EMPTY_ADDRESS_FORM)
      setAddressFormError(undefined)
    }
  })

  const checkoutMutation = useMutation({
    mutationFn: async (input: {
      readonly addressId: string
      readonly coupons: ReadonlyArray<{ readonly tenantId: string; readonly code: string }>
    }) =>
      expectData(
        await api.POST("/storefront/checkout", {
          body: {
            idempotencyKey,
            addressId: input.addressId,
            coupons: input.coupons.map((coupon) => ({ tenantId: coupon.tenantId, code: coupon.code }))
          }
        })
      ),
    onSuccess: (response) => {
      if (cart !== undefined) {
        setShopNames(
          Object.fromEntries(
            cart.groups.map((group) => [group.tenantId, group.shop.displayName] as const)
          )
        )
      }
      setResult(response)
      clearCouponSelection()
      setSelection({})
      setIdempotencyKey(makeIdempotencyKey("checkout"))
      setPayError(undefined)
      void queryClient.invalidateQueries({ queryKey: ["storefront", "cart"] })
      void queryClient.invalidateQueries({ queryKey: ["storefront", "orders"] })
      void queryClient.invalidateQueries({ queryKey: ["storefront", "promos"] })
    }
  })

  const payMutation = useMutation({
    mutationFn: async (input: {
      readonly tenantId: string
      readonly orderId: string
      readonly key: string
    }) =>
      expectData(
        await api.POST("/storefront/orders/{tenantId}/{orderId}/pay", {
          params: { path: { tenantId: input.tenantId, orderId: input.orderId } },
          body: { idempotencyKey: makeIdempotencyKey("pay") }
        })
      )
  })

  const groups = cart?.groups ?? []
  const subtotalCents = groups.reduce((sum, group) => sum + group.subtotalCents, 0)
  const discountCents = groups.reduce((sum, group) => sum + groupDiscountCents(group, selection), 0)
  const payableCents = groups.reduce((sum, group) => sum + groupPayableCents(group, selection), 0)

  const openAddressDialog = () => {
    setAddressForm(EMPTY_ADDRESS_FORM)
    setAddressFormError(undefined)
    createAddressMutation.reset()
    setAddressDialogOpen(true)
  }

  const closeAddressDialog = () => {
    if (createAddressMutation.isPending) return
    setAddressDialogOpen(false)
    setAddressFormError(undefined)
  }

  const updateAddressText = (key: AddressTextField, value: string) => {
    setAddressForm((previous) => ({ ...previous, [key]: value }))
    setAddressFormError(undefined)
    if (createAddressMutation.isError) createAddressMutation.reset()
  }

  const updateAddressDefault = (isDefault: boolean) => {
    setAddressForm((previous) => ({ ...previous, isDefault }))
    setAddressFormError(undefined)
  }

  const submitAddress = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (createAddressMutation.isPending) return
    const missing = firstMissingAddressField(addressForm)
    if (missing !== undefined) {
      setAddressFormError(`请填写${missing}。`)
      return
    }
    setAddressFormError(undefined)
    createAddressMutation.mutate(addressForm)
  }

  const handleSelectCoupon = (group: CartGroup, code: string | undefined) => {
    setSelection((previous) => setGroupCoupon(previous, group.tenantId, code))
  }

  const handleSubmit = () => {
    if (checkoutMutation.isPending || cart === undefined) return
    if (selectedAddress === undefined || cart.groups.length === 0) return
    const coupons = cart.groups.flatMap((group) => {
      const coupon = selectedCouponForGroup(group, selection)
      return coupon === undefined ? [] : [{ tenantId: group.tenantId, code: coupon.code }]
    })
    checkoutMutation.mutate({ addressId: selectedAddress.id, coupons })
  }

  const handlePay = (entry: CheckoutOrder) => {
    if (payMutation.isPending) return
    const key = `${entry.order.tenantId}:${entry.order.id}`
    setPayError(undefined)
    payMutation.mutate(
      { tenantId: entry.order.tenantId, orderId: entry.order.id, key },
      {
        onSuccess: (payment) => {
          void navigate({
            to: "/pay/$tenantId/$orderId/$paymentId",
            params: {
              tenantId: entry.order.tenantId,
              orderId: entry.order.id,
              paymentId: payment.id
            }
          })
        },
        onError: (error) => {
          setPayError({ key, message: messageOfError(error) })
        }
      }
    )
  }

  const addressErrorText =
    addressFormError ??
    (createAddressMutation.isError ? messageOfError(createAddressMutation.error) : undefined)

  return (
    <div data-testid="checkout-page" className="flex flex-col gap-6">
      {result === undefined ? (
        <>
          <PageHeader
            title="确认订单"
            description="确认收货地址与优惠券后提交订单，系统将按店铺拆分为多个订单。"
            actions={
              <Button asChild variant="outline" size="sm">
                <Link to="/cart">
                  <ArrowLeft className="size-3.5" strokeWidth={1.8} />
                  返回购物车
                </Link>
              </Button>
            }
          />

          <PromoBadgeBar checkoutNote />

          {cartQuery.isPending ? (
            <LoadingState label="正在加载结算信息…" />
          ) : cartQuery.isError ? (
            <ErrorState
              message={messageOfError(cartQuery.error)}
              onRetry={() => void cartQuery.refetch()}
            />
          ) : cart === undefined ? (
            <ErrorState message="结算信息异常，请稍后刷新重试。" />
          ) : cart.groups.length === 0 ? (
            <div data-testid="checkout-empty">
              <EmptyState
                title="购物车为空，暂时无法结算"
                description="先去挑选商品加入购物车，再回来提交订单。"
                action={
                  <Button
                    asChild
                    className="bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] text-white shadow-sm hover:opacity-95"
                  >
                    <Link to="/products">去挑选商品</Link>
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
              <div className="flex flex-col gap-5">
                <Card>
                  <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="flex items-center gap-1.5 text-base">
                        <MapPin className="size-4 text-[#0E9F9B]" strokeWidth={1.8} />
                        收货地址
                      </CardTitle>
                      <CardDescription className="mt-1">选择本次订单的配送地址</CardDescription>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button asChild variant="ghost" size="sm">
                        <Link to="/addresses">管理地址</Link>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="checkout-add-address-button"
                        onClick={openAddressDialog}
                      >
                        <Plus className="size-3.5" strokeWidth={1.9} />
                        新增地址
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-2">
                    {addressesQuery.isPending ? (
                      <LoadingState label="正在加载收货地址…" className="py-4" />
                    ) : addressesQuery.isError ? (
                      <ErrorState
                        message={messageOfError(addressesQuery.error)}
                        onRetry={() => void addressesQuery.refetch()}
                      />
                    ) : addresses.length === 0 ? (
                      <div data-testid="checkout-address-empty">
                        <EmptyState
                          title="还没有收货地址"
                          description="点击「新增地址」填写收货信息，保存后即可提交订单。"
                          className="py-7"
                        />
                      </div>
                    ) : (
                      <div
                        role="radiogroup"
                        aria-label="收货地址"
                        className="grid gap-3 sm:grid-cols-2"
                      >
                        {addresses.map((address) => {
                          const active = selectedAddress?.id === address.id
                          return (
                            <button
                              key={address.id}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              data-testid="checkout-address-option"
                              data-address-id={address.id}
                              onClick={() => setSelectedAddressId(address.id)}
                              className={cn(
                                "flex flex-col gap-1.5 rounded-xl border bg-card p-4 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                                active
                                  ? "border-[#3B82F6] bg-[#3B82F6]/5 shadow-sm ring-1 ring-[#3B82F6]/30"
                                  : "border-border hover:border-[#3B82F6]/40 hover:bg-muted/40"
                              )}
                            >
                              <span className="flex items-center justify-between gap-2">
                                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                                  <span className="text-sm font-medium text-foreground">
                                    {address.recipientName}
                                  </span>
                                  <span className="text-xs tabular-nums text-muted-foreground">
                                    {address.phone}
                                  </span>
                                  {address.isDefault ? <Badge variant="default">默认</Badge> : null}
                                </span>
                                <span
                                  className={cn(
                                    "flex size-4 shrink-0 items-center justify-center rounded-full border",
                                    active
                                      ? "border-[#3B82F6] bg-[#3B82F6]"
                                      : "border-input bg-background"
                                  )}
                                >
                                  {active ? (
                                    <Check className="size-3 text-white" strokeWidth={3} />
                                  ) : null}
                                </span>
                              </span>
                              <span className="text-xs leading-relaxed text-muted-foreground">
                                {address.province}
                                {address.city}
                                {address.district}
                                {address.detail}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </CardContent>
                </Card>

                {cart.groups.map((group) => {
                  const applied = selectedCouponForGroup(group, selection)
                  const discount = groupDiscountCents(group, selection)
                  const payable = groupPayableCents(group, selection)
                  return (
                    <Card
                      key={group.tenantId}
                      data-testid="checkout-group"
                      data-tenant-id={group.tenantId}
                      className="overflow-hidden"
                    >
                      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/30 pb-4">
                        <ShopHeader shop={group.shop} compact className="min-w-0" />
                        <Link
                          to="/shops/$slug"
                          params={{ slug: group.shop.slug }}
                          className="text-xs font-medium text-muted-foreground transition-colors hover:text-[#3B82F6]"
                        >
                          进入店铺
                        </Link>
                      </CardHeader>
                      <CardContent className="flex flex-col gap-4 p-5">
                        <ul className="flex flex-col gap-3">
                          {group.items.map((item) => (
                            <li
                              key={item.skuId}
                              className="flex items-start justify-between gap-4 text-sm"
                            >
                              <div className="min-w-0">
                                <p className="text-foreground">
                                  <span className="font-medium">{item.productTitle}</span>
                                  <span className="text-muted-foreground"> × {item.qty}</span>
                                </p>
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                  {item.skuName} · 单价{" "}
                                  <span className="tabular-nums">
                                    {formatCents(item.unitPriceCents)}
                                  </span>
                                </p>
                              </div>
                              <span className="shrink-0 tabular-nums text-foreground">
                                {formatCents(item.lineTotalCents)}
                              </span>
                            </li>
                          ))}
                        </ul>

                        {group.couponsEnabled && group.coupons.length > 0 ? (
                          <CheckoutCouponPicker
                            group={group}
                            selected={applied}
                            disabled={checkoutMutation.isPending}
                            onSelect={(code) => handleSelectCoupon(group, code)}
                          />
                        ) : null}

                        <div className="flex flex-col gap-1.5 border-t border-border pt-3 text-sm">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-muted-foreground">商品小计</span>
                            <span className="tabular-nums text-foreground">
                              {formatCents(group.subtotalCents)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-muted-foreground">
                              优惠金额{applied === undefined ? "" : `（${applied.code}）`}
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
                  <CardHeader className="border-b border-border bg-muted/30 pb-4">
                    <CardTitle className="text-base">结算摘要</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3 pt-4">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">商品金额</span>
                      <span className="tabular-nums text-foreground">
                        {formatCents(subtotalCents)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">优惠金额</span>
                      <span
                        className={cn(
                          "tabular-nums",
                          discountCents > 0 ? "text-rose-600" : "text-muted-foreground"
                        )}
                      >
                        {discountCents > 0 ? `-${formatCents(discountCents)}` : formatCents(0)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-end justify-between gap-3 border-t border-border pt-3">
                      <span className="text-sm font-medium text-foreground">应付总额</span>
                      <Price cents={payableCents} size="lg" />
                    </div>
                    {checkoutMutation.isError ? (
                      <Alert tone="error" data-testid="checkout-error">
                        {messageOfError(checkoutMutation.error)}
                      </Alert>
                    ) : null}
                    <Button
                      type="button"
                      data-testid="checkout-submit-button"
                      disabled={
                        checkoutMutation.isPending ||
                        selectedAddress === undefined ||
                        cart.groups.length === 0
                      }
                      onClick={handleSubmit}
                      className="mt-1 h-10 w-full bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] text-[15px] text-white shadow-sm hover:opacity-95"
                    >
                      {checkoutMutation.isPending ? (
                        <>
                          <Loader2 className="size-4 animate-spin" strokeWidth={1.8} />
                          提交中…
                        </>
                      ) : (
                        "提交订单"
                      )}
                    </Button>
                    {selectedAddress === undefined ? (
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        请先选择或新增收货地址后再提交订单。
                      </p>
                    ) : (
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        提交后将按店铺拆分为 {cart.groups.length} 笔订单，可分别完成支付。
                      </p>
                    )}
                  </CardContent>
                </Card>
              </aside>
            </div>
          )}
        </>
      ) : (
        <>
          <PageHeader
            title="订单提交成功"
            description="请尽快完成支付，商户将在支付成功后为你备货发货。"
          />
          <Alert tone="success" data-testid="checkout-success">
            下单成功，共拆分为 {result.orders.length} 笔订单，请分别完成支付。
          </Alert>
          <div className="flex flex-col gap-4">
            {result.orders.map((entry) => {
              const key = `${entry.order.tenantId}:${entry.order.id}`
              const paying = payMutation.isPending && payMutation.variables?.key === key
              const shopName = shopNames[entry.order.tenantId]
              return (
                <Card
                  key={key}
                  data-testid="checkout-success-order"
                  data-order-id={entry.order.id}
                  className="overflow-hidden"
                >
                  <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 border-b border-border bg-muted/30 pb-4">
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle className="text-base">{shopName ?? "店铺订单"}</CardTitle>
                        <OrderStatusBadge status={entry.order.status} />
                      </div>
                      <CardDescription>订单号 {entry.order.orderNo}</CardDescription>
                    </div>
                    <div className="flex flex-col items-end gap-0.5">
                      <span className="text-xs text-muted-foreground">应付金额</span>
                      <Price
                        cents={entry.order.payableCents}
                        currency={entry.order.currency}
                        size="lg"
                      />
                    </div>
                  </CardHeader>
                  <CardContent className="pt-4">
                    <ul className="flex flex-col gap-2">
                      {entry.items.map((item) => (
                        <li
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-sm"
                        >
                          <span className="min-w-0">
                            <span className="font-medium text-foreground">{item.productTitle}</span>
                            <span className="text-muted-foreground"> × {item.qty}</span>
                            <span className="ml-2 text-xs text-muted-foreground">
                              {item.skuName}
                            </span>
                          </span>
                          <span className="shrink-0 tabular-nums text-foreground/80">
                            {formatCents(item.unitPriceCents * item.qty, entry.order.currency)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-4 flex flex-col gap-1.5 border-t border-border/70 pt-3 text-sm">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-muted-foreground">商品小计</span>
                        <span className="tabular-nums text-foreground">
                          {formatCents(entry.order.subtotalCents, entry.order.currency)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-muted-foreground">
                          优惠金额
                          {entry.order.couponCode === null
                            ? ""
                            : `（优惠券 ${entry.order.couponCode}）`}
                        </span>
                        <span
                          className={cn(
                            "tabular-nums",
                            entry.order.discountCents > 0
                              ? "text-rose-600"
                              : "text-muted-foreground"
                          )}
                        >
                          {entry.order.discountCents > 0
                            ? `-${formatCents(entry.order.discountCents, entry.order.currency)}`
                            : formatCents(0, entry.order.currency)}
                        </span>
                      </div>
                      {entry.order.couponCode === null ? null : (
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-muted-foreground">优惠券</span>
                          <span className="font-medium tracking-wide text-foreground">
                            {entry.order.couponCode}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-2">
                        <span className="font-medium text-foreground">应付金额</span>
                        <Price
                          cents={entry.order.payableCents}
                          currency={entry.order.currency}
                          size="md"
                        />
                      </div>
                    </div>
                  </CardContent>
                  {payError?.key === key ? (
                    <div className="px-5 pb-2">
                      <Alert tone="error" data-testid="checkout-pay-error">
                        {payError.message}
                      </Alert>
                    </div>
                  ) : null}
                  <CardFooter className="flex-wrap justify-end gap-2 bg-muted/20">
                    <Button asChild variant="outline" size="sm">
                      <Link
                        to="/orders/$tenantId/$orderId"
                        params={{ tenantId: entry.order.tenantId, orderId: entry.order.id }}
                      >
                        查看订单
                      </Link>
                    </Button>
                    {canPayOrder(entry.order.status) ? (
                      <Button
                        type="button"
                        size="sm"
                        data-testid="checkout-pay-button"
                        disabled={payMutation.isPending}
                        onClick={() => handlePay(entry)}
                        className="bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] text-white hover:opacity-95"
                      >
                        {paying ? (
                          <Loader2 className="size-3.5 animate-spin" strokeWidth={1.8} />
                        ) : (
                          <CreditCard className="size-3.5" strokeWidth={1.8} />
                        )}
                        去支付
                      </Button>
                    ) : null}
                  </CardFooter>
                </Card>
              )
            })}
          </div>
          <div className="flex justify-center">
            <Button asChild variant="outline">
              <Link to="/products">继续购物</Link>
            </Button>
          </div>
        </>
      )}

      <Dialog
        open={addressDialogOpen}
        onOpenChange={(open) => {
          if (open) {
            openAddressDialog()
          } else {
            closeAddressDialog()
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新增收货地址</DialogTitle>
            <DialogDescription>填写收货信息，保存后将自动选中该地址。</DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={submitAddress}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="收货人" htmlFor="checkout-address-recipient">
                <Input
                  id="checkout-address-recipient"
                  data-testid="address-recipient-input"
                  placeholder="例如：张三"
                  value={addressForm.recipientName}
                  onChange={(event) => updateAddressText("recipientName", event.target.value)}
                />
              </Field>
              <Field label="手机号" htmlFor="checkout-address-phone">
                <Input
                  id="checkout-address-phone"
                  data-testid="address-phone-input"
                  inputMode="tel"
                  placeholder="例如：13800000000"
                  value={addressForm.phone}
                  onChange={(event) => updateAddressText("phone", event.target.value)}
                />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="省份" htmlFor="checkout-address-province">
                <Input
                  id="checkout-address-province"
                  data-testid="address-province-input"
                  placeholder="广东省"
                  value={addressForm.province}
                  onChange={(event) => updateAddressText("province", event.target.value)}
                />
              </Field>
              <Field label="城市" htmlFor="checkout-address-city">
                <Input
                  id="checkout-address-city"
                  data-testid="address-city-input"
                  placeholder="深圳市"
                  value={addressForm.city}
                  onChange={(event) => updateAddressText("city", event.target.value)}
                />
              </Field>
              <Field label="区县" htmlFor="checkout-address-district">
                <Input
                  id="checkout-address-district"
                  data-testid="address-district-input"
                  placeholder="南山区"
                  value={addressForm.district}
                  onChange={(event) => updateAddressText("district", event.target.value)}
                />
              </Field>
            </div>
            <Field label="详细地址" htmlFor="checkout-address-detail">
              <Textarea
                id="checkout-address-detail"
                data-testid="address-detail-input"
                placeholder="街道、门牌号、楼栋与房间号"
                value={addressForm.detail}
                onChange={(event) => updateAddressText("detail", event.target.value)}
              />
            </Field>
            <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                data-testid="address-default-checkbox"
                checked={addressForm.isDefault}
                onChange={(event) => updateAddressDefault(event.target.checked)}
                className="size-4 rounded border-input accent-[#3B82F6]"
              />
              设为默认收货地址
            </label>
            {addressErrorText === undefined ? null : (
              <Alert tone="error" data-testid="address-error">
                {addressErrorText}
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeAddressDialog}
                disabled={createAddressMutation.isPending}
              >
                取消
              </Button>
              <Button
                type="submit"
                data-testid="address-submit-button"
                disabled={createAddressMutation.isPending}
              >
                {createAddressMutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.8} />
                    保存中…
                  </>
                ) : (
                  "保存地址"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
