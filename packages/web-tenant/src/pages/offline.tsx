import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertTriangle,
  Check,
  ClipboardList,
  Download,
  FileClock,
  ListChecks,
  Loader2,
  Printer,
  Search,
  UserCheck,
  WifiOff,
  type LucideIcon
} from "lucide-react"
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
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
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
  cn,
  expectData,
  messageOfError,
  useToast,
  type BadgeProps,
  type OfflineRecord,
  type OfflineRule,
  type OfflineView
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { exportMerchantCsv } from "@/lib/download"
import { localizeTenantError } from "@/lib/error-text"
import { formatLocalDateTime } from "@/lib/merchant-format"

const OFFLINE_QUERY_KEY = ["merchant", "offline"] as const

const KPI_ACCENTS = [
  "bg-linear-to-b from-blue-500 to-blue-600",
  "bg-linear-to-b from-teal-500 to-teal-600",
  "bg-linear-to-b from-amber-500 to-orange-500",
  "bg-linear-to-b from-violet-500 to-purple-600"
]

type BadgeTone = NonNullable<BadgeProps["variant"]>

const offlineStatusTone = (status: string): BadgeTone => {
  if (status === "已完成" || status === "已通过") return "success"
  if (status === "待补录" || status === "待复核") return "warning"
  if (status === "已驳回") return "destructive"
  return "secondary"
}

const canSubmit = (status: string): boolean => status === "待补录" || status === "已驳回"
const canReview = (status: string): boolean => status === "待复核"

const finiteNumber = (value: number | string | null | undefined): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined

const offlineErrorText = (error: unknown): string => {
  const message = messageOfError(error)
  if (message.includes("offline_not_submittable")) return "当前状态不可提交复核，请刷新后重试。"
  if (message.includes("offline_not_reviewable")) return "当前单据不在待复核状态，请刷新后重试。"
  if (message.includes("proof is required")) return "请填写凭证说明。"
  return localizeTenantError(error)
}

const FALLBACK_RULES: ReadonlyArray<{ readonly title: string; readonly desc: string; readonly icon: LucideIcon }> = [
  { icon: WifiOff, title: "离线暂存", desc: "手机 / 工位机本地缓存，联网自动补传，自动去重不丢数" },
  { icon: FileClock, title: "凭证留底", desc: "断网先用纸质签到表 / 手写单，拍照留存作为补录依据" },
  { icon: ClipboardList, title: "补录留痕", desc: "记录补录人、时间、依据、凭证，单据标记「离线补录」" },
  { icon: UserCheck, title: "双人复核", desc: "补录单据进复核流，主管 / 财务核对后才计入正式账" },
  { icon: ListChecks, title: "完整性核对", desc: "班次 / 账期结束前比对应发生与已上传记录，列出缺口" }
]

interface KpiItem {
  readonly label: string
  readonly value: string
  readonly desc: string
}

const KpiCards = ({ metrics }: { readonly metrics: ReadonlyArray<KpiItem> }) => (
  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
    {metrics.map((metric, index) => (
      <Card key={`${metric.label}-${index}`} className="relative overflow-hidden">
        <span
          aria-hidden="true"
          className={cn("absolute inset-y-0 left-0 w-[3px]", KPI_ACCENTS[index % KPI_ACCENTS.length] ?? "bg-primary")}
        />
        <CardContent className="px-4 py-3.5">
          <p className="text-xs text-muted-foreground">{metric.label}</p>
          <p className="mt-1.5 text-2xl leading-tight font-bold tracking-tight tabular-nums text-foreground">
            {metric.value}
          </p>
          <p className="mt-1 text-[11.5px] leading-snug text-muted-foreground">{metric.desc}</p>
        </CardContent>
      </Card>
    ))}
  </div>
)

interface OfflineDraft {
  readonly dept: string
  readonly subject: string
  readonly occurredLabel: string
  readonly reason: string
  readonly proof: string
  readonly owner: string
}

const EMPTY_OFFLINE_DRAFT: OfflineDraft = {
  dept: "",
  subject: "",
  occurredLabel: "",
  reason: "",
  proof: "",
  owner: ""
}

interface SubmitDraft {
  readonly record: OfflineRecord
  readonly proof: string
}

const reviewerFor = (rules: ReadonlyArray<OfflineRule>, dept: string): string =>
  rules.find((rule) => rule.dept === dept)?.reviewer ?? "对应复核人"

export const OfflinePage = () => {
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [activeDept, setActiveDept] = useState<string | undefined>(undefined)
  const [keyword, setKeyword] = useState("")
  const [exporting, setExporting] = useState(false)

  const [createOpen, setCreateOpen] = useState(false)
  const [createDraft, setCreateDraft] = useState<OfflineDraft>(EMPTY_OFFLINE_DRAFT)
  const [createError, setCreateError] = useState<string | undefined>(undefined)

  const [submitDraft, setSubmitDraft] = useState<SubmitDraft | undefined>(undefined)
  const [submitError, setSubmitError] = useState<string | undefined>(undefined)

  const offlineQuery = useQuery({
    queryKey: OFFLINE_QUERY_KEY,
    queryFn: async () => expectData(await api.GET("/merchant/ops/offline"))
  })

  const createMutation = useMutation({
    mutationFn: async (draft: OfflineDraft) =>
      expectData(
        await api.POST("/merchant/ops/offline", {
          body: {
            dept: draft.dept.trim(),
            subject: draft.subject.trim(),
            occurredLabel: draft.occurredLabel.trim(),
            reason: draft.reason.trim(),
            proof: draft.proof.trim(),
            owner: draft.owner.trim()
          }
        })
      )
  })

  const submitMutation = useMutation({
    mutationFn: async (input: { readonly id: string; readonly proof: string }) =>
      expectData(
        await api.POST("/merchant/ops/offline/{id}/submit", {
          params: { path: { id: input.id } },
          body: { proof: input.proof }
        })
      )
  })

  const reviewMutation = useMutation({
    mutationFn: async (input: { readonly id: string; readonly decision: "approve" | "reject" }) =>
      expectData(
        await api.POST("/merchant/ops/offline/{id}/review", {
          params: { path: { id: input.id } },
          body: { decision: input.decision }
        })
      )
  })

  const view = offlineQuery.data
  const kpis = view?.kpis ?? []
  const devices = view?.devices ?? []
  const rules = view?.rules ?? []
  const records = view?.records ?? []

  const resolvedDept =
    activeDept !== undefined && rules.some((rule) => rule.dept === activeDept)
      ? activeDept
      : rules[0]?.dept
  const activeRule = rules.find((rule) => rule.dept === resolvedDept)
  const deptRecords =
    resolvedDept === undefined ? records : records.filter((record) => record.dept === resolvedDept)
  const normalizedKeyword = keyword.trim().toLowerCase()
  const filteredRecords = deptRecords.filter(
    (record) =>
      normalizedKeyword.length === 0 ||
      [
        record.docNo,
        record.dept,
        record.subject,
        record.occurredLabel,
        record.reason,
        record.proof,
        record.owner,
        record.status
      ].some((field) => field.toLowerCase().includes(normalizedKeyword))
  )
  const countForDept = (dept: string): number => records.filter((record) => record.dept === dept).length
  const hasActiveFilter = normalizedKeyword.length > 0

  const selectedCreateDept =
    createDraft.dept.length > 0 && rules.some((rule) => rule.dept === createDraft.dept)
      ? createDraft.dept
      : (rules[0]?.dept ?? "")
  const selectedCreateRule = rules.find((rule) => rule.dept === selectedCreateDept)

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const data = await exportMerchantCsv("offline")
      toast({ title: "已导出待补录清单", description: data.filename, tone: "success" })
    } catch (error) {
      toast({ title: "导出失败", description: localizeTenantError(error), tone: "error" })
    } finally {
      setExporting(false)
    }
  }

  const openCreate = () => {
    setCreateDraft({ ...EMPTY_OFFLINE_DRAFT, dept: resolvedDept ?? rules[0]?.dept ?? "" })
    setCreateError(undefined)
    setCreateOpen(true)
  }

  const closeCreate = () => {
    if (createMutation.isPending) return
    setCreateOpen(false)
    setCreateError(undefined)
  }

  const updateCreateDraft = (key: keyof OfflineDraft, value: string) => {
    setCreateDraft((prev) => ({ ...prev, [key]: value }))
    setCreateError(undefined)
  }

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (createMutation.isPending) return
    if (selectedCreateDept.length === 0) {
      setCreateError("请选择部门。")
      return
    }
    if (createDraft.subject.trim().length === 0) {
      setCreateError("请填写对象 / 事项。")
      return
    }
    if (createDraft.reason.trim().length === 0) {
      setCreateError("请填写缺口原因。")
      return
    }
    try {
      const data = await createMutation.mutateAsync({ ...createDraft, dept: selectedCreateDept })
      queryClient.setQueryData<OfflineView>(OFFLINE_QUERY_KEY, data)
      void queryClient.invalidateQueries({ queryKey: OFFLINE_QUERY_KEY })
      setCreateOpen(false)
      setCreateError(undefined)
      setActiveDept(selectedCreateDept)
      setKeyword("")
      const created = data.records[0]
      toast({
        title: "补录记录已创建",
        description:
          created === undefined
            ? "已进入待补录列表。"
            : `${created.docNo} 已创建（状态：${created.status}），请提交凭证说明后送复核。`,
        tone: "success"
      })
    } catch (error) {
      setCreateError(offlineErrorText(error))
    }
  }

  const openSubmit = (record: OfflineRecord) => {
    setSubmitDraft({ record, proof: record.proof })
    setSubmitError(undefined)
  }

  const closeSubmit = () => {
    if (submitMutation.isPending) return
    setSubmitDraft(undefined)
    setSubmitError(undefined)
  }

  const handleSubmitProof = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitDraft === undefined || submitMutation.isPending) return
    const record = submitDraft.record
    const proof = submitDraft.proof.trim()
    if (proof.length === 0) {
      setSubmitError("请填写凭证说明，未附凭证的补录不能通过复核。")
      return
    }
    try {
      const data = await submitMutation.mutateAsync({ id: record.id, proof })
      queryClient.setQueryData<OfflineView>(OFFLINE_QUERY_KEY, data)
      void queryClient.invalidateQueries({ queryKey: OFFLINE_QUERY_KEY })
      setSubmitDraft(undefined)
      setSubmitError(undefined)
      toast({
        title: "已提交复核",
        description: `${record.docNo} 已进入「待复核」，由 ${reviewerFor(rules, record.dept)} 复核。`,
        tone: "success"
      })
    } catch (error) {
      setSubmitError(offlineErrorText(error))
    }
  }

  const handleReview = (record: OfflineRecord, decision: "approve" | "reject") => {
    if (reviewMutation.isPending) return
    reviewMutation.mutate(
      { id: record.id, decision },
      {
        onSuccess: (data) => {
          queryClient.setQueryData<OfflineView>(OFFLINE_QUERY_KEY, data)
          void queryClient.invalidateQueries({ queryKey: OFFLINE_QUERY_KEY })
          toast({
            title: decision === "approve" ? "复核已通过" : "补录已驳回",
            description:
              decision === "approve"
                ? `${record.docNo} 已通过复核，计入正式账。`
                : `${record.docNo} 已驳回，可补充凭证后重新提交复核。`,
            tone: "success"
          })
        },
        onError: (error) => {
          toast({ title: "复核操作失败", description: offlineErrorText(error), tone: "error" })
        }
      }
    )
  }

  return (
    <div data-testid="page-offline" className="flex flex-col gap-5">
      <PageHeader
        title="离线与补录"
        description="断网、设备故障、无信号等自动化不可用时的人工兜底通道 · 先留凭证、事后补录、复核入账，不丢数不漏账"
        actions={
          <>
            <Button type="button" variant="outline" data-testid="print-page" onClick={() => window.print()}>
              <Printer className="size-4" strokeWidth={1.7} />
              打印
            </Button>
            <span data-testid="offline-export" className="inline-flex">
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
                导出清单
              </Button>
            </span>
            <Button type="button" data-testid="offline-create" onClick={openCreate}>
              ＋ 手工补录
            </Button>
          </>
        }
      />

      {offlineQuery.isPending ? (
        <LoadingState label="正在加载离线与补录数据…" />
      ) : offlineQuery.isError ? (
        <ErrorState
          message={localizeTenantError(offlineQuery.error)}
          onRetry={() => void offlineQuery.refetch()}
        />
      ) : (
        <>
          <KpiCards metrics={kpis} />

          <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
            <Card>
              <CardHeader className="flex-row items-center justify-between gap-3">
                <CardTitle>设备与网络状态</CardTitle>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="px-1.5 text-primary hover:text-primary"
                  data-testid="offline-device-report"
                  onClick={() =>
                    toast({
                      title: "登记设备故障",
                      description: "故障登记入口暂未接入，当前为占位提示。"
                    })
                  }
                >
                  故障登记 ›
                </Button>
              </CardHeader>
              <CardContent className="flex flex-col pt-2 pb-3">
                {devices.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">暂无设备与网络状态</p>
                ) : (
                  devices.map((device) => {
                    const online = device.status === "在线"
                    return (
                      <div
                        key={device.id}
                        data-testid="offline-device-row"
                        data-device-status={device.status}
                        className="flex items-center gap-3 border-b border-border py-2.5 last:border-0"
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "flex size-8 shrink-0 items-center justify-center rounded-lg",
                            online ? "bg-emerald-500/12 text-emerald-700" : "bg-destructive/10 text-destructive"
                          )}
                        >
                          {online ? (
                            <Check className="size-4" strokeWidth={2} />
                          ) : (
                            <AlertTriangle className="size-4" strokeWidth={1.7} />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground">{device.name}</p>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">{device.detail}</p>
                        </div>
                        <Badge variant={online ? "success" : "destructive"}>{device.status}</Badge>
                      </div>
                    )
                  })
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>兜底机制</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col pt-2 pb-3">
                {FALLBACK_RULES.map((rule) => {
                  const Icon = rule.icon
                  return (
                    <div
                      key={rule.title}
                      className="flex items-center gap-3 border-b border-border py-2.5 last:border-0"
                    >
                      <span
                        aria-hidden="true"
                        className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-700"
                      >
                        <Icon className="size-4" strokeWidth={1.7} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">{rule.title}</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{rule.desc}</p>
                      </div>
                    </div>
                  )
                })}
              </CardContent>
            </Card>
          </div>

          <Card className="overflow-hidden">
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="min-w-0">
                <CardTitle>补录记录</CardTitle>
                <CardDescription className="mt-1">
                  补录后须上传对应原始凭证；未附凭证的补录不能通过复核，待复核记录由对应复核人核对后计入正式账
                </CardDescription>
              </div>
              <div className="relative w-full max-w-64">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                  strokeWidth={1.7}
                />
                <Input
                  value={keyword}
                  onChange={(event) => setKeyword(event.target.value)}
                  placeholder="搜索单据号 / 事项 / 经办人"
                  aria-label="搜索补录记录"
                  data-testid="offline-search"
                  className="pl-8"
                />
              </div>
            </CardHeader>

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
              {rules.length === 0 ? (
                <span className="text-xs text-muted-foreground">未配置部门补录规则，展示全部补录记录</span>
              ) : (
                <Tabs value={resolvedDept ?? ""} onValueChange={(value) => setActiveDept(value)}>
                  <TabsList>
                    {rules.map((rule, index) => (
                      <TabsTrigger
                        key={rule.id}
                        value={rule.dept}
                        data-testid={`offline-tab-${index}`}
                      >
                        {rule.deptLabel}
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          {countForDept(rule.dept)}
                        </span>
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
              )}
              <span className="text-xs text-muted-foreground tabular-nums">
                {activeRule === undefined ? "全部" : activeRule.deptLabel} · 共 {filteredRecords.length} 条记录
              </span>
            </div>

            {records.length === 0 ? (
              <EmptyState
                title="暂无补录记录"
                description="点击「＋ 手工补录」登记离线发生的业务，先留凭证、事后补录、复核入账。"
                className="m-4"
                action={
                  <Button type="button" size="sm" data-testid="offline-empty-create" onClick={openCreate}>
                    ＋ 手工补录
                  </Button>
                }
              />
            ) : filteredRecords.length === 0 ? (
              <EmptyState
                title={hasActiveFilter ? "没有匹配的补录记录" : "该部门暂无补录记录"}
                description={
                  hasActiveFilter
                    ? "可清空搜索关键词后重试，或切换到其他部门查看补录记录。"
                    : "点击「＋ 手工补录」为该部门登记第一条离线补录。"
                }
                className="m-4"
                action={
                  hasActiveFilter ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="offline-filter-clear"
                      onClick={() => setKeyword("")}
                    >
                      清空搜索
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <Table className="min-w-[1080px]">
                <TableHeader className="bg-muted/40">
                  <TableRow>
                    <TableHead>单据号</TableHead>
                    <TableHead>对象 / 事项</TableHead>
                    <TableHead>发生时间</TableHead>
                    <TableHead>缺口原因</TableHead>
                    <TableHead>原始凭证</TableHead>
                    <TableHead>责任人</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead>操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredRecords.map((record) => {
                    const rowPending = reviewMutation.isPending && reviewMutation.variables?.id === record.id
                    const approving = rowPending && reviewMutation.variables?.decision === "approve"
                    const rejecting = rowPending && reviewMutation.variables?.decision === "reject"
                    return (
                      <TableRow
                        key={record.id}
                        data-testid="offline-record-row"
                        data-record-id={record.id}
                        data-record-status={record.status}
                        data-record-dept={record.dept}
                      >
                        <TableCell>
                          <p className="font-medium whitespace-nowrap text-foreground">{record.docNo}</p>
                          <p className="mt-0.5 text-[11px] whitespace-nowrap text-muted-foreground tabular-nums">
                            登记 {formatLocalDateTime(finiteNumber(record.createdAtMs))}
                          </p>
                        </TableCell>
                        <TableCell className="min-w-[180px] text-sm text-foreground">
                          {record.subject}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                          {record.occurredLabel}
                        </TableCell>
                        <TableCell className="min-w-[160px] text-xs leading-relaxed text-muted-foreground">
                          {record.reason}
                        </TableCell>
                        <TableCell className="min-w-[150px] text-xs leading-relaxed text-foreground">
                          {record.proof.length > 0 ? (
                            record.proof
                          ) : (
                            <span className="text-muted-foreground">未上传凭证</span>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm text-foreground">
                          {record.owner}
                        </TableCell>
                        <TableCell>
                          <Badge variant={offlineStatusTone(record.status)}>{record.status}</Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-0.5 whitespace-nowrap">
                            {canSubmit(record.status) ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className="px-1.5 text-primary hover:text-primary"
                                data-testid="offline-submit"
                                disabled={submitMutation.isPending}
                                onClick={() => openSubmit(record)}
                              >
                                {record.status === "已驳回" ? "重新提交" : "提交复核"}
                              </Button>
                            ) : null}
                            {canReview(record.status) ? (
                              <>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  className="px-1.5 text-emerald-700 hover:bg-emerald-500/10 hover:text-emerald-800"
                                  data-testid="offline-review-approve"
                                  disabled={reviewMutation.isPending}
                                  onClick={() => handleReview(record, "approve")}
                                >
                                  {approving ? (
                                    <Loader2 className="size-3.5 animate-spin" strokeWidth={1.7} />
                                  ) : (
                                    <Check className="size-3.5" strokeWidth={2} />
                                  )}
                                  复核通过
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  className="px-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                  data-testid="offline-review-reject"
                                  disabled={reviewMutation.isPending}
                                  onClick={() => handleReview(record, "reject")}
                                >
                                  {rejecting ? (
                                    <Loader2 className="size-3.5 animate-spin" strokeWidth={1.7} />
                                  ) : null}
                                  驳回
                                </Button>
                              </>
                            ) : null}
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="px-1.5 text-muted-foreground hover:text-foreground"
                              data-testid="offline-proof-view"
                              onClick={() =>
                                toast({
                                  title: `原始凭证 · ${record.docNo}`,
                                  description:
                                    record.proof.length > 0
                                      ? record.proof
                                      : "尚未上传原始凭证；未附凭证的补录不能通过复核。"
                                })
                              }
                            >
                              凭证
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}

            <div className="border-t border-border px-5 py-3 text-[11.5px] leading-relaxed text-muted-foreground">
              补录后须上传对应原始凭证；未附凭证的补录不能通过复核。补录记录与自动化采集记录分开标记，便于事后追溯与对账。
            </div>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader className="border-b border-border px-5 py-4">
              <CardTitle>各部门离线补录规则</CardTitle>
              <CardDescription className="mt-1">
                断网或设备故障时先按规则人工留痕，恢复后从对应入口补录，由复核人核对必填凭证后入账
              </CardDescription>
            </CardHeader>
            {rules.length === 0 ? (
              <EmptyState
                title="暂无补录规则"
                description="当前商户尚未配置部门离线补录规则。"
                className="m-4"
              />
            ) : (
              <Table className="min-w-[960px]">
                <TableHeader className="bg-muted/40">
                  <TableRow>
                    <TableHead>部门</TableHead>
                    <TableHead>断网 / 故障时人工动作</TableHead>
                    <TableHead>恢复后补录入口</TableHead>
                    <TableHead>复核人</TableHead>
                    <TableHead>必填凭证</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rules.map((rule) => (
                    <TableRow
                      key={rule.id}
                      data-testid="offline-rule-row"
                      data-rule-dept={rule.dept}
                      className={cn(rule.dept === resolvedDept && "bg-primary/[0.035]")}
                    >
                      <TableCell className="font-medium whitespace-nowrap text-foreground">
                        {rule.deptLabel}
                      </TableCell>
                      <TableCell className="min-w-[200px] text-sm leading-relaxed text-foreground">
                        {rule.manualAction}
                      </TableCell>
                      <TableCell className="min-w-[180px] text-sm leading-relaxed text-muted-foreground">
                        {rule.entry}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-foreground">
                        {rule.reviewer}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                        {rule.requiredProof}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </>
      )}

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (open) setCreateOpen(true)
          else closeCreate()
        }}
      >
        <DialogContent
          data-testid="offline-dialog"
          className="max-h-[88vh] w-[calc(100vw-2rem)] max-w-2xl overflow-y-auto"
        >
          <form className="flex flex-col gap-4" onSubmit={(event) => void handleCreateSubmit(event)}>
            <DialogHeader>
              <DialogTitle>手工补录</DialogTitle>
              <DialogDescription>
                断网、设备故障、无信号等自动化不可用时的人工兜底通道；提交后进入复核流，单据将标记为「离线补录」，补录人与补录时间永久留痕。
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label="部门"
                htmlFor="offline-dept"
                hint={
                  selectedCreateRule === undefined
                    ? "选择补录所属部门。"
                    : `复核人：${selectedCreateRule.reviewer} · 必填凭证：${selectedCreateRule.requiredProof}`
                }
              >
                <Select
                  id="offline-dept"
                  data-testid="offline-dept-select"
                  value={selectedCreateDept}
                  onChange={(event) => updateCreateDraft("dept", event.target.value)}
                >
                  {rules.map((rule) => (
                    <option key={rule.id} value={rule.dept}>
                      {rule.deptLabel}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="发生时间" htmlFor="offline-occurred" hint="选填，例如 12-08 08:00；留空默认按当前日期补录。">
                <Input
                  id="offline-occurred"
                  data-testid="offline-occurred-input"
                  value={createDraft.occurredLabel}
                  placeholder="例如：12-08 08:00"
                  onChange={(event) => updateCreateDraft("occurredLabel", event.target.value)}
                />
              </Field>
              <Field label="对象 / 事项" htmlFor="offline-subject" className="sm:col-span-2">
                <Input
                  id="offline-subject"
                  data-testid="offline-subject-input"
                  value={createDraft.subject}
                  placeholder="例如：FG1023 张三 · 12-08 上班打卡"
                  onChange={(event) => updateCreateDraft("subject", event.target.value)}
                />
              </Field>
              <Field label="缺口原因" htmlFor="offline-reason" className="sm:col-span-2">
                <Input
                  id="offline-reason"
                  data-testid="offline-reason-input"
                  value={createDraft.reason}
                  placeholder="例如：车间断网，打卡机离线"
                  onChange={(event) => updateCreateDraft("reason", event.target.value)}
                />
              </Field>
              <Field
                label="原始凭证"
                htmlFor="offline-proof"
                className="sm:col-span-2"
                hint={
                  selectedCreateRule === undefined
                    ? "选填，可稍后在「提交复核」时补充。"
                    : `本次必填凭证：${selectedCreateRule.requiredProof}；可先创建记录，再在「提交复核」时补充凭证说明。`
                }
              >
                <Textarea
                  id="offline-proof"
                  data-testid="offline-proof-input"
                  rows={2}
                  value={createDraft.proof}
                  placeholder="例如：车间签到表照片 1 张"
                  onChange={(event) => updateCreateDraft("proof", event.target.value)}
                />
              </Field>
              <Field label="经办人" htmlFor="offline-owner" hint="选填，留空默认当前登录人。">
                <Input
                  id="offline-owner"
                  data-testid="offline-owner-input"
                  value={createDraft.owner}
                  placeholder="例如：人事专员"
                  onChange={(event) => updateCreateDraft("owner", event.target.value)}
                />
              </Field>
            </div>
            {createError === undefined ? null : (
              <Alert tone="error" data-testid="offline-form-error">
                {createError}
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeCreate}
                disabled={createMutation.isPending}
              >
                取消
              </Button>
              <Button type="submit" data-testid="offline-submit-record" disabled={createMutation.isPending}>
                {createMutation.isPending ? (
                  <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                ) : null}
                {createMutation.isPending ? "创建中…" : "创建补录记录"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={submitDraft !== undefined}
        onOpenChange={(open) => {
          if (!open) closeSubmit()
        }}
      >
        <DialogContent
          data-testid="offline-submit-dialog"
          className="max-h-[88vh] w-[calc(100vw-2rem)] max-w-lg overflow-y-auto"
        >
          {submitDraft === undefined ? null : (
            <form className="flex flex-col gap-4" onSubmit={(event) => void handleSubmitProof(event)}>
              <DialogHeader>
                <DialogTitle>提交复核 · {submitDraft.record.docNo}</DialogTitle>
                <DialogDescription>
                  补录记录进入复核流，须填写对应原始凭证说明；由 {reviewerFor(rules, submitDraft.record.dept)} 复核，未附凭证的补录不能通过复核。
                </DialogDescription>
              </DialogHeader>

              <div className="rounded-lg border border-border bg-muted/30 px-3.5 py-3">
                <p className="text-sm font-medium text-foreground">{submitDraft.record.subject}</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  部门：{submitDraft.record.dept} · 发生时间：{submitDraft.record.occurredLabel} · 经办人：
                  {submitDraft.record.owner}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  缺口原因：{submitDraft.record.reason}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  {submitDraft.record.proof.length > 0
                    ? `当前凭证：${submitDraft.record.proof}`
                    : "当前尚未填写凭证说明"}
                </p>
              </div>

              <Field
                label="凭证说明"
                htmlFor="offline-submit-proof"
                hint="填写上传的原始凭证名称或说明，例如：车间签到表照片 1 张。"
              >
                <Textarea
                  id="offline-submit-proof"
                  data-testid="offline-submit-proof-input"
                  rows={3}
                  value={submitDraft.proof}
                  placeholder="例如：车间签到表照片 1 张"
                  onChange={(event) => {
                    const value = event.target.value
                    setSubmitDraft((prev) => (prev === undefined ? prev : { ...prev, proof: value }))
                    setSubmitError(undefined)
                  }}
                />
              </Field>

              {submitError === undefined ? null : (
                <Alert tone="error" data-testid="offline-submit-error">
                  {submitError}
                </Alert>
              )}

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeSubmit}
                  disabled={submitMutation.isPending}
                >
                  取消
                </Button>
                <Button type="submit" data-testid="offline-submit-confirm" disabled={submitMutation.isPending}>
                  {submitMutation.isPending ? (
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                  ) : null}
                  {submitMutation.isPending ? "提交中…" : "提交复核"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
