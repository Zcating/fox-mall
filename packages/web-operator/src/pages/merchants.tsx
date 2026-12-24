import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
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
  formatBps,
  messageOfError,
  type EffectiveConfig,
  type MerchantSummary,
  type SettingKey
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { formatDateTimeValue } from "@/features/format"
import { NoticeAlert, errorNotice, successNotice, type Notice } from "@/features/notice"
import {
  qualificationStatusLabels,
  qualificationStatusTone,
  type QualificationStatus
} from "@/lib/labels"

type QualificationDecision = Extract<QualificationStatus, "verified" | "rejected">
type SettlementCycle = EffectiveConfig["settlementCycle"]

const tenantStatusLabels: Readonly<Record<string, string>> = {
  pending: "待激活",
  active: "已激活",
  suspended: "已停用",
  rejected: "已拒绝"
}

const settlementCycleOptions: ReadonlyArray<{
  readonly value: SettlementCycle
  readonly label: string
}> = [
  { value: "T+0", label: "T+0（当日结算）" },
  { value: "T+1", label: "T+1（次日结算）" },
  { value: "weekly", label: "weekly（按周结算）" }
]

const formatSettingValue = (value: unknown): string => {
  const text = typeof value === "string" ? value : JSON.stringify(value)
  return text ?? "-"
}

type ParseResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly message: string }

const parseJson = (text: string): ParseResult => {
  try {
    return { ok: true, value: JSON.parse(text) }
  } catch (error) {
    return { ok: false, message: messageOfError(error) }
  }
}

const ShopLogo = ({
  name,
  logoUrl
}: {
  readonly name: string
  readonly logoUrl: string | null
}) => {
  const [failed, setFailed] = useState(false)
  const initial = name.trim().slice(0, 1).toUpperCase()
  if (logoUrl === null || logoUrl.trim() === "" || failed) {
    return (
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-sm font-semibold text-muted-foreground">
        {initial === "" ? "店" : initial}
      </span>
    )
  }
  return (
    <img
      src={logoUrl}
      alt={name}
      onError={() => setFailed(true)}
      className="size-9 shrink-0 rounded-lg border border-border bg-muted object-cover"
    />
  )
}

const ShopProfile = ({ shop }: { readonly shop: MerchantSummary["shop"] }) => {
  if (shop === null) {
    return <span className="text-xs text-muted-foreground">未设置店铺资料</span>
  }
  const announcement =
    shop.announcement === null || shop.announcement.trim() === ""
      ? "暂无店铺公告"
      : shop.announcement
  return (
    <div className="flex items-start gap-2">
      <ShopLogo name={shop.displayName} logoUrl={shop.logoUrl} />
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-foreground">{shop.displayName}</p>
        <p className="max-w-56 text-xs text-muted-foreground">{announcement}</p>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          更新于 {formatDateTimeValue(shop.updatedAtMs)}
        </p>
      </div>
    </div>
  )
}

type QualificationVariables = {
  readonly tenantId: string
  readonly tenantName: string
  readonly status: QualificationDecision
  readonly note: string | null
}

type ConfigSaveVariables = {
  readonly key: SettingKey
  readonly value: unknown
  readonly label: string
}

export const MerchantsPage = () => {
  const queryClient = useQueryClient()
  const [merchantNotice, setMerchantNotice] = useState<Notice | undefined>(undefined)
  const [qualificationNotes, setQualificationNotes] = useState<Readonly<Record<string, string>>>({})
  const [configNotice, setConfigNotice] = useState<Notice | undefined>(undefined)
  const [commissionInput, setCommissionInput] = useState("")
  const [settlementCycle, setSettlementCycle] = useState<SettlementCycle>("T+0")
  const [refundPolicyText, setRefundPolicyText] = useState("")
  const [couponRulesText, setCouponRulesText] = useState("")

  const merchantsQuery = useQuery({
    queryKey: ["platform", "merchants"],
    queryFn: async () => expectData(await api.GET("/platform/merchants"))
  })

  const configQuery = useQuery({
    queryKey: ["platform", "config"],
    queryFn: async () =>
      expectData(await api.GET("/platform/config", { params: { query: {} } }))
  })

  useEffect(() => {
    const effective = configQuery.data?.effective
    if (effective === undefined) return
    setCommissionInput(String(effective.commissionBps))
    setSettlementCycle(effective.settlementCycle)
    setRefundPolicyText(JSON.stringify(effective.refundPolicy, null, 2))
    setCouponRulesText(JSON.stringify(effective.couponRules, null, 2))
  }, [configQuery.data])

  const qualificationMutation = useMutation({
    mutationFn: async ({ tenantId, status, note }: QualificationVariables) =>
      expectData(
        await api.PUT("/platform/merchants/{tenantId}/qualification", {
          params: { path: { tenantId } },
          body: { status, note }
        })
      ),
    onSuccess: (_data, variables) => {
      const statusLabel = qualificationStatusLabels[variables.status]
      setMerchantNotice(
        successNotice(`已将商户「${variables.tenantName}」的资质标记为「${statusLabel}」`)
      )
      setQualificationNotes((previous) => {
        const next = { ...previous }
        delete next[variables.tenantId]
        return next
      })
      void queryClient.invalidateQueries({ queryKey: ["platform", "merchants"] })
      void queryClient.invalidateQueries({ queryKey: ["platform", "config"] })
    },
    onError: (error) => setMerchantNotice(errorNotice(messageOfError(error)))
  })

  const configMutation = useMutation({
    mutationFn: async ({ key, value }: ConfigSaveVariables) =>
      expectData(
        await api.PUT("/platform/config/{key}", {
          params: { path: { key } },
          body: { value }
        })
      ),
    onSuccess: (data, variables) => {
      setConfigNotice(
        successNotice(`已保存${variables.label}（${data.key}）：${formatSettingValue(data.value)}`)
      )
      void queryClient.invalidateQueries({ queryKey: ["platform", "config"] })
    },
    onError: (error) => setConfigNotice(errorNotice(messageOfError(error)))
  })

  const merchants = merchantsQuery.data?.merchants ?? []

  const handleQualification = (merchant: MerchantSummary, status: QualificationDecision) => {
    const raw = qualificationNotes[merchant.tenant.id] ?? ""
    const trimmed = raw.trim()
    setMerchantNotice(undefined)
    qualificationMutation.mutate({
      tenantId: merchant.tenant.id,
      tenantName: merchant.tenant.name,
      status,
      note: trimmed === "" ? null : trimmed
    })
  }

  const isSavingConfig = (key: SettingKey): boolean =>
    configMutation.isPending && configMutation.variables?.key === key

  const saveCommission = () => {
    setConfigNotice(undefined)
    const trimmed = commissionInput.trim()
    const value = Number(trimmed)
    if (trimmed === "" || !/^\d+$/.test(trimmed) || !Number.isInteger(value) || value > 10000) {
      setConfigNotice(errorNotice("佣金比例需为 0 到 10000 之间的整数（基点）。"))
      return
    }
    configMutation.mutate({ key: "commission_bps", value, label: "佣金比例" })
  }

  const saveSettlement = () => {
    setConfigNotice(undefined)
    configMutation.mutate({ key: "settlement_cycle", value: settlementCycle, label: "结算周期" })
  }

  const saveRefundPolicy = () => {
    setConfigNotice(undefined)
    const parsed = parseJson(refundPolicyText)
    if (!parsed.ok) {
      setConfigNotice(errorNotice(`退款政策 JSON 解析失败：${parsed.message}`))
      return
    }
    configMutation.mutate({ key: "refund_policy", value: parsed.value, label: "退款政策" })
  }

  const saveCouponRules = () => {
    setConfigNotice(undefined)
    const parsed = parseJson(couponRulesText)
    if (!parsed.ok) {
      setConfigNotice(errorNotice(`优惠券规则 JSON 解析失败：${parsed.message}`))
      return
    }
    configMutation.mutate({ key: "coupon_rules", value: parsed.value, label: "优惠券规则" })
  }

  const config = configQuery.data

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="商户与配置" description="查看商户资质与费率，并维护平台费率与政策。" />

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-base font-semibold">商户列表</h2>
          <p className="text-xs text-muted-foreground">管理入驻商户的资质核验状态。</p>
        </div>
        <NoticeAlert notice={merchantNotice} />
        {merchantsQuery.isLoading ? (
          <LoadingState label="加载商户列表…" />
        ) : merchantsQuery.isError ? (
          <ErrorState
            message={messageOfError(merchantsQuery.error)}
            onRetry={() => void merchantsQuery.refetch()}
          />
        ) : merchants.length === 0 ? (
          <EmptyState title="暂无商户" description="完成入驻审核后，商户将出现在此处。" />
        ) : (
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>商户</TableHead>
                  <TableHead>店铺资料</TableHead>
                  <TableHead>租户状态</TableHead>
                  <TableHead>资质</TableHead>
                  <TableHead>佣金比例</TableHead>
                  <TableHead>结算周期</TableHead>
                  <TableHead>资质操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {merchants.map((merchant) => {
                  const qualification = merchant.qualification
                  const saving =
                    qualificationMutation.isPending &&
                    qualificationMutation.variables?.tenantId === merchant.tenant.id
                  return (
                    <TableRow
                      key={merchant.tenant.id}
                      data-testid="merchant-row"
                      data-tenant-id={merchant.tenant.id}
                    >
                      <TableCell>
                        <p className="font-medium text-foreground">{merchant.tenant.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {merchant.tenant.slug} · {merchant.tenant.id}
                        </p>
                      </TableCell>
                      <TableCell>
                        <ShopProfile shop={merchant.shop} />
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">
                          {tenantStatusLabels[merchant.tenant.status] ?? merchant.tenant.status}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {qualification === null ? (
                          <span className="text-xs text-muted-foreground">暂无资质信息</span>
                        ) : (
                          <div className="flex flex-col gap-1">
                            <p className="text-sm">
                              {qualification.licenseType} · {qualification.licenseNo}
                            </p>
                            <div className="flex items-center gap-2">
                              <Badge variant={qualificationStatusTone[qualification.status]}>
                                {qualificationStatusLabels[qualification.status]}
                              </Badge>
                              <span className="text-xs text-muted-foreground">
                                {formatDateTimeValue(qualification.updatedAtMs)}
                              </span>
                            </div>
                            {qualification.note === null || qualification.note === "" ? null : (
                              <p className="text-xs text-muted-foreground">
                                备注：{qualification.note}
                              </p>
                            )}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {formatBps(merchant.commissionBps)}
                        <span className="ml-1 text-xs text-muted-foreground">
                          ({merchant.commissionBps} 基点)
                        </span>
                      </TableCell>
                      <TableCell>{merchant.settlementCycle}</TableCell>
                      <TableCell>
                        <div className="flex min-w-52 flex-col gap-2">
                          <Input
                            placeholder="资质备注（可选）"
                            value={qualificationNotes[merchant.tenant.id] ?? ""}
                            disabled={saving}
                            onChange={(event) =>
                              setQualificationNotes((previous) => ({
                                ...previous,
                                [merchant.tenant.id]: event.target.value
                              }))
                            }
                          />
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              data-testid="qualification-verify-button"
                              disabled={saving}
                              onClick={() => handleQualification(merchant, "verified")}
                            >
                              核验通过
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              data-testid="qualification-reject-button"
                              disabled={saving}
                              onClick={() => handleQualification(merchant, "rejected")}
                            >
                              标记未通过
                            </Button>
                          </div>
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-base font-semibold">平台费率与政策</h2>
          <p className="text-xs text-muted-foreground">修改平台默认佣金、结算周期、退款政策与优惠券规则。</p>
        </div>
        <NoticeAlert notice={configNotice} />
        {configQuery.isLoading ? (
          <LoadingState label="加载平台配置…" />
        ) : configQuery.isError ? (
          <ErrorState
            message={messageOfError(configQuery.error)}
            onRetry={() => void configQuery.refetch()}
          />
        ) : config === undefined ? null : (
          <>
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>佣金比例</CardTitle>
                  <CardDescription>
                    当前生效：{formatBps(config.effective.commissionBps)}（
                    {config.effective.commissionBps} 基点）
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <Field
                    label="佣金比例（基点）"
                    htmlFor="config-commission-input"
                    hint="500 = 5%，取值范围 0 到 10000 的整数。"
                  >
                    <Input
                      id="config-commission-input"
                      type="number"
                      min={0}
                      max={10000}
                      step={1}
                      data-testid="config-commission-input"
                      value={commissionInput}
                      disabled={isSavingConfig("commission_bps")}
                      onChange={(event) => setCommissionInput(event.target.value)}
                    />
                  </Field>
                  <div>
                    <Button
                      type="button"
                      data-testid="config-commission-save"
                      disabled={isSavingConfig("commission_bps")}
                      onClick={saveCommission}
                    >
                      {isSavingConfig("commission_bps") ? "保存中…" : "保存佣金比例"}
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>结算周期</CardTitle>
                  <CardDescription>当前生效：{config.effective.settlementCycle}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <Field label="结算周期" htmlFor="config-settlement-select">
                    <Select
                      id="config-settlement-select"
                      data-testid="config-settlement-select"
                      value={settlementCycle}
                      disabled={isSavingConfig("settlement_cycle")}
                      onChange={(event) => {
                        const next = settlementCycleOptions.find(
                          (option) => option.value === event.target.value
                        )
                        if (next !== undefined) setSettlementCycle(next.value)
                      }}
                    >
                      {settlementCycleOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div>
                    <Button
                      type="button"
                      data-testid="config-settlement-save"
                      disabled={isSavingConfig("settlement_cycle")}
                      onClick={saveSettlement}
                    >
                      {isSavingConfig("settlement_cycle") ? "保存中…" : "保存结算周期"}
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>退款政策</CardTitle>
                  <CardDescription>以 JSON 形式编辑退款政策，后端会校验字段结构。</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <Field label="退款政策 JSON" htmlFor="config-refund-policy-input">
                    <Textarea
                      id="config-refund-policy-input"
                      data-testid="config-refund-policy-input"
                      className="min-h-48 font-mono text-xs"
                      value={refundPolicyText}
                      disabled={isSavingConfig("refund_policy")}
                      onChange={(event) => setRefundPolicyText(event.target.value)}
                    />
                  </Field>
                  <div>
                    <Button
                      type="button"
                      data-testid="config-refund-policy-save"
                      disabled={isSavingConfig("refund_policy")}
                      onClick={saveRefundPolicy}
                    >
                      {isSavingConfig("refund_policy") ? "保存中…" : "保存退款政策"}
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>优惠券规则</CardTitle>
                  <CardDescription>以 JSON 形式编辑优惠券规则，后端会校验字段结构。</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <Field label="优惠券规则 JSON" htmlFor="config-coupon-rules-input">
                    <Textarea
                      id="config-coupon-rules-input"
                      data-testid="config-coupon-rules-input"
                      className="min-h-48 font-mono text-xs"
                      value={couponRulesText}
                      disabled={isSavingConfig("coupon_rules")}
                      onChange={(event) => setCouponRulesText(event.target.value)}
                    />
                  </Field>
                  <div>
                    <Button
                      type="button"
                      data-testid="config-coupon-rules-save"
                      disabled={isSavingConfig("coupon_rules")}
                      onClick={saveCouponRules}
                    >
                      {isSavingConfig("coupon_rules") ? "保存中…" : "保存优惠券规则"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle>默认配置与覆盖值</CardTitle>
                <CardDescription>平台默认值及当前平台级覆盖值（只读）。</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <p className="text-xs font-medium text-muted-foreground">默认值</p>
                  {config.defaults.map((entry) => (
                    <div
                      key={entry.key}
                      className="flex flex-col gap-0.5 rounded-lg border border-border bg-muted/30 px-3 py-2"
                    >
                      <span className="font-mono text-xs text-muted-foreground">{entry.key}</span>
                      <span className="break-all text-xs">{formatSettingValue(entry.value)}</span>
                    </div>
                  ))}
                </div>
                <div className="flex flex-col gap-2">
                  <p className="text-xs font-medium text-muted-foreground">平台覆盖值</p>
                  {config.overrides.length === 0 ? (
                    <p className="text-xs text-muted-foreground">暂无平台覆盖值。</p>
                  ) : (
                    config.overrides.map((entry) => (
                      <div
                        key={entry.key}
                        className="flex flex-col gap-0.5 rounded-lg border border-border bg-muted/30 px-3 py-2"
                      >
                        <span className="font-mono text-xs text-muted-foreground">{entry.key}</span>
                        <span className="break-all text-xs">{formatSettingValue(entry.value)}</span>
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>
          </>
        )}
      </section>
    </div>
  )
}
