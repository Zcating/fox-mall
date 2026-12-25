import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import { ArrowRight, Check, Flame, Loader2, Sparkles, Ticket, Users } from "lucide-react"
import {
  Alert,
  Badge,
  Button,
  cn,
  expectData,
  formatCents,
  useSession,
  type StorefrontActivityBadge,
  type StorefrontCouponOffer,
  type StorefrontGroupBuyOffer
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import {
  couponEndLabel,
  couponRuleLabel,
  groupBuyStatusLabel,
  hasPromoContent,
  promoErrorMessage
} from "@/lib/promo"

interface PromoFeedback {
  readonly tone: "success" | "error"
  readonly message: string
}

const BADGE_TONE: Readonly<Record<StorefrontActivityBadge["campaignType"], string>> = {
  seckill: "border-rose-200 bg-rose-50 text-rose-700",
  fullreduce: "border-emerald-200 bg-emerald-50 text-emerald-700",
  groupbuy: "border-sky-200 bg-sky-50 text-sky-700",
  coupon: "border-amber-200 bg-amber-50 text-amber-700"
}

const refreshPromoQueries = (queryClient: ReturnType<typeof useQueryClient>): void => {
  void queryClient.invalidateQueries({ queryKey: ["storefront", "promos"] })
}

export const useStorefrontPromos = () => {
  const { session } = useSession()
  const signedIn = session !== undefined
  const publicQuery = useQuery({
    queryKey: ["storefront", "promos"],
    queryFn: async () => expectData(await api.GET("/storefront/promos")),
    retry: false
  })
  const mineQuery = useQuery({
    queryKey: ["storefront", "promos", "mine"],
    queryFn: async () => expectData(await api.GET("/storefront/promos/mine")),
    enabled: signedIn,
    retry: false
  })
  const promos = signedIn ? (mineQuery.data ?? publicQuery.data) : publicQuery.data
  return { promos, signedIn }
}

const BadgeIcon = ({
  type
}: {
  readonly type: StorefrontActivityBadge["campaignType"]
}) => {
  if (type === "seckill") return <Flame className="size-3.5" strokeWidth={1.9} />
  if (type === "groupbuy") return <Users className="size-3.5" strokeWidth={1.9} />
  if (type === "fullreduce") return <Sparkles className="size-3.5" strokeWidth={1.9} />
  return <Ticket className="size-3.5" strokeWidth={1.9} />
}

const PromoBadgePill = ({ badge }: { readonly badge: StorefrontActivityBadge }) => {
  const price = badge.priceCents === null ? undefined : formatCents(badge.priceCents)
  return (
    <span
      data-testid={`promo-badge-${badge.campaignId}`}
      data-campaign-type={badge.campaignType}
      title={badge.label}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium leading-none",
        BADGE_TONE[badge.campaignType]
      )}
    >
      <BadgeIcon type={badge.campaignType} />
      {badge.campaignType === "seckill" ? (
        <>
          <span className="font-semibold">限时秒杀</span>
          {price === undefined ? null : (
            <span className="text-[11px] font-semibold tabular-nums">活动价 {price}</span>
          )}
        </>
      ) : badge.campaignType === "groupbuy" ? (
        <>
          <span className="font-semibold">拼团</span>
          {price === undefined ? null : (
            <span className="text-[11px] font-semibold tabular-nums">拼团价 {price}</span>
          )}
        </>
      ) : badge.campaignType === "fullreduce" ? (
        <>
          <span className="font-semibold">满减</span>
          <span className="text-[11px] font-medium">{badge.label}</span>
        </>
      ) : (
        <span className="font-semibold">{badge.label}</span>
      )}
    </span>
  )
}

export const PromoBadgeStrip = ({
  badges,
  className
}: {
  readonly badges: ReadonlyArray<StorefrontActivityBadge>
  readonly className?: string | undefined
}) =>
  badges.length === 0 ? null : (
    <div data-testid="promo-badges" className={cn("flex flex-wrap items-center gap-2", className)}>
      {badges.map((badge) => (
        <PromoBadgePill key={badge.campaignId} badge={badge} />
      ))}
    </div>
  )

export const PromoBadgeBar = ({
  checkoutNote = false,
  className
}: {
  readonly checkoutNote?: boolean | undefined
  readonly className?: string | undefined
}) => {
  const { promos } = useStorefrontPromos()
  if (promos === undefined) return null
  const badges = promos.badges
  const hasCheckoutDiscounts =
    promos.coupons.some((coupon) => coupon.claimed) ||
    badges.some((badge) => badge.campaignType === "fullreduce")
  const note =
    checkoutNote && hasCheckoutDiscounts
      ? "满减与已领优惠券将在提交订单时自动抵扣：未选择店铺优惠券时，会自动使用已领优惠券中抵扣金额最高的一张；本页金额为预估，最终以订单金额为准。"
      : undefined
  if (badges.length === 0 && note === undefined) return null
  return (
    <div
      data-testid="promo-badge-bar"
      className={cn(
        "flex flex-col gap-2.5 rounded-2xl border border-border/70 bg-card/80 px-4 py-3 shadow-xs",
        className
      )}
    >
      {badges.length === 0 ? null : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[#0B5E7A]">
            <Sparkles className="size-3.5" strokeWidth={1.9} />
            商城活动
          </span>
          <PromoBadgeStrip badges={badges} />
        </div>
      )}
      {note === undefined ? null : (
        <p data-testid="promo-checkout-note" className="text-xs leading-relaxed text-muted-foreground">
          {note}
        </p>
      )}
    </div>
  )
}

interface GroupBuyCardProps {
  readonly offer: StorefrontGroupBuyOffer
  readonly pending: boolean
  readonly disabled?: boolean | undefined
  readonly onJoin: () => void
  readonly showProductLink?: boolean | undefined
}

const GroupBuyCard = ({
  offer,
  pending,
  disabled = false,
  onJoin,
  showProductLink = false
}: GroupBuyCardProps) => {
  const remaining = Math.max(offer.groupSize - offer.memberCount, 0)
  const closed = offer.status !== "open"
  const ratio = Math.min(100, Math.round((offer.memberCount / Math.max(offer.groupSize, 1)) * 100))
  return (
    <div
      data-testid={`promo-group-buy-${offer.groupBuyId}`}
      data-group-buy-id={offer.groupBuyId}
      className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-xs transition-colors duration-200 hover:border-[#3B82F6]/35"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{offer.name}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span className="font-semibold tabular-nums text-rose-600">
              拼团价 {formatCents(offer.priceCents)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{`${offer.memberCount}/${offer.groupSize} 人`}</span>
            <span aria-hidden="true">·</span>
            <span>{groupBuyStatusLabel(offer.status)}</span>
          </p>
        </div>
        <Badge variant={closed ? "secondary" : remaining === 0 ? "success" : "info"}>
          {groupBuyStatusLabel(offer.status)}
        </Badge>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-linear-to-r from-[#3B82F6] to-[#0E9F9B]"
          style={{ width: `${ratio}%` }}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {showProductLink ? (
          <Link
            to="/products/$productId"
            params={{ productId: offer.productId }}
            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-[#1D4ED8]"
          >
            查看拼团商品
            <ArrowRight className="size-3.5" strokeWidth={1.8} />
          </Link>
        ) : (
          <span className="text-xs text-muted-foreground">
            {remaining === 0 ? "人数已满" : `还差 ${remaining} 人成团`}
          </span>
        )}
        <Button
          type="button"
          size="sm"
          data-testid={`join-group-buy-${offer.groupBuyId}`}
          disabled={pending || disabled || closed || remaining === 0}
          onClick={onJoin}
          className="rounded-full bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] px-4 text-white shadow-sm hover:opacity-90"
        >
          {pending ? (
            <Loader2 className="size-3.5 animate-spin" strokeWidth={1.8} />
          ) : (
            <Users className="size-3.5" strokeWidth={1.9} />
          )}
          {pending ? "参团中…" : closed ? "已结束" : remaining === 0 ? "已满员" : "参团"}
        </Button>
      </div>
    </div>
  )
}

interface CouponCardProps {
  readonly coupon: StorefrontCouponOffer
  readonly claimed: boolean
  readonly claimCode?: string | undefined
  readonly pending: boolean
  readonly disabled?: boolean | undefined
  readonly onClaim: () => void
}

const CouponCard = ({
  coupon,
  claimed,
  claimCode,
  pending,
  disabled = false,
  onClaim
}: CouponCardProps) => (
  <div
    data-testid={`promo-coupon-${coupon.campaignId}`}
    data-campaign-id={coupon.campaignId}
    data-claimed={claimed ? "true" : "false"}
    className="relative flex flex-col gap-3 overflow-hidden rounded-2xl border border-border/70 bg-card p-4 shadow-xs transition-colors duration-200 hover:border-[#3B82F6]/35"
  >
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-foreground">{coupon.name}</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{coupon.description}</p>
      </div>
      <span
        aria-hidden="true"
        className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-[#3B82F6]/12 to-[#0E9F9B]/16 text-[#1D4ED8]"
      >
        <Ticket className="size-4" strokeWidth={1.8} />
      </span>
    </div>
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="rounded-full bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-600">
        {couponRuleLabel(coupon.rule)}
      </span>
      <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] text-muted-foreground">
        {couponEndLabel(coupon.endAtMs)}
      </span>
    </div>
    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
      {claimed ? (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
          <Check className="size-3.5" strokeWidth={2.2} />
          {claimCode === undefined ? "已领取，结算时自动匹配" : `已领取 · 券码 ${claimCode}`}
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">领取后结算满足条件自动抵扣</span>
      )}
      <Button
        type="button"
        size="sm"
        variant={claimed ? "outline" : "default"}
        data-testid={`claim-coupon-${coupon.campaignId}`}
        disabled={claimed || disabled || pending}
        onClick={onClaim}
        className={cn(
          "rounded-full px-4",
          claimed
            ? "border-emerald-200 text-emerald-700"
            : "bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] text-white shadow-sm hover:opacity-90"
        )}
      >
        {claimed ? (
          "已领取"
        ) : pending ? (
          <>
            <Loader2 className="size-3.5 animate-spin" strokeWidth={1.8} />
            领取中…
          </>
        ) : (
          "立即领取"
        )}
      </Button>
    </div>
  </div>
)

export const PromoHubSection = () => {
  const { promos, signedIn } = useStorefrontPromos()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [feedback, setFeedback] = useState<PromoFeedback | undefined>(undefined)
  const [claimCodes, setClaimCodes] = useState<Readonly<Record<string, string>>>({})

  const claimMutation = useMutation({
    mutationFn: async (campaignId: string) =>
      expectData(await api.POST("/storefront/promos/coupons/claim", { body: { campaignId } }))
  })
  const joinMutation = useMutation({
    mutationFn: async (groupBuyId: string) =>
      expectData(
        await api.POST("/storefront/promos/group-buys/join", { body: { groupBuyId } })
      )
  })

  if (!hasPromoContent(promos)) return null

  const actionPending = claimMutation.isPending || joinMutation.isPending
  const coupons = promos.coupons
  const groupBuys = promos.groupBuys
  const claimedCount = coupons.filter(
    (coupon) => coupon.claimed || claimCodes[coupon.campaignId] !== undefined
  ).length
  const myCoupons = coupons.filter(
    (coupon) => coupon.claimed || claimCodes[coupon.campaignId] !== undefined
  )

  const handleClaim = (coupon: StorefrontCouponOffer): void => {
    if (!signedIn) {
      void navigate({ to: "/login" })
      return
    }
    if (actionPending) return
    setFeedback(undefined)
    claimMutation.mutate(coupon.campaignId, {
      onSuccess: (grant) => {
        setClaimCodes((previous) => ({ ...previous, [coupon.campaignId]: grant.code }))
        refreshPromoQueries(queryClient)
        setFeedback({
          tone: "success",
          message: `领取成功：${grant.campaignName}，券码 ${grant.code}，结算满足条件时将自动抵扣。`
        })
      },
      onError: (error) => {
        refreshPromoQueries(queryClient)
        setFeedback({ tone: "error", message: promoErrorMessage(error) })
      }
    })
  }

  const handleJoin = (offer: StorefrontGroupBuyOffer): void => {
    if (!signedIn) {
      void navigate({ to: "/login" })
      return
    }
    if (actionPending) return
    setFeedback(undefined)
    joinMutation.mutate(offer.groupBuyId, {
      onSuccess: (result) => {
        refreshPromoQueries(queryClient)
        const formed = result.status === "formed" || result.memberCount >= result.requiredCount
        setFeedback({
          tone: "success",
          message: formed
            ? `参团成功，已成团（${result.memberCount}/${result.requiredCount} 人）。结算仍按商品当前售价与已生效优惠计算。`
            : `参团成功，当前 ${result.memberCount}/${result.requiredCount} 人，还差 ${Math.max(result.requiredCount - result.memberCount, 0)} 人成团。拼团不改变结算价格。`
        })
      },
      onError: (error) => {
        refreshPromoQueries(queryClient)
        setFeedback({ tone: "error", message: promoErrorMessage(error) })
      }
    })
  }

  return (
    <section
      data-testid="storefront-promos"
      className="flex flex-col gap-5 rounded-3xl border border-border/70 bg-card/60 p-5 shadow-xs motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-500 motion-safe:fill-mode-both sm:p-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-start gap-3">
          <span
            aria-hidden="true"
            className="mt-[5px] h-[18px] w-1 shrink-0 rounded-full bg-linear-to-b from-[#3B82F6] to-[#0E9F9B]"
          />
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-[-0.01em] text-foreground sm:text-xl">
              商城优惠活动
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              限时秒杀、满减、领券与拼团，把优惠一次领齐。
            </p>
          </div>
        </div>
        {promos.badges.length === 0 ? null : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3B82F6]/25 bg-[#3B82F6]/8 px-3 py-1 text-xs font-medium text-[#1D4ED8]">
            <Sparkles className="size-3.5" strokeWidth={1.9} />
            {`${promos.badges.length} 个活动进行中`}
          </span>
        )}
      </div>

      {promos.badges.length === 0 ? null : <PromoBadgeStrip badges={promos.badges} />}

      {feedback === undefined ? null : (
        <Alert tone={feedback.tone} data-testid="promo-feedback">
          {feedback.message}
        </Alert>
      )}

      {coupons.length > 0 || groupBuys.length > 0 ? (
        <div className="grid gap-5 lg:grid-cols-2">
          {coupons.length > 0 ? (
            <div data-testid="promo-coupons" className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Ticket className="size-4 text-[#0E9F9B]" strokeWidth={1.8} />
                <h3 className="text-sm font-semibold text-foreground">领券中心</h3>
                <span className="text-xs text-muted-foreground">
                  {`已领取 ${claimedCount}/${coupons.length}`}
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                {coupons.map((coupon) => {
                  const claimCode = claimCodes[coupon.campaignId]
                  const claimed = coupon.claimed || claimCode !== undefined
                  const pending =
                    claimMutation.isPending && claimMutation.variables === coupon.campaignId
                  return (
                    <CouponCard
                      key={coupon.campaignId}
                      coupon={coupon}
                      claimed={claimed}
                      claimCode={claimCode}
                      pending={pending}
                      disabled={actionPending}
                      onClaim={() => handleClaim(coupon)}
                    />
                  )
                })}
              </div>
            </div>
          ) : null}

          {groupBuys.length > 0 ? (
            <div data-testid="promo-group-buys" className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Users className="size-4 text-[#0E9F9B]" strokeWidth={1.8} />
                <h3 className="text-sm font-semibold text-foreground">拼团专区</h3>
                <span className="text-xs text-muted-foreground">拼团仅记录参团人数，不改变结算价格</span>
              </div>
              <div className="grid gap-3">
                {groupBuys.map((offer) => (
                  <GroupBuyCard
                    key={offer.groupBuyId}
                    offer={offer}
                    pending={joinMutation.isPending && joinMutation.variables === offer.groupBuyId}
                    disabled={actionPending}
                    onJoin={() => handleJoin(offer)}
                    showProductLink
                  />
                ))}
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                拼团成功后请按商品当前售价与已生效优惠结算，拼团价仅作参团展示，不会修改购物车或订单金额。
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      {signedIn && myCoupons.length > 0 ? (
        <div
          data-testid="my-coupons"
          className="flex flex-col gap-3 rounded-2xl border border-dashed border-border bg-muted/20 p-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Check className="size-4 text-emerald-600" strokeWidth={2} />
            <h3 className="text-sm font-semibold text-foreground">我的优惠券</h3>
            <span className="text-xs text-muted-foreground">{`已领取 ${myCoupons.length} 张`}</span>
          </div>
          <ul className="flex flex-col gap-2">
            {myCoupons.map((coupon) => {
              const code = claimCodes[coupon.campaignId]
              return (
                <li
                  key={coupon.campaignId}
                  data-testid={`my-coupon-${coupon.campaignId}`}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-border/70 bg-background px-3 py-2.5 text-xs"
                >
                  <span className="min-w-0">
                    <span className="font-medium text-foreground">{coupon.name}</span>
                    <span className="ml-2 text-muted-foreground">{couponRuleLabel(coupon.rule)}</span>
                    {code === undefined ? null : (
                      <span className="ml-2 text-muted-foreground">
                        券码 <span className="font-mono text-foreground/80">{code}</span>
                      </span>
                    )}
                  </span>
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <span>{couponEndLabel(coupon.endAtMs)}</span>
                    <Badge variant="success">已领取</Badge>
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}
    </section>
  )
}

export const ProductGroupBuys = ({ productId }: { readonly productId: string }) => {
  const { promos, signedIn } = useStorefrontPromos()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [feedback, setFeedback] = useState<PromoFeedback | undefined>(undefined)

  const joinMutation = useMutation({
    mutationFn: async (groupBuyId: string) =>
      expectData(
        await api.POST("/storefront/promos/group-buys/join", { body: { groupBuyId } })
      )
  })

  const offers = promos?.groupBuys.filter((offer) => offer.productId === productId) ?? []
  if (offers.length === 0) return null

  const handleJoin = (offer: StorefrontGroupBuyOffer): void => {
    if (!signedIn) {
      void navigate({ to: "/login" })
      return
    }
    if (joinMutation.isPending) return
    setFeedback(undefined)
    joinMutation.mutate(offer.groupBuyId, {
      onSuccess: (result) => {
        refreshPromoQueries(queryClient)
        const formed = result.status === "formed" || result.memberCount >= result.requiredCount
        setFeedback({
          tone: "success",
          message: formed
            ? `参团成功，已成团（${result.memberCount}/${result.requiredCount} 人）。结算仍按商品当前售价与已生效优惠计算。`
            : `参团成功，当前 ${result.memberCount}/${result.requiredCount} 人，还差 ${Math.max(result.requiredCount - result.memberCount, 0)} 人成团。拼团不改变结算价格。`
        })
      },
      onError: (error) => {
        refreshPromoQueries(queryClient)
        setFeedback({ tone: "error", message: promoErrorMessage(error) })
      }
    })
  }

  return (
    <div
      data-testid="product-group-buys"
      className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-xs sm:p-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Users className="size-4 text-[#0E9F9B]" strokeWidth={1.8} />
        <h2 className="text-sm font-semibold text-foreground">本商品拼团</h2>
        <span className="text-xs text-muted-foreground">
          拼团不改变结算价格，下单仍按商品当前售价与已生效优惠计算
        </span>
      </div>
      {feedback === undefined ? null : (
        <Alert tone={feedback.tone} data-testid="promo-feedback">
          {feedback.message}
        </Alert>
      )}
      <div className="grid gap-3">
        {offers.map((offer) => (
          <GroupBuyCard
            key={offer.groupBuyId}
            offer={offer}
            pending={joinMutation.isPending && joinMutation.variables === offer.groupBuyId}
            disabled={joinMutation.isPending}
            onJoin={() => handleJoin(offer)}
          />
        ))}
      </div>
    </div>
  )
}
