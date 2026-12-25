import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, Loader2, Printer, Ticket, Trash2, UsersRound, Zap, type LucideIcon } from "lucide-react"
import {
  Alert,
  Badge,
  Button,
  Card,
  CardDescription,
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
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  expectData,
  formatCents,
  useToast,
  type Campaign,
  type CampaignRule,
  type CampaignStatus,
  type CampaignType,
  type CampaignsView
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { exportMerchantCsv } from "@/lib/download"
import { localizeTenantError } from "@/lib/error-text"
import { centsToYuanInput, formatLocalDate, localDateToMs, todayLocalDate, yuanToCents } from "@/lib/merchant-format"

const DAY_MS = 86_400_000

const finiteNumber = (value: number | string | null | undefined): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined

const CAMPAIGN_TYPES: ReadonlyArray<CampaignType> = ["coupon", "seckill", "groupbuy", "fullreduce"]

const CAMPAIGN_TYPE_LABELS: Readonly<Record<CampaignType, string>> = {
  coupon: "优惠券",
  seckill: "限时秒杀",
  groupbuy: "拼团",
  fullreduce: "满减"
}

type CouponMode = "amount" | "percent"

interface TierInput {
  threshold: string
  discount: string
}

interface RuleFieldState {
  couponMode: CouponMode
  threshold: string
  discountAmount: string
  discountPercent: string
  productId: string
  productName: string
  price: string
  limitPerUser: string
  groupSize: string
  tiers: ReadonlyArray<TierInput>
}

interface CampaignFormState extends RuleFieldState {
  readonly mode: "create" | "edit"
  readonly campaignId: string | undefined
  readonly originalRule: CampaignRule
  readonly name: string
  readonly type: CampaignType
  readonly description: string
  readonly startDate: string
  readonly endDate: string
  readonly templateId: string
}

type CampaignFormPatch = Partial<Omit<CampaignFormState, "mode" | "campaignId" | "originalRule" | "type">>

interface CampaignTypeCard {
  readonly key: string
  readonly type: CampaignType
  readonly title: string
  readonly desc: string
  readonly icon: LucideIcon
  readonly tileClass: string
  readonly isActive: (counts: CampaignsView["activeCounts"]) => boolean
}

const CAMPAIGN_TYPE_CARDS: ReadonlyArray<CampaignTypeCard> = [
  {
    key: "coupon",
    type: "coupon",
    title: "优惠券",
    desc: "满减券、折扣券、代金券，可限定类目与有效期",
    icon: Ticket,
    tileClass: "bg-sky-500/12 text-sky-700",
    isActive: (counts) => counts.coupon > 0
  },
  {
    key: "seckill",
    type: "seckill",
    title: "限时秒杀",
    desc: "设置活动时段、限购数量与活动库存",
    icon: Zap,
    tileClass: "bg-amber-500/15 text-amber-700",
    isActive: (counts) => counts.seckill > 0
  },
  {
    key: "groupbuy",
    type: "groupbuy",
    title: "拼团 / 满赠",
    desc: "多人成团或满额赠品，提升客单价",
    icon: UsersRound,
    tileClass: "bg-violet-500/12 text-violet-700",
    isActive: (counts) => counts.groupbuy > 0 || counts.fullreduce > 0
  }
]

const compactYuan = (cents: number): string => {
  const value = cents / 100
  return Number.isInteger(value) ? String(value) : value.toFixed(2)
}

const describeRule = (type: CampaignType, rule: CampaignRule): string => {
  if (type === "coupon") {
    const threshold = rule.thresholdCents ?? 0
    if (rule.discountCents !== undefined && rule.discountCents !== null) {
      return threshold > 0
        ? `满 ¥${compactYuan(threshold)} 减 ¥${compactYuan(rule.discountCents)}`
        : `立减 ¥${compactYuan(rule.discountCents)}`
    }
    if (rule.discountBps !== undefined && rule.discountBps !== null) {
      return `折扣 ${rule.discountBps / 100}%`
    }
    return "优惠券"
  }
  if (type === "seckill") {
    const price = rule.priceCents ?? 0
    return rule.limitPerUser !== undefined && rule.limitPerUser !== null
      ? `秒杀价 ¥${compactYuan(price)} · 限购 ${rule.limitPerUser} 件`
      : `秒杀价 ¥${compactYuan(price)}`
  }
  if (type === "groupbuy") {
    const price = rule.priceCents ?? 0
    return `${rule.groupSize ?? 2} 人团 · ¥${compactYuan(price)}`
  }
  const tiers = rule.tiers ?? []
  const first = tiers[0]
  if (first !== undefined) {
    const base = `满 ¥${compactYuan(first.thresholdCents)} 减 ¥${compactYuan(first.discountCents)}`
    return tiers.length > 1 ? `${base} 等 ${tiers.length} 档` : base
  }
  if (rule.thresholdCents !== undefined && rule.thresholdCents !== null && rule.discountCents !== undefined && rule.discountCents !== null) {
    return `满 ¥${compactYuan(rule.thresholdCents)} 减 ¥${compactYuan(rule.discountCents)}`
  }
  return "满减"
}

const campaignStatusVariant = (status: CampaignStatus): "success" | "warning" | "secondary" => {
  if (status === "active") return "success"
  if (status === "scheduled") return "warning"
  return "secondary"
}

const textFromCents = (cents: number | null | undefined): string =>
  cents === undefined || cents === null ? "" : centsToYuanInput(cents)

const ruleFieldsFrom = (rule: CampaignRule): RuleFieldState => ({
  couponMode:
    rule.discountBps !== undefined &&
    rule.discountBps !== null &&
    (rule.discountCents === undefined || rule.discountCents === null)
      ? "percent"
      : "amount",
  threshold: textFromCents(rule.thresholdCents),
  discountAmount: textFromCents(rule.discountCents),
  discountPercent: rule.discountBps === undefined || rule.discountBps === null ? "" : String(rule.discountBps / 100),
  productId: rule.productId ?? "",
  productName: rule.productName ?? "",
  price: textFromCents(rule.priceCents),
  limitPerUser: rule.limitPerUser === undefined || rule.limitPerUser === null ? "" : String(rule.limitPerUser),
  groupSize: rule.groupSize === undefined || rule.groupSize === null ? "" : String(rule.groupSize),
  tiers:
    rule.tiers !== undefined && rule.tiers !== null && rule.tiers.length > 0
      ? rule.tiers.map((tier) => ({
          threshold: centsToYuanInput(tier.thresholdCents),
          discount: centsToYuanInput(tier.discountCents)
        }))
      : rule.thresholdCents !== undefined &&
          rule.thresholdCents !== null &&
          rule.discountCents !== undefined &&
          rule.discountCents !== null
        ? [{ threshold: centsToYuanInput(rule.thresholdCents), discount: centsToYuanInput(rule.discountCents) }]
        : [{ threshold: "", discount: "" }]
})

const parseYuan = (text: string): number | undefined => {
  const trimmed = text.trim()
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return undefined
  return yuanToCents(trimmed)
}

const parsePositiveInt = (text: string): number | undefined => {
  const trimmed = text.trim()
  if (!/^\d+$/.test(trimmed)) return undefined
  const value = Number(trimmed)
  return Number.isSafeInteger(value) && value > 0 ? value : undefined
}

type BuildResult =
  | {
      readonly ok: true
      readonly name: string
      readonly description: string
      readonly startAtMs: number
      readonly endAtMs: number
      readonly rule: CampaignRule
    }
  | { readonly ok: false; readonly error: string }

const buildCampaignPayload = (form: CampaignFormState): BuildResult => {
  const name = form.name.trim()
  if (name.length === 0) return { ok: false, error: "请填写活动名称。" }

  const startAtMs = localDateToMs(form.startDate)
  if (startAtMs === undefined) return { ok: false, error: "请选择活动开始日期。" }
  const endDayStart = localDateToMs(form.endDate)
  if (endDayStart === undefined) return { ok: false, error: "请选择活动结束日期。" }
  const endDate = new Date(endDayStart)
  endDate.setDate(endDate.getDate() + 1)
  const endAtMs = endDate.getTime() - 1
  if (startAtMs >= endAtMs) return { ok: false, error: "结束日期不能早于开始日期。" }

  const description = form.description.trim()

  if (form.type === "coupon") {
    const thresholdText = form.threshold.trim()
    let thresholdCents = 0
    if (thresholdText.length > 0) {
      const parsed = parseYuan(thresholdText)
      if (parsed === undefined) {
        return { ok: false, error: "请输入有效的使用门槛金额（元），无门槛可留空。" }
      }
      thresholdCents = parsed
    }
    if (form.couponMode === "amount") {
      const discountCents = parseYuan(form.discountAmount)
      if (discountCents === undefined || discountCents <= 0) {
        return { ok: false, error: "请输入大于 0 的减免金额（元）。" }
      }
      return {
        ok: true,
        name,
        description,
        startAtMs,
        endAtMs,
        rule: { thresholdCents, discountCents }
      }
    }
    const percentText = form.discountPercent.trim()
    const percent = Number(percentText)
    if (percentText.length === 0 || !Number.isFinite(percent) || percent <= 0 || percent >= 100) {
      return { ok: false, error: "请输入 0 到 100 之间的折扣力度（%），例如 9 折填 10。" }
    }
    return {
      ok: true,
      name,
      description,
      startAtMs,
      endAtMs,
      rule: { thresholdCents, discountBps: Math.round(percent * 100) }
    }
  }

  if (form.type === "seckill") {
    const productId = form.productId.trim()
    if (productId.length === 0) return { ok: false, error: "请填写参与秒杀的商品 ID。" }
    const priceCents = parseYuan(form.price)
    if (priceCents === undefined || priceCents <= 0) {
      return { ok: false, error: "请输入大于 0 的活动价（元）。" }
    }
    const rule: CampaignRule = { ...form.originalRule, productId, priceCents }
    const productName = form.productName.trim()
    if (productName.length > 0) rule.productName = productName
    else delete rule.productName
    const limitText = form.limitPerUser.trim()
    if (limitText.length > 0) {
      const limitPerUser = parsePositiveInt(limitText)
      if (limitPerUser === undefined) {
        return { ok: false, error: "限购数量需为大于 0 的整数，不限购可留空。" }
      }
      rule.limitPerUser = limitPerUser
    } else {
      delete rule.limitPerUser
    }
    return { ok: true, name, description, startAtMs, endAtMs, rule }
  }

  if (form.type === "groupbuy") {
    const productId = form.productId.trim()
    if (productId.length === 0) return { ok: false, error: "请填写参与拼团的商品 ID。" }
    const priceCents = parseYuan(form.price)
    if (priceCents === undefined || priceCents <= 0) {
      return { ok: false, error: "请输入大于 0 的拼团价（元）。" }
    }
    const groupSize = parsePositiveInt(form.groupSize)
    if (groupSize === undefined || groupSize < 2) {
      return { ok: false, error: "成团人数需为不小于 2 的整数。" }
    }
    const rule: CampaignRule = { productId, priceCents, groupSize }
    const productName = form.productName.trim()
    if (productName.length > 0) rule.productName = productName
    return { ok: true, name, description, startAtMs, endAtMs, rule }
  }

  const tiers: Array<{ thresholdCents: number; discountCents: number }> = []
  for (const tier of form.tiers) {
    const thresholdCents = parseYuan(tier.threshold)
    if (thresholdCents === undefined || thresholdCents <= 0) {
      return { ok: false, error: "请为每个档位填写大于 0 的门槛金额（元）。" }
    }
    const discountCents = parseYuan(tier.discount)
    if (discountCents === undefined || discountCents <= 0) {
      return { ok: false, error: "请为每个档位填写大于 0 的减免金额（元）。" }
    }
    if (discountCents > thresholdCents) {
      return { ok: false, error: "档位减免金额不能大于门槛金额。" }
    }
    tiers.push({ thresholdCents, discountCents })
  }
  if (tiers.length === 0) return { ok: false, error: "请至少添加一个满减档位。" }
  return { ok: true, name, description, startAtMs, endAtMs, rule: { tiers } }
}

interface CreateCampaignVars {
  readonly name: string
  readonly type: CampaignType
  readonly description: string
  readonly startAtMs: number
  readonly endAtMs: number
  readonly rule: CampaignRule
  readonly activate: boolean
}

interface UpdateCampaignVars {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly startAtMs: number
  readonly endAtMs: number
  readonly rule: CampaignRule
}

export const MarketingPage = () => {
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [exporting, setExporting] = useState(false)
  const [historyOnly, setHistoryOnly] = useState(false)
  const [form, setForm] = useState<CampaignFormState | undefined>(undefined)
  const [formError, setFormError] = useState<string | undefined>(undefined)

  const campaignsQuery = useQuery({
    queryKey: ["merchant", "campaigns"],
    queryFn: async () => expectData(await api.GET("/merchant/ops/campaigns"))
  })

  const createMutation = useMutation({
    mutationFn: async (input: CreateCampaignVars) =>
      expectData(
        await api.POST("/merchant/ops/campaigns", {
          body: {
            name: input.name,
            type: input.type,
            description: input.description,
            startAtMs: input.startAtMs,
            endAtMs: input.endAtMs,
            rule: input.rule,
            activate: input.activate
          }
        })
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(["merchant", "campaigns"], data)
      void queryClient.invalidateQueries({ queryKey: ["merchant", "campaigns"] })
    }
  })

  const updateMutation = useMutation({
    mutationFn: async (input: UpdateCampaignVars) =>
      expectData(
        await api.PUT("/merchant/ops/campaigns/{id}", {
          params: { path: { id: input.id } },
          body: {
            name: input.name,
            description: input.description,
            startAtMs: input.startAtMs,
            endAtMs: input.endAtMs,
            rule: input.rule
          }
        })
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(["merchant", "campaigns"], data)
      void queryClient.invalidateQueries({ queryKey: ["merchant", "campaigns"] })
    }
  })

  const statusMutation = useMutation({
    mutationFn: async (input: { readonly id: string; readonly status: CampaignStatus }) =>
      expectData(
        await api.POST("/merchant/ops/campaigns/{id}/status", {
          params: { path: { id: input.id } },
          body: { status: input.status }
        })
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(["merchant", "campaigns"], data)
      void queryClient.invalidateQueries({ queryKey: ["merchant", "campaigns"] })
    }
  })

  const view = campaignsQuery.data
  const campaigns = view?.campaigns ?? []
  const templates = view?.templates ?? []
  const typeTemplates = form === undefined ? [] : templates.filter((template) => template.type === form.type)
  const visibleCampaigns = historyOnly ? campaigns.filter((campaign) => campaign.status === "ended") : campaigns
  const endedCount = campaigns.filter((campaign) => campaign.status === "ended").length
  const submitting = createMutation.isPending || updateMutation.isPending
  const headerDescription =
    view === undefined
      ? "活动类型、活动列表与实时成交数据"
      : `本月活动带动成交额 ${formatCents(view.summaryGmvCents)} · 占比 ${view.summarySharePct}%`

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const data = await exportMerchantCsv("campaigns")
      toast({ title: "已导出活动数据", description: data.filename, tone: "success" })
    } catch (error) {
      toast({ title: "导出失败", description: localizeTenantError(error), tone: "error" })
    } finally {
      setExporting(false)
    }
  }

  const updateForm = (patch: CampaignFormPatch) => {
    setForm((prev) => (prev === undefined ? prev : { ...prev, ...patch }))
    setFormError(undefined)
  }

  const closeForm = () => {
    setForm(undefined)
    setFormError(undefined)
    createMutation.reset()
    updateMutation.reset()
  }

  const openCreate = (presetType: CampaignType) => {
    setForm({
      mode: "create",
      campaignId: undefined,
      originalRule: {},
      name: "",
      type: presetType,
      description: "",
      startDate: todayLocalDate(),
      endDate: formatLocalDate(Date.now() + 7 * DAY_MS),
      templateId: "",
      ...ruleFieldsFrom({})
    })
    setFormError(undefined)
    createMutation.reset()
    updateMutation.reset()
  }

  const openEdit = (campaign: Campaign) => {
    setForm({
      mode: "edit",
      campaignId: campaign.id,
      originalRule: campaign.rule,
      name: campaign.name,
      type: campaign.type,
      description: campaign.description,
      startDate: formatLocalDate(finiteNumber(campaign.startAtMs)),
      endDate: formatLocalDate(finiteNumber(campaign.endAtMs)),
      templateId: "",
      ...ruleFieldsFrom(campaign.rule)
    })
    setFormError(undefined)
    createMutation.reset()
    updateMutation.reset()
  }

  const handleTypeChange = (value: string) => {
    const nextType = CAMPAIGN_TYPES.find((item) => item === value)
    if (nextType === undefined) return
    setForm((prev) =>
      prev === undefined ? prev : { ...prev, type: nextType, templateId: "", ...ruleFieldsFrom({}) }
    )
    setFormError(undefined)
  }

  const applyTemplate = (templateId: string) => {
    setForm((prev) => {
      if (prev === undefined) return prev
      if (templateId === "") return { ...prev, templateId: "" }
      const template = templates.find((item) => item.id === templateId && item.type === prev.type)
      if (template === undefined) return { ...prev, templateId: "" }
      return {
        ...prev,
        templateId,
        name: prev.name.trim() === "" ? template.name : prev.name,
        description: prev.description.trim() === "" ? template.description : prev.description,
        ...ruleFieldsFrom(template.rule)
      }
    })
    setFormError(undefined)
  }

  const updateTier = (index: number, patch: Partial<TierInput>) => {
    setForm((prev) => {
      if (prev === undefined) return prev
      return { ...prev, tiers: prev.tiers.map((tier, i) => (i === index ? { ...tier, ...patch } : tier)) }
    })
    setFormError(undefined)
  }

  const addTier = () => {
    setForm((prev) =>
      prev === undefined ? prev : { ...prev, tiers: [...prev.tiers, { threshold: "", discount: "" }] }
    )
    setFormError(undefined)
  }

  const removeTier = (index: number) => {
    setForm((prev) =>
      prev === undefined ? prev : { ...prev, tiers: prev.tiers.filter((_, i) => i !== index) }
    )
    setFormError(undefined)
  }

  const handleFormSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (form === undefined || submitting) return
    setFormError(undefined)
    const built = buildCampaignPayload(form)
    if (!built.ok) {
      setFormError(built.error)
      return
    }
    try {
      if (form.mode === "edit" && form.campaignId !== undefined) {
        await updateMutation.mutateAsync({
          id: form.campaignId,
          name: built.name,
          description: built.description,
          startAtMs: built.startAtMs,
          endAtMs: built.endAtMs,
          rule: built.rule
        })
        closeForm()
        toast({ title: "活动已更新", description: `「${built.name}」的配置已保存。`, tone: "success" })
        return
      }
      await createMutation.mutateAsync({
        name: built.name,
        type: form.type,
        description: built.description,
        startAtMs: built.startAtMs,
        endAtMs: built.endAtMs,
        rule: built.rule,
        activate: true
      })
      closeForm()
      toast({
        title: "活动已创建",
        description: `「${built.name}」已上线，可在活动列表中查看数据。`,
        tone: "success"
      })
    } catch (error) {
      setFormError(localizeTenantError(error))
    }
  }

  const changeStatus = (campaign: Campaign, status: CampaignStatus) => {
    statusMutation.mutate(
      { id: campaign.id, status },
      {
        onSuccess: () => {
          if (status === "ended") {
            toast({
              title: "已提前结束活动",
              description: `「${campaign.name}」已结束，可在历史活动中查看。`,
              tone: "success"
            })
            return
          }
          toast({
            title: "活动已启动",
            description: `「${campaign.name}」已上线，参与与成交数据将实时累计。`,
            tone: "success"
          })
        },
        onError: (error) => {
          toast({ title: "活动状态更新失败", description: localizeTenantError(error), tone: "error" })
        }
      }
    )
  }

  const handleDataView = (campaign: Campaign) => {
    toast({
      title: "活动数据查看",
      description: `${campaign.typeLabel} · 参与 ${campaign.participants} 人 · 带动成交 ${formatCents(campaign.gmvCents)}`
    })
  }

  const handleReview = (campaign: Campaign) => {
    toast({
      title: "活动复盘查看",
      description: `${campaign.name} · ${campaign.timeLabel} · 参与 ${campaign.participants} 人 · 带动成交 ${formatCents(campaign.gmvCents)}`
    })
  }

  const toggleHistory = () => {
    if (historyOnly) {
      setHistoryOnly(false)
      toast({ title: "全部活动", description: `共 ${campaigns.length} 个活动。` })
      return
    }
    setHistoryOnly(true)
    toast({ title: "历史活动", description: `已筛选 ${endedCount} 个已结束活动。` })
  }

  return (
    <div data-testid="page-marketing" className="flex flex-col gap-5">
      <PageHeader
        title="营销活动"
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
            <Button type="button" data-testid="campaign-create" onClick={() => openCreate("coupon")}>
              ＋ 新建活动
            </Button>
          </>
        }
      />

      {campaignsQuery.isPending ? (
        <LoadingState label="正在加载营销活动…" />
      ) : campaignsQuery.isError ? (
        <ErrorState
          message={localizeTenantError(campaignsQuery.error)}
          onRetry={() => void campaignsQuery.refetch()}
        />
      ) : (
        <>
          <div className="grid gap-3 lg:grid-cols-3">
            {CAMPAIGN_TYPE_CARDS.map((card) => {
              const Icon = card.icon
              const active = view !== undefined && card.isActive(view.activeCounts)
              return (
                <Card key={card.key} data-testid={`campaign-type-${card.key}`} className="flex flex-col gap-3 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${card.tileClass}`}
                      >
                        <Icon className="size-4" strokeWidth={1.7} />
                      </span>
                      <h2 className="text-sm font-semibold text-foreground">{card.title}</h2>
                    </div>
                    <Badge variant={active ? "success" : "secondary"}>{active ? "进行中" : "未开启"}</Badge>
                  </div>
                  <p className="min-h-10 text-xs leading-relaxed text-muted-foreground">{card.desc}</p>
                  <div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid={`campaign-type-create-${card.key}`}
                      onClick={() => openCreate(card.type)}
                    >
                      创建活动
                    </Button>
                  </div>
                </Card>
              )
            })}
          </div>

          <Card className="overflow-hidden">
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="min-w-0">
                <CardTitle>活动列表</CardTitle>
                <CardDescription className="mt-1">参与人数与带动成交实时累计，可按状态结束或重新启动活动</CardDescription>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground tabular-nums">
                  共 {visibleCampaigns.length} 个活动
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="px-2 text-primary hover:text-primary"
                  data-testid="campaign-history-toggle"
                  onClick={toggleHistory}
                >
                  {historyOnly ? "全部活动 ›" : "历史活动 ›"}
                </Button>
              </div>
            </CardHeader>
            {campaigns.length === 0 ? (
              <EmptyState
                title="暂无活动"
                description="点击上方类型卡的「创建活动」，或使用「＋ 新建活动」创建第一个营销活动。"
                className="m-4"
                action={
                  <Button type="button" size="sm" onClick={() => openCreate("coupon")}>
                    创建活动
                  </Button>
                }
              />
            ) : visibleCampaigns.length === 0 ? (
              <EmptyState
                title="暂无历史活动"
                description="活动结束或提前结束后会在这里展示，可查看复盘数据。"
                className="m-4"
                action={
                  <Button type="button" variant="outline" size="sm" onClick={() => setHistoryOnly(false)}>
                    查看全部活动
                  </Button>
                }
              />
            ) : (
              <Table className="min-w-[900px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>活动名称</TableHead>
                    <TableHead>类型</TableHead>
                    <TableHead>时间</TableHead>
                    <TableHead className="text-right">参与人数</TableHead>
                    <TableHead className="text-right">带动成交</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead>操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleCampaigns.map((campaign) => {
                    const rowPending = statusMutation.isPending && statusMutation.variables?.id === campaign.id
                    const endPending = rowPending && statusMutation.variables?.status === "ended"
                    const startPending = rowPending && statusMutation.variables?.status === "active"
                    return (
                      <TableRow
                        key={campaign.id}
                        data-testid="campaign-row"
                        data-campaign-id={campaign.id}
                        data-campaign-status={campaign.status}
                      >
                        <TableCell>
                          <p className="font-medium whitespace-nowrap text-foreground">{campaign.name}</p>
                          {campaign.description === "" ? null : (
                            <p className="mt-0.5 line-clamp-1 max-w-[280px] text-xs text-muted-foreground">
                              {campaign.description}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm text-foreground">
                          {campaign.typeLabel}
                        </TableCell>
                        <TableCell className="text-sm whitespace-nowrap text-muted-foreground tabular-nums">
                          {campaign.timeLabel}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {campaign.participants > 0 ? (
                            campaign.participants.toLocaleString("en-US")
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right font-medium tabular-nums">
                          {campaign.gmvCents > 0 ? (
                            formatCents(campaign.gmvCents)
                          ) : (
                            <span className="font-normal text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={campaignStatusVariant(campaign.status)}>{campaign.statusLabel}</Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-0.5 whitespace-nowrap">
                            {campaign.status === "active" ? (
                              <>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  className="px-1.5 text-primary hover:text-primary"
                                  data-testid="campaign-data"
                                  onClick={() => handleDataView(campaign)}
                                >
                                  数据
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  className="px-1.5 text-muted-foreground hover:text-foreground"
                                  data-testid="campaign-end"
                                  disabled={statusMutation.isPending}
                                  onClick={() => changeStatus(campaign, "ended")}
                                >
                                  {endPending ? (
                                    <Loader2 className="size-3.5 animate-spin" strokeWidth={1.7} />
                                  ) : (
                                    "结束"
                                  )}
                                </Button>
                              </>
                            ) : null}
                            {campaign.status === "draft" || campaign.status === "scheduled" ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className="px-1.5 text-primary hover:text-primary"
                                data-testid="campaign-start"
                                disabled={statusMutation.isPending}
                                onClick={() => changeStatus(campaign, "active")}
                              >
                                {startPending ? (
                                  <Loader2 className="size-3.5 animate-spin" strokeWidth={1.7} />
                                ) : (
                                  "启动"
                                )}
                              </Button>
                            ) : null}
                            {campaign.status === "ended" ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className="px-1.5 text-primary hover:text-primary"
                                data-testid="campaign-review"
                                onClick={() => handleReview(campaign)}
                              >
                                复盘
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="px-1.5 text-muted-foreground hover:text-foreground"
                              data-testid="campaign-edit"
                              onClick={() => openEdit(campaign)}
                            >
                              编辑
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}
          </Card>
        </>
      )}

      <Dialog
        open={form !== undefined}
        onOpenChange={(open) => {
          if (!open && !submitting) closeForm()
        }}
      >
        <DialogContent
          data-testid="campaign-dialog"
          className="max-h-[88vh] w-[calc(100vw-2rem)] max-w-2xl overflow-y-auto"
        >
          {form === undefined ? null : (
            <form className="flex flex-col gap-4" onSubmit={(event) => void handleFormSubmit(event)}>
              <DialogHeader>
                <DialogTitle>{form.mode === "edit" ? "编辑活动" : "新建活动"}</DialogTitle>
                <DialogDescription>
                  {form.mode === "edit"
                    ? "修改活动名称、描述、时间与规则；活动类型创建后不可更改。"
                    : "设置活动类型、时间与规则，创建后立即上线并开始累计参与与成交数据。"}
                </DialogDescription>
              </DialogHeader>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="活动名称" htmlFor="campaign-name" className="sm:col-span-2">
                  <Input
                    id="campaign-name"
                    data-testid="campaign-name-input"
                    value={form.name}
                    maxLength={40}
                    placeholder="例如：满 99 减 10"
                    onChange={(event) => updateForm({ name: event.target.value })}
                  />
                </Field>
                {form.mode === "create" && typeTemplates.length > 0 ? (
                  <>
                    <Field label="活动类型" htmlFor="campaign-type" hint="切换类型后，下方规则字段会随之变化">
                      <Select
                        id="campaign-type"
                        data-testid="campaign-type-select"
                        value={form.type}
                        onChange={(event) => handleTypeChange(event.target.value)}
                      >
                        {CAMPAIGN_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {CAMPAIGN_TYPE_LABELS[type]}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="活动模板" htmlFor="campaign-template" hint="选择模板可预填名称、描述与规则，仍可继续修改">
                      <Select
                        id="campaign-template"
                        data-testid="campaign-template-select"
                        value={form.templateId}
                        onChange={(event) => applyTemplate(event.target.value)}
                      >
                        <option value="">不使用模板</option>
                        {typeTemplates.map((template) => (
                          <option key={template.id} value={template.id}>
                            {template.name} · {describeRule(template.type, template.rule)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </>
                ) : (
                  <Field
                    label="活动类型"
                    htmlFor="campaign-type"
                    className="sm:col-span-2"
                    hint={form.mode === "edit" ? "活动类型创建后不可修改" : undefined}
                  >
                    <Select
                      id="campaign-type"
                      data-testid="campaign-type-select"
                      value={form.type}
                      disabled={form.mode === "edit"}
                      onChange={(event) => handleTypeChange(event.target.value)}
                    >
                      {CAMPAIGN_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {CAMPAIGN_TYPE_LABELS[type]}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                <Field label="开始日期" htmlFor="campaign-start-date" hint="按本地日期计算，开始日 00:00 生效">
                  <Input
                    id="campaign-start-date"
                    data-testid="campaign-start-input"
                    type="date"
                    value={form.startDate}
                    onChange={(event) => updateForm({ startDate: event.target.value })}
                  />
                </Field>
                <Field label="结束日期" htmlFor="campaign-end-date" hint="结束日 23:59 失效">
                  <Input
                    id="campaign-end-date"
                    data-testid="campaign-end-input"
                    type="date"
                    value={form.endDate}
                    onChange={(event) => updateForm({ endDate: event.target.value })}
                  />
                </Field>
                <Field label="活动描述" htmlFor="campaign-description" className="sm:col-span-2">
                  <Input
                    id="campaign-description"
                    data-testid="campaign-description-input"
                    value={form.description}
                    placeholder="例如：满 99 元可用，立减 10 元"
                    onChange={(event) => updateForm({ description: event.target.value })}
                  />
                </Field>
              </div>

              <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-foreground">活动规则</p>
                  <Badge variant="outline">{CAMPAIGN_TYPE_LABELS[form.type]}</Badge>
                </div>

                {form.type === "coupon" ? (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="优惠方式" htmlFor="campaign-coupon-mode">
                      <Select
                        id="campaign-coupon-mode"
                        data-testid="campaign-coupon-mode-select"
                        value={form.couponMode}
                        onChange={(event) =>
                          updateForm({ couponMode: event.target.value === "percent" ? "percent" : "amount" })
                        }
                      >
                        <option value="amount">满减 / 代金券</option>
                        <option value="percent">折扣券</option>
                      </Select>
                    </Field>
                    <Field label="使用门槛（元）" htmlFor="campaign-threshold" hint="留空或 0 表示无门槛">
                      <Input
                        id="campaign-threshold"
                        data-testid="campaign-threshold-input"
                        inputMode="decimal"
                        value={form.threshold}
                        placeholder="0"
                        onChange={(event) => updateForm({ threshold: event.target.value })}
                      />
                    </Field>
                    {form.couponMode === "amount" ? (
                      <Field label="减免金额（元）" htmlFor="campaign-discount">
                        <Input
                          id="campaign-discount"
                          data-testid="campaign-discount-input"
                          inputMode="decimal"
                          value={form.discountAmount}
                          placeholder="例如：10"
                          onChange={(event) => updateForm({ discountAmount: event.target.value })}
                        />
                      </Field>
                    ) : (
                      <Field
                        label="折扣力度（%）"
                        htmlFor="campaign-discount-percent"
                        hint="例如 9 折填 10（即减 10%）"
                      >
                        <Input
                          id="campaign-discount-percent"
                          data-testid="campaign-discount-percent-input"
                          inputMode="decimal"
                          value={form.discountPercent}
                          placeholder="例如：10"
                          onChange={(event) => updateForm({ discountPercent: event.target.value })}
                        />
                      </Field>
                    )}
                  </div>
                ) : null}

                {form.type === "seckill" ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      label="商品 ID"
                      htmlFor="campaign-product-id"
                      hint="与商品档案中的商品 ID 对应，用于 C 端活动价匹配"
                    >
                      <Input
                        id="campaign-product-id"
                        data-testid="campaign-product-id-input"
                        value={form.productId}
                        placeholder="例如：demo-prod-001"
                        onChange={(event) => updateForm({ productId: event.target.value })}
                      />
                    </Field>
                    <Field label="商品名称" htmlFor="campaign-product-name" hint="选填，用于活动说明展示">
                      <Input
                        id="campaign-product-name"
                        data-testid="campaign-product-name-input"
                        value={form.productName}
                        placeholder="例如：月子餐 · 三餐三点"
                        onChange={(event) => updateForm({ productName: event.target.value })}
                      />
                    </Field>
                    <Field label="活动价（元）" htmlFor="campaign-price">
                      <Input
                        id="campaign-price"
                        data-testid="campaign-price-input"
                        inputMode="decimal"
                        value={form.price}
                        placeholder="例如：199"
                        onChange={(event) => updateForm({ price: event.target.value })}
                      />
                    </Field>
                    <Field label="限购数量" htmlFor="campaign-limit" hint="每位用户限购件数，留空表示不限购">
                      <Input
                        id="campaign-limit"
                        data-testid="campaign-limit-input"
                        inputMode="numeric"
                        value={form.limitPerUser}
                        placeholder="例如：1"
                        onChange={(event) => updateForm({ limitPerUser: event.target.value })}
                      />
                    </Field>
                  </div>
                ) : null}

                {form.type === "groupbuy" ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      label="商品 ID"
                      htmlFor="campaign-product-id"
                      hint="与商品档案中的商品 ID 对应，用于 C 端拼团入口"
                    >
                      <Input
                        id="campaign-product-id"
                        data-testid="campaign-product-id-input"
                        value={form.productId}
                        placeholder="例如：demo-prod-003"
                        onChange={(event) => updateForm({ productId: event.target.value })}
                      />
                    </Field>
                    <Field label="商品名称" htmlFor="campaign-product-name" hint="选填，用于活动说明展示">
                      <Input
                        id="campaign-product-name"
                        data-testid="campaign-product-name-input"
                        value={form.productName}
                        placeholder="例如：产褥垫 10 片装"
                        onChange={(event) => updateForm({ productName: event.target.value })}
                      />
                    </Field>
                    <Field label="成团人数" htmlFor="campaign-group-size" hint="不少于 2 人，人数达标即成团">
                      <Input
                        id="campaign-group-size"
                        data-testid="campaign-group-size-input"
                        inputMode="numeric"
                        value={form.groupSize}
                        placeholder="例如：2"
                        onChange={(event) => updateForm({ groupSize: event.target.value })}
                      />
                    </Field>
                    <Field label="拼团价（元）" htmlFor="campaign-price">
                      <Input
                        id="campaign-price"
                        data-testid="campaign-price-input"
                        inputMode="decimal"
                        value={form.price}
                        placeholder="例如：49"
                        onChange={(event) => updateForm({ price: event.target.value })}
                      />
                    </Field>
                  </div>
                ) : null}

                {form.type === "fullreduce" ? (
                  <div className="flex flex-col gap-2.5">
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      设置满额立减档位，至少保留 1 档；门槛与减免均按元填写，减免不能大于门槛。
                    </p>
                    {form.tiers.map((tier, index) => (
                      <div key={index} className="flex items-end gap-2">
                        <Field
                          label={`档位 ${index + 1} 门槛（元）`}
                          htmlFor={`campaign-tier-threshold-${index}`}
                          className="flex-1"
                        >
                          <Input
                            id={`campaign-tier-threshold-${index}`}
                            data-testid={`campaign-tier-threshold-${index}`}
                            inputMode="decimal"
                            value={tier.threshold}
                            placeholder="例如：200"
                            onChange={(event) => updateTier(index, { threshold: event.target.value })}
                          />
                        </Field>
                        <Field label="减免（元）" htmlFor={`campaign-tier-discount-${index}`} className="flex-1">
                          <Input
                            id={`campaign-tier-discount-${index}`}
                            data-testid={`campaign-tier-discount-${index}`}
                            inputMode="decimal"
                            value={tier.discount}
                            placeholder="例如：30"
                            onChange={(event) => updateTier(index, { discount: event.target.value })}
                          />
                        </Field>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="mb-0.5 text-muted-foreground hover:text-destructive"
                          aria-label={`删除档位 ${index + 1}`}
                          title="删除档位"
                          data-testid={`campaign-tier-remove-${index}`}
                          disabled={form.tiers.length <= 1}
                          onClick={() => removeTier(index)}
                        >
                          <Trash2 className="size-4" strokeWidth={1.7} />
                        </Button>
                      </div>
                    ))}
                    <div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="campaign-tier-add"
                        onClick={addTier}
                      >
                        ＋ 添加档位
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>

              {formError === undefined ? null : (
                <Alert tone="error" data-testid="campaign-form-error">
                  {formError}
                </Alert>
              )}

              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeForm} disabled={submitting}>
                  取消
                </Button>
                <Button type="submit" data-testid="campaign-submit" disabled={submitting}>
                  {submitting ? <Loader2 className="size-4 animate-spin" strokeWidth={1.7} /> : null}
                  {submitting ? "提交中…" : form.mode === "edit" ? "保存修改" : "创建活动"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
