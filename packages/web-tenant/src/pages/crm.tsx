import { useState, type FormEvent, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import {
  Award,
  Crown,
  Download,
  Loader2,
  Medal,
  MessageSquarePlus,
  Printer,
  Search,
  Ticket,
  UserRound,
  type LucideIcon
} from "lucide-react"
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
  Textarea,
  expectData,
  formatCents,
  useToast,
  type BadgeProps,
  type Campaign,
  type CrmMember,
  type CrmView
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { exportMerchantCsv } from "@/lib/download"
import { localizeTenantError } from "@/lib/error-text"
import { formatLocalDateTime, initialsOf } from "@/lib/merchant-format"

const finiteNumber = (value: number | string | null | undefined): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined

type KpiItem = CrmView["kpis"][number]
type BadgeTone = NonNullable<BadgeProps["variant"]>

const KPI_ACCENTS = [
  "bg-linear-to-r from-sky-500 to-blue-600",
  "bg-linear-to-r from-emerald-500 to-teal-600",
  "bg-linear-to-r from-amber-500 to-orange-500",
  "bg-linear-to-r from-violet-500 to-purple-600"
]

const formatCount = (value: number): string => value.toLocaleString("en-US")

const compactYuan = (cents: number): string => {
  const value = cents / 100
  return Number.isInteger(value) ? String(value) : value.toFixed(2)
}

const levelTone = (level: string): { readonly variant: BadgeTone; readonly className?: string } => {
  if (level === "黑卡") return { variant: "secondary", className: "border-transparent bg-violet-500/12 text-violet-700" }
  if (level === "金卡") return { variant: "warning" }
  if (level === "银卡") return { variant: "info" }
  return { variant: "secondary" }
}

const levelIcon = (level: string): LucideIcon => {
  if (level === "黑卡") return Crown
  if (level === "金卡") return Medal
  if (level === "银卡") return Award
  return UserRound
}

const levelTileClass = (level: string): string => {
  if (level === "黑卡") return "bg-violet-500/12 text-violet-700"
  if (level === "金卡") return "bg-amber-500/15 text-amber-700"
  if (level === "银卡") return "bg-sky-500/12 text-sky-700"
  return "bg-muted text-muted-foreground"
}

const couponSummary = (campaign: Campaign): string => {
  const rule = campaign.rule
  const threshold = rule.thresholdCents ?? 0
  if (rule.discountCents !== undefined && rule.discountCents !== null) {
    return threshold > 0
      ? `满 ¥${compactYuan(threshold)} 减 ¥${compactYuan(rule.discountCents)}`
      : `无门槛立减 ¥${compactYuan(rule.discountCents)}`
  }
  if (rule.discountBps !== undefined && rule.discountBps !== null) {
    return `折扣 ${rule.discountBps / 100}%`
  }
  return campaign.description
}

const KpiCard = ({ metric, index }: { readonly metric: KpiItem; readonly index: number }) => (
  <Card className="relative overflow-hidden p-4">
    <span
      aria-hidden="true"
      className={`absolute inset-x-0 top-0 h-1 ${KPI_ACCENTS[index % KPI_ACCENTS.length] ?? "bg-primary"}`}
    />
    <p className="text-xs font-medium text-muted-foreground">{metric.label}</p>
    <p className="mt-2 text-[26px] leading-none font-semibold tracking-tight text-foreground tabular-nums">
      {metric.value}
    </p>
    <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">{metric.desc}</p>
  </Card>
)

const DetailItem = ({ label, children }: { readonly label: string; readonly children: ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-1">
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="break-words text-sm font-medium text-foreground">{children}</dd>
  </div>
)

export const CrmPage = () => {
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [search, setSearch] = useState("")
  const [exporting, setExporting] = useState(false)
  const [levelsOpen, setLevelsOpen] = useState(false)

  const [profileMemberId, setProfileMemberId] = useState<string | undefined>(undefined)

  const [couponMemberId, setCouponMemberId] = useState<string | undefined>(undefined)
  const [couponCampaignId, setCouponCampaignId] = useState("")
  const [couponError, setCouponError] = useState<string | undefined>(undefined)

  const [followupOpen, setFollowupOpen] = useState(false)
  const [followupCustomerId, setFollowupCustomerId] = useState("")
  const [followupContent, setFollowupContent] = useState("")
  const [followupError, setFollowupError] = useState<string | undefined>(undefined)

  const crmQuery = useQuery({
    queryKey: ["merchant", "crm"],
    queryFn: async () => expectData(await api.GET("/merchant/ops/crm"))
  })

  const couponCampaignsQuery = useQuery({
    queryKey: ["merchant", "campaigns"],
    enabled: couponMemberId !== undefined,
    queryFn: async () => expectData(await api.GET("/merchant/ops/campaigns"))
  })

  const couponMutation = useMutation({
    mutationFn: async (input: { readonly customerId: string; readonly campaignId: string | undefined }) =>
      expectData(
        await api.POST("/merchant/ops/crm/{customerId}/coupon", {
          params: { path: { customerId: input.customerId } },
          body: input.campaignId === undefined ? {} : { campaignId: input.campaignId }
        })
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(["merchant", "crm"], data)
      void queryClient.invalidateQueries({ queryKey: ["merchant", "crm"] })
    }
  })

  const followupMutation = useMutation({
    mutationFn: async (input: { readonly customerId: string; readonly content: string }) =>
      expectData(
        await api.POST("/merchant/ops/crm/{customerId}/followups", {
          params: { path: { customerId: input.customerId } },
          body: { content: input.content }
        })
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(["merchant", "crm"], data)
      void queryClient.invalidateQueries({ queryKey: ["merchant", "crm"] })
    }
  })

  const view = crmQuery.data
  const kpis = view?.kpis ?? []
  const members = view?.members ?? []
  const levels = view?.levels ?? []
  const followups = view?.followups ?? []
  const memberNameById = new Map(members.map((member) => [member.customerId, member.name] as const))

  const keyword = search.trim()
  const filteredMembers =
    keyword === ""
      ? members
      : members.filter(
          (member) =>
            member.name.toLowerCase().includes(keyword.toLowerCase()) || member.phoneMasked.includes(keyword)
        )

  const profileMember =
    profileMemberId === undefined ? undefined : members.find((member) => member.customerId === profileMemberId)
  const couponMember =
    couponMemberId === undefined ? undefined : members.find((member) => member.customerId === couponMemberId)
  const eligibleCoupons = (couponCampaignsQuery.data?.campaigns ?? []).filter(
    (campaign) => campaign.type === "coupon" && campaign.status === "active"
  )
  const selectedCoupon = eligibleCoupons.find((campaign) => campaign.id === couponCampaignId)
  const profileFollowups =
    profileMember === undefined ? [] : followups.filter((item) => item.customerId === profileMember.customerId)

  const totalMembersKpi = kpis.find((item) => item.label === "会员总数")
  const repurchaseKpi = kpis.find((item) => item.label === "复购率")
  const headerDescription =
    view === undefined
      ? "会员资产、等级规则与客户跟进"
      : [`会员 ${totalMembersKpi?.value ?? "—"}`, totalMembersKpi?.desc ?? "", `复购率 ${repurchaseKpi?.value ?? "—"}`]
          .filter((part) => part.length > 0)
          .join(" · ")

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const data = await exportMerchantCsv("crm")
      toast({ title: "已导出会员名单", description: data.filename, tone: "success" })
    } catch (error) {
      toast({ title: "导出失败", description: localizeTenantError(error), tone: "error" })
    } finally {
      setExporting(false)
    }
  }

  const openCoupon = (member: CrmMember) => {
    setCouponCampaignId("")
    setCouponError(undefined)
    couponMutation.reset()
    setCouponMemberId(member.customerId)
  }

  const closeCoupon = () => {
    setCouponMemberId(undefined)
    setCouponCampaignId("")
    setCouponError(undefined)
    couponMutation.reset()
  }

  const handleCouponSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (couponMember === undefined || couponMutation.isPending) return
    setCouponError(undefined)
    try {
      await couponMutation.mutateAsync({
        customerId: couponMember.customerId,
        campaignId: couponCampaignId === "" ? undefined : couponCampaignId
      })
      const memberName = couponMember.name
      closeCoupon()
      toast({
        title: "优惠券已发放",
        description: `已向 ${memberName} 发放优惠券，发券记录已写入客户跟进。`,
        tone: "success"
      })
    } catch (error) {
      setCouponError(localizeTenantError(error))
    }
  }

  const openFollowup = (customerId: string | undefined) => {
    setFollowupCustomerId(customerId ?? members[0]?.customerId ?? "")
    setFollowupContent("")
    setFollowupError(undefined)
    followupMutation.reset()
    setFollowupOpen(true)
  }

  const closeFollowup = () => {
    setFollowupOpen(false)
    setFollowupContent("")
    setFollowupError(undefined)
    followupMutation.reset()
  }

  const handleFollowupSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (followupMutation.isPending) return
    setFollowupError(undefined)
    const member = members.find((item) => item.customerId === followupCustomerId)
    if (member === undefined) {
      setFollowupError("请选择需要跟进的会员。")
      return
    }
    const content = followupContent.trim()
    if (content.length === 0) {
      setFollowupError("请填写跟进内容。")
      return
    }
    try {
      await followupMutation.mutateAsync({ customerId: member.customerId, content })
      closeFollowup()
      toast({
        title: "跟进记录已保存",
        description: `已记录与 ${member.name} 的跟进内容。`,
        tone: "success"
      })
    } catch (error) {
      setFollowupError(localizeTenantError(error))
    }
  }

  return (
    <div data-testid="page-crm" className="flex flex-col gap-5">
      <PageHeader
        title="会员与客户"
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
            <Button type="button" data-testid="crm-levels-button" onClick={() => setLevelsOpen(true)}>
              <Crown className="size-4" strokeWidth={1.7} />
              等级与积分规则
            </Button>
          </>
        }
      />

      {crmQuery.isPending ? (
        <LoadingState label="正在加载会员数据…" />
      ) : crmQuery.isError ? (
        <ErrorState message={localizeTenantError(crmQuery.error)} onRetry={() => void crmQuery.refetch()} />
      ) : (
        <>
          {kpis.length === 0 ? null : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {kpis.map((metric, index) => (
                <KpiCard key={`${metric.label}-${index}`} metric={metric} index={index} />
              ))}
            </div>
          )}

          <Card className="overflow-hidden">
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="min-w-0">
                <CardTitle>会员列表</CardTitle>
                <CardDescription className="mt-1">按累计消费自动升级，积分可抵现</CardDescription>
              </div>
              <div className="relative w-full max-w-64">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                  strokeWidth={1.7}
                />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="搜索会员 / 手机号"
                  aria-label="搜索会员"
                  data-testid="crm-search"
                  className="pl-8"
                />
              </div>
            </CardHeader>
            {members.length === 0 ? (
              <EmptyState
                title="暂无会员"
                description="C 端用户注册或下单后将在此显示为会员。"
                className="m-4"
              />
            ) : filteredMembers.length === 0 ? (
              <EmptyState
                title="没有匹配的会员"
                description={`未找到与「${keyword}」匹配的姓名或手机号。`}
                className="m-4"
                action={
                  <Button type="button" variant="outline" size="sm" onClick={() => setSearch("")}>
                    清除搜索
                  </Button>
                }
              />
            ) : (
              <Table className="min-w-[940px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>客户</TableHead>
                    <TableHead>手机号</TableHead>
                    <TableHead>等级</TableHead>
                    <TableHead className="text-right">积分</TableHead>
                    <TableHead className="text-right">累计消费</TableHead>
                    <TableHead>最近下单</TableHead>
                    <TableHead>标签</TableHead>
                    <TableHead className="text-right">订单数</TableHead>
                    <TableHead>操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredMembers.map((member) => {
                    const tone = levelTone(member.level)
                    return (
                      <TableRow
                        key={member.customerId}
                        data-testid="crm-member-row"
                        data-customer-id={member.customerId}
                      >
                        <TableCell>
                          <div className="flex items-center gap-2.5">
                            <span
                              aria-hidden="true"
                              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
                            >
                              {initialsOf(member.name)}
                            </span>
                            <span className="font-medium whitespace-nowrap text-foreground">{member.name}</span>
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">
                          {member.phoneMasked}
                        </TableCell>
                        <TableCell>
                          <Badge variant={tone.variant} className={tone.className}>
                            {member.level}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatCount(member.points)}</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">
                          {formatCents(member.totalSpendCents)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">
                          {member.lastOrderLabel}
                        </TableCell>
                        <TableCell>
                          {member.tag === "" ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <Badge variant="secondary" className="border-transparent bg-teal-500/12 text-teal-700">
                              {member.tag}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatCount(member.orderCount)}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-0.5 whitespace-nowrap">
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="px-1.5 text-primary hover:text-primary"
                              data-testid="crm-member-profile"
                              onClick={() => setProfileMemberId(member.customerId)}
                            >
                              画像
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="px-1.5 text-primary hover:text-primary"
                              data-testid="crm-member-coupon"
                              onClick={() => openCoupon(member)}
                            >
                              发券
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="px-1.5 text-muted-foreground hover:text-foreground"
                              data-testid="crm-member-followup"
                              onClick={() => openFollowup(member.customerId)}
                            >
                              跟进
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

          {levels.length === 0 ? null : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {levels.map((level) => {
                const Icon = levelIcon(level.name)
                return (
                  <Card
                    key={level.name}
                    data-testid="crm-level-card"
                    className="flex items-start gap-3 p-4"
                  >
                    <span
                      aria-hidden="true"
                      className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${levelTileClass(level.name)}`}
                    >
                      <Icon className="size-4" strokeWidth={1.7} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground">{level.name}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{level.threshold}</p>
                      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{level.perk}</p>
                    </div>
                  </Card>
                )
              })}
            </div>
          )}

          <Card className="overflow-hidden" data-testid="crm-followups-card">
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="min-w-0">
                <CardTitle>跟进记录</CardTitle>
                <CardDescription className="mt-1">客户回访与优惠券发放留痕，按时间倒序展示</CardDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="crm-followup-add"
                disabled={members.length === 0}
                onClick={() => openFollowup(undefined)}
              >
                <MessageSquarePlus className="size-3.5" strokeWidth={1.7} />
                新增跟进
              </Button>
            </CardHeader>
            {followups.length === 0 ? (
              <EmptyState
                title="暂无跟进记录"
                description="点击右上角「新增跟进」记录与会员的沟通内容。"
                className="m-4"
              />
            ) : (
              <ul className="divide-y divide-border">
                {followups.map((item) => (
                  <li key={item.id} data-testid="crm-followup-row" className="flex items-start gap-3 px-5 py-3.5">
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg text-xs font-semibold ${
                        item.kind === "发券" ? "bg-amber-500/15 text-amber-700" : "bg-sky-500/12 text-sky-700"
                      }`}
                    >
                      {item.kind.slice(0, 1)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={item.kind === "发券" ? "warning" : "info"}>{item.kind}</Badge>
                        <span className="text-xs text-muted-foreground">
                          {memberNameById.get(item.customerId) ?? item.customerId}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm leading-relaxed text-foreground">{item.content}</p>
                      <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                        {item.createdBy} · {formatLocalDateTime(finiteNumber(item.createdAtMs))}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}

      <Dialog open={levelsOpen} onOpenChange={setLevelsOpen}>
        <DialogContent data-testid="crm-levels-dialog" className="max-w-xl">
          <DialogHeader>
            <DialogTitle>会员等级与积分规则</DialogTitle>
            <DialogDescription>按累计消费自动升级，积分可抵现；等级与权益由系统按真实消费自动计算。</DialogDescription>
          </DialogHeader>
          {levels.length === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">暂无等级规则。</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {levels.map((level) => {
                const Icon = levelIcon(level.name)
                return (
                  <li
                    key={level.name}
                    className="flex items-start gap-3 rounded-lg border border-border bg-muted/30 px-3.5 py-3"
                  >
                    <span
                      aria-hidden="true"
                      className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${levelTileClass(level.name)}`}
                    >
                      <Icon className="size-4" strokeWidth={1.7} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground">{level.name}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{level.threshold}</p>
                    </div>
                    <p className="max-w-[55%] text-right text-xs leading-relaxed text-muted-foreground">
                      {level.perk}
                    </p>
                  </li>
                )
              })}
            </ul>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setLevelsOpen(false)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={profileMember !== undefined}
        onOpenChange={(open) => {
          if (!open) setProfileMemberId(undefined)
        }}
      >
        <DialogContent data-testid="crm-profile-dialog" className="max-w-xl">
          {profileMember === undefined ? null : (
            <>
              <DialogHeader>
                <DialogTitle>客户画像 · {profileMember.name}</DialogTitle>
                <DialogDescription>会员档案、消费与跟进记录，数据来自真实订单与客户档案。</DialogDescription>
              </DialogHeader>
              <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/30 px-3.5 py-3">
                <span
                  aria-hidden="true"
                  className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary"
                >
                  {initialsOf(profileMember.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-foreground">{profileMember.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">{profileMember.phoneMasked}</p>
                </div>
                <Badge
                  variant={levelTone(profileMember.level).variant}
                  className={levelTone(profileMember.level).className}
                >
                  {profileMember.level}
                </Badge>
              </div>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <DetailItem label="积分">{formatCount(profileMember.points)}</DetailItem>
                <DetailItem label="累计消费">{formatCents(profileMember.totalSpendCents)}</DetailItem>
                <DetailItem label="订单数">{formatCount(profileMember.orderCount)}</DetailItem>
                <DetailItem label="最近下单">{profileMember.lastOrderLabel}</DetailItem>
                <DetailItem label="标签">{profileMember.tag === "" ? "—" : profileMember.tag}</DetailItem>
                <DetailItem label="跟进记录">{profileFollowups.length} 条</DetailItem>
              </dl>
              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">跟进记录</p>
                {profileFollowups.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
                    该会员暂无跟进记录。
                  </p>
                ) : (
                  <ul className="flex max-h-48 flex-col gap-2 overflow-y-auto pr-1">
                    {profileFollowups.map((item) => (
                      <li key={item.id} className="rounded-lg border border-border px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <Badge variant={item.kind === "发券" ? "warning" : "info"}>{item.kind}</Badge>
                          <span className="text-[11px] text-muted-foreground tabular-nums">
                            {formatLocalDateTime(finiteNumber(item.createdAtMs))}
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm leading-relaxed text-foreground">{item.content}</p>
                        <p className="mt-1 text-[11px] text-muted-foreground">{item.createdBy}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setProfileMemberId(undefined)}>
                  关闭
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setProfileMemberId(undefined)
                    openFollowup(profileMember.customerId)
                  }}
                >
                  <MessageSquarePlus className="size-4" strokeWidth={1.7} />
                  跟进
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    setProfileMemberId(undefined)
                    openCoupon(profileMember)
                  }}
                >
                  <Ticket className="size-4" strokeWidth={1.7} />
                  发券
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={couponMember !== undefined}
        onOpenChange={(open) => {
          if (!open && !couponMutation.isPending) closeCoupon()
        }}
      >
        <DialogContent data-testid="crm-coupon-dialog">
          {couponMember === undefined ? null : (
            <form className="flex flex-col gap-4" onSubmit={(event) => void handleCouponSubmit(event)}>
              <DialogHeader>
                <DialogTitle>发放优惠券</DialogTitle>
                <DialogDescription>
                  选择优惠券活动后发放给「{couponMember.name}」，发券记录将同步写入客户跟进。
                </DialogDescription>
              </DialogHeader>
              <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
                  >
                    {initialsOf(couponMember.name)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">{couponMember.name}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">{couponMember.phoneMasked}</p>
                  </div>
                </div>
                <Badge
                  variant={levelTone(couponMember.level).variant}
                  className={levelTone(couponMember.level).className}
                >
                  {couponMember.level}
                </Badge>
              </div>
              <Field
                label="优惠券活动"
                htmlFor="crm-coupon-campaign"
                hint="选择「自动匹配」时，系统优先发放当前进行中的优惠券活动。"
              >
                <Select
                  id="crm-coupon-campaign"
                  data-testid="crm-coupon-campaign-select"
                  value={couponCampaignId}
                  disabled={couponCampaignsQuery.isPending || eligibleCoupons.length === 0}
                  onChange={(event) => {
                    setCouponCampaignId(event.target.value)
                    setCouponError(undefined)
                  }}
                >
                  <option value="">自动匹配进行中的优惠券</option>
                  {eligibleCoupons.map((campaign) => (
                    <option key={campaign.id} value={campaign.id}>
                      {campaign.name} · {couponSummary(campaign)}
                    </option>
                  ))}
                </Select>
              </Field>
              {couponCampaignsQuery.isPending ? (
                <LoadingState label="正在加载优惠券活动…" className="py-4" />
              ) : couponCampaignsQuery.isError ? (
                <Alert tone="error" data-testid="crm-coupon-campaigns-error">
                  {localizeTenantError(couponCampaignsQuery.error)}
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => void couponCampaignsQuery.refetch()}
                  >
                    重试
                  </Button>
                </Alert>
              ) : eligibleCoupons.length === 0 ? (
                <Alert tone="warning">
                  暂无进行中的优惠券活动，请先到「营销活动」创建并上线优惠券活动。
                  <Link to="/marketing" className="font-medium underline underline-offset-4">
                    前往营销活动
                  </Link>
                </Alert>
              ) : selectedCoupon === undefined ? null : (
                <div className="rounded-lg border border-border bg-muted/30 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
                  <p className="font-medium text-foreground">{selectedCoupon.name}</p>
                  <p className="mt-1">规则：{couponSummary(selectedCoupon)}</p>
                  <p className="mt-0.5 tabular-nums">活动时间：{selectedCoupon.timeLabel}</p>
                </div>
              )}
              {couponError === undefined ? null : (
                <Alert tone="error" data-testid="crm-coupon-error">
                  {couponError}
                </Alert>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeCoupon} disabled={couponMutation.isPending}>
                  取消
                </Button>
                <Button
                  type="submit"
                  data-testid="crm-coupon-submit"
                  disabled={
                    couponMutation.isPending ||
                    couponCampaignsQuery.isPending ||
                    couponCampaignsQuery.isError ||
                    eligibleCoupons.length === 0
                  }
                >
                  {couponMutation.isPending ? (
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                  ) : (
                    <Ticket className="size-4" strokeWidth={1.7} />
                  )}
                  {couponMutation.isPending ? "发放中…" : "确认发券"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={followupOpen}
        onOpenChange={(open) => {
          if (!open && !followupMutation.isPending) closeFollowup()
        }}
      >
        <DialogContent data-testid="crm-followup-dialog">
          <form className="flex flex-col gap-4" onSubmit={(event) => void handleFollowupSubmit(event)}>
            <DialogHeader>
              <DialogTitle>新增跟进记录</DialogTitle>
              <DialogDescription>
                记录与会员的沟通内容，保存后将同步到客户画像与跟进记录列表。
              </DialogDescription>
            </DialogHeader>
            <Field label="跟进会员" htmlFor="crm-followup-member">
              <Select
                id="crm-followup-member"
                data-testid="crm-followup-member-select"
                value={followupCustomerId}
                onChange={(event) => {
                  setFollowupCustomerId(event.target.value)
                  setFollowupError(undefined)
                }}
              >
                {members.length === 0 ? <option value="">暂无会员</option> : null}
                {members.map((member) => (
                  <option key={member.customerId} value={member.customerId}>
                    {member.name} · {member.phoneMasked}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="跟进内容" htmlFor="crm-followup-content">
              <Textarea
                id="crm-followup-content"
                data-testid="crm-followup-content"
                rows={4}
                value={followupContent}
                onChange={(event) => {
                  setFollowupContent(event.target.value)
                  setFollowupError(undefined)
                }}
                placeholder="例如：已电话回访，推荐月子餐 7 日套餐与待产包，客户考虑本周下单。"
              />
            </Field>
            {followupError === undefined ? null : (
              <Alert tone="error" data-testid="crm-followup-error">
                {followupError}
              </Alert>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeFollowup} disabled={followupMutation.isPending}>
                取消
              </Button>
              <Button type="submit" data-testid="crm-followup-submit" disabled={followupMutation.isPending}>
                {followupMutation.isPending ? (
                  <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                ) : null}
                {followupMutation.isPending ? "保存中…" : "保存跟进"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
