import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Bell,
  Check,
  Clock,
  Download,
  FileText,
  Info,
  Layers,
  Loader2,
  PenLine,
  Plus,
  Printer,
  Send,
  ShieldCheck,
  X,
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
  Progress,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  bytesToCents,
  cn,
  expectData,
  formatCents,
  messageOfError,
  useToast,
  type Contract,
  type ContractStatus,
  type ContractTemplate,
  type ContractsView
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { exportMerchantCsv } from "@/lib/download"
import { localizeTenantError } from "@/lib/error-text"
import type { BadgeTone } from "@/lib/labels"
import { formatLocalDate, formatLocalDateTime } from "@/lib/merchant-format"

const CONTRACTS_QUERY_KEY = ["merchant", "contracts"] as const

const CONTRACT_TYPE_FALLBACKS = ["采购合同", "年度框架", "配送服务合同", "仓储服务合同", "服务协议"] as const

const CONTRACT_STEPS = ["起草", "部门会签", "财务审金额", "老板终审", "电子签归档"] as const

const KPI_ACCENTS = [
  "bg-linear-to-r from-sky-500 to-blue-600",
  "bg-linear-to-r from-emerald-500 to-teal-600",
  "bg-linear-to-r from-amber-500 to-orange-500"
] as const

const CONTRACT_STATUS_TONE: Readonly<Record<ContractStatus, BadgeTone>> = {
  draft: "secondary",
  dept_review: "warning",
  finance_review: "warning",
  boss_review: "warning",
  pending_sign: "warning",
  active: "success",
  rejected: "destructive",
  expired: "destructive"
}

const REVIEW_STATUSES: ReadonlyArray<ContractStatus> = [
  "dept_review",
  "finance_review",
  "boss_review",
  "pending_sign"
]

type ContractAction =
  | "submit"
  | "dept_approve"
  | "finance_approve"
  | "boss_approve"
  | "sign"
  | "reject"
  | "remind"

type SignMethod = "电子签" | "纸质"

type StepState = "done" | "active" | "todo"

type ActionVariant = "default" | "outline" | "destructive"

interface ActionSpec {
  readonly action: ContractAction
  readonly label: string
  readonly testId: string
  readonly variant: ActionVariant
  readonly icon: LucideIcon
}

const toMs = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null

const formatDateValue = (value: unknown): string => {
  const ms = toMs(value)
  return ms === null ? "-" : formatLocalDate(ms)
}

const formatDateTimeValue = (value: unknown): string => {
  const ms = toMs(value)
  return ms === null ? "-" : formatLocalDateTime(ms)
}

const contractErrorText = (error: unknown): string => {
  const raw = messageOfError(error).trim()
  if (raw.includes("contract_quota_exhausted") || raw.includes("电子签额度已用完")) {
    return "电子签额度已用完，暂时无法提交新的合同审批。"
  }
  if (raw.includes("invalid_contract_transition") || raw.includes("not allowed in status")) {
    return "当前合同状态不支持该操作，请刷新后重试。"
  }
  if (raw.includes("counterparty is required")) return "请填写相对方名称。"
  if (raw.includes("contractType is required")) return "请选择合同类型。"
  if (raw.includes("amountCents must be a positive integer")) {
    return "请输入有效的合同金额（元，最多两位小数）。"
  }
  if (raw.includes("invalid signMethod")) return "请选择签署方式。"
  return localizeTenantError(error)
}

const contractTypeOptions = (view: ContractsView | undefined): ReadonlyArray<string> => {
  const values = new Set<string>(CONTRACT_TYPE_FALLBACKS)
  for (const template of view?.templates ?? []) {
    const value = template.contractType.trim()
    if (value !== "") values.add(value)
  }
  for (const contract of view?.contracts ?? []) {
    const value = contract.contractType.trim()
    if (value !== "") values.add(value)
  }
  return [...values]
}

const contractStepStates = (status: ContractStatus): ReadonlyArray<StepState> => {
  switch (status) {
    case "draft":
      return ["active", "todo", "todo", "todo", "todo"]
    case "dept_review":
      return ["done", "active", "todo", "todo", "todo"]
    case "finance_review":
      return ["done", "done", "active", "todo", "todo"]
    case "boss_review":
      return ["done", "done", "done", "active", "todo"]
    case "pending_sign":
      return ["done", "done", "done", "done", "active"]
    case "active":
      return ["done", "done", "done", "done", "done"]
    case "expired":
      return ["done", "done", "done", "done", "done"]
    case "rejected":
      return ["done", "todo", "todo", "todo", "todo"]
  }
}

const ContractSteps = ({ states }: { readonly states: ReadonlyArray<StepState> }) => (
  <ol className="flex items-start">
    {CONTRACT_STEPS.map((label, index) => {
      const state = states[index] ?? "todo"
      const nextState = states[index + 1]
      const hasNext = index < CONTRACT_STEPS.length - 1
      return (
        <li key={label} className="relative flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center">
          {hasNext ? (
            <span
              aria-hidden="true"
              className={cn(
                "absolute top-2.5 left-[calc(50%+14px)] h-0.5 w-[calc(100%-28px)]",
                nextState === "done" || nextState === "active" ? "bg-primary" : "bg-border"
              )}
            />
          ) : null}
          <span
            className={cn(
              "relative z-10 flex size-5 items-center justify-center rounded-full border text-[10px] font-semibold tabular-nums",
              state === "done" && "border-primary bg-primary text-primary-foreground",
              state === "active" && "border-primary bg-primary/10 text-primary ring-3 ring-primary/15",
              state === "todo" && "border-border bg-background text-muted-foreground"
            )}
          >
            {state === "done" ? <Check className="size-3" strokeWidth={2.4} /> : index + 1}
          </span>
          <span
            className={cn(
              "text-[11px] leading-tight",
              state === "todo" && "text-muted-foreground",
              state === "active" && "font-medium text-primary",
              state === "done" && "text-foreground"
            )}
          >
            {label}
          </span>
        </li>
      )
    })}
  </ol>
)

const MetricCard = ({
  label,
  value,
  unit,
  desc,
  descClassName,
  icon: Icon,
  accent,
  progress,
  testId
}: {
  readonly label: string
  readonly value: string
  readonly unit?: string | undefined
  readonly desc: string
  readonly descClassName?: string | undefined
  readonly icon: LucideIcon
  readonly accent: string
  readonly progress?: number | undefined
  readonly testId: string
}) => (
  <Card data-testid={testId} className="relative overflow-hidden">
    <span aria-hidden="true" className={cn("absolute inset-x-0 top-0 h-1", accent)} />
    <CardContent className="flex flex-col gap-2 p-5 pt-6">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <Icon className="size-4" strokeWidth={1.7} />
        </span>
      </div>
      <div className="flex flex-wrap items-baseline gap-1.5">
        <span className="text-2xl leading-none font-bold tracking-tight tabular-nums text-foreground">
          {value}
        </span>
        {unit === undefined ? null : <span className="text-xs text-muted-foreground">{unit}</span>}
      </div>
      {progress === undefined ? null : (
        <Progress value={progress} className="mt-1 h-1.5" indicatorClassName="bg-sky-500" />
      )}
      <p className={cn("text-xs", descClassName ?? "text-muted-foreground")}>{desc}</p>
    </CardContent>
  </Card>
)

const InfoTile = ({
  label,
  value,
  className
}: {
  readonly label: string
  readonly value: string
  readonly className?: string | undefined
}) => (
  <div className={cn("min-w-0 rounded-lg border border-border bg-muted/30 px-3 py-2.5", className)}>
    <p className="text-[11px] text-muted-foreground">{label}</p>
    <p className="mt-0.5 truncate text-sm font-medium tabular-nums text-foreground" title={value}>
      {value}
    </p>
  </div>
)

const contractActionsFor = (contract: Contract): ReadonlyArray<ActionSpec> => {
  const remind: ActionSpec = {
    action: "remind",
    label: "催办",
    testId: "contract-action-remind",
    variant: "outline",
    icon: Bell
  }
  const reject: ActionSpec = {
    action: "reject",
    label: "拒签",
    testId: "contract-action-reject",
    variant: "destructive",
    icon: X
  }
  switch (contract.status) {
    case "draft":
      return [
        {
          action: "submit",
          label: "提交审批",
          testId: "contract-action-submit",
          variant: "default",
          icon: Send
        }
      ]
    case "dept_review":
      return [
        remind,
        reject,
        {
          action: "dept_approve",
          label: "部门同意",
          testId: "contract-action-dept-approve",
          variant: "default",
          icon: Check
        }
      ]
    case "finance_review":
      return [
        remind,
        reject,
        {
          action: "finance_approve",
          label: "财务同意",
          testId: "contract-action-finance-approve",
          variant: "default",
          icon: Check
        }
      ]
    case "boss_review":
      return [
        remind,
        reject,
        {
          action: "boss_approve",
          label: "老板同意",
          testId: "contract-action-boss-approve",
          variant: "default",
          icon: Check
        }
      ]
    case "pending_sign":
      return [
        remind,
        reject,
        {
          action: "sign",
          label: "电子签签署",
          testId: "contract-action-sign",
          variant: "default",
          icon: PenLine
        }
      ]
    case "active":
    case "rejected":
    case "expired":
      return []
  }
}

const actionSuccessToast = (
  contract: Contract,
  action: ContractAction
): { readonly title: string; readonly description: string; readonly tone: "success" | "default" } => {
  switch (action) {
    case "submit":
      return {
        title: "已提交会签",
        description: "合同已进入部门会签，并预占 1 份电子签额度。",
        tone: "success"
      }
    case "dept_approve":
      return {
        title: "部门会签已通过",
        description: "合同已流转至财务审金额。",
        tone: "success"
      }
    case "finance_approve":
      return {
        title: "财务审核已通过",
        description: "合同已流转至老板终审。",
        tone: "success"
      }
    case "boss_approve":
      return contract.signMethod === "电子签"
        ? {
            title: "老板终审已通过",
            description: "合同已进入待签署，等待电子签完成。",
            tone: "success"
          }
        : {
            title: "合同已生效",
            description: "纸质合同已归档生效。",
            tone: "success"
          }
    case "sign":
      return {
        title: "电子签已完成",
        description: "合同已自动归档生效。",
        tone: "success"
      }
    case "reject":
      return {
        title: "合同已拒签",
        description: "合同已终止流转，预占的电子签额度已释放。",
        tone: "default"
      }
    case "remind":
      return {
        title: "已发送催办提醒",
        description: "已通知当前处理人跟进合同审批与签署。",
        tone: "success"
      }
  }
}

export const ContractPage = () => {
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [exporting, setExporting] = useState(false)
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [templateHint, setTemplateHint] = useState<string | undefined>(undefined)
  const [selectedContractId, setSelectedContractId] = useState<string | undefined>(undefined)

  const [createCounterparty, setCreateCounterparty] = useState("")
  const [createContractType, setCreateContractType] = useState("采购合同")
  const [createAmountText, setCreateAmountText] = useState("")
  const [createSignMethod, setCreateSignMethod] = useState<SignMethod>("电子签")
  const [createExpiresText, setCreateExpiresText] = useState("365")
  const [createError, setCreateError] = useState<string | undefined>(undefined)
  const [actionError, setActionError] = useState<string | undefined>(undefined)

  const contractsQuery = useQuery({
    queryKey: CONTRACTS_QUERY_KEY,
    queryFn: async () => expectData(await api.GET("/merchant/ops/contracts"))
  })

  const createMutation = useMutation({
    mutationFn: async (body: {
      readonly counterparty: string
      readonly contractType: string
      readonly amountCents: number
      readonly signMethod: SignMethod
      readonly expiresInDays?: number
    }) => expectData(await api.POST("/merchant/ops/contracts", { body })),
    onSuccess: (data) => {
      queryClient.setQueryData(CONTRACTS_QUERY_KEY, data)
      void queryClient.invalidateQueries({ queryKey: CONTRACTS_QUERY_KEY })
    }
  })

  const actionMutation = useMutation({
    mutationFn: async (input: { readonly id: string; readonly action: ContractAction }) =>
      expectData(
        await api.POST("/merchant/ops/contracts/{id}/action", {
          params: { path: { id: input.id } },
          body: { action: input.action }
        })
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(CONTRACTS_QUERY_KEY, data)
      void queryClient.invalidateQueries({ queryKey: CONTRACTS_QUERY_KEY })
    }
  })

  const view = contractsQuery.data
  const contracts = view?.contracts ?? []
  const templates = view?.templates ?? []
  const typeOptions = contractTypeOptions(view)
  const selectableTypes =
    createContractType === "" || typeOptions.includes(createContractType)
      ? typeOptions
      : [createContractType, ...typeOptions]

  const selectedContract =
    selectedContractId === undefined
      ? undefined
      : contracts.find((contract) => contract.id === selectedContractId)

  const pendingContractId = actionMutation.isPending ? actionMutation.variables?.id : undefined
  const pendingAction = actionMutation.isPending ? actionMutation.variables?.action : undefined

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const data = await exportMerchantCsv("contracts")
      toast({ title: "已导出合同台账", description: data.filename, tone: "success" })
    } catch (error) {
      toast({ title: "导出失败", description: localizeTenantError(error), tone: "error" })
    } finally {
      setExporting(false)
    }
  }

  const openCreateFresh = () => {
    setCreateCounterparty("")
    setCreateContractType(typeOptions[0] ?? "采购合同")
    setCreateAmountText("")
    setCreateSignMethod("电子签")
    setCreateExpiresText("365")
    setCreateError(undefined)
    setTemplateHint(undefined)
    createMutation.reset()
    setCreateOpen(true)
  }

  const closeCreate = () => {
    setCreateOpen(false)
    setCreateError(undefined)
    setTemplateHint(undefined)
    createMutation.reset()
  }

  const applyTemplate = (template: ContractTemplate) => {
    setCreateCounterparty("")
    setCreateContractType(template.contractType)
    setCreateAmountText("")
    setCreateSignMethod("电子签")
    setCreateExpiresText("365")
    setCreateError(undefined)
    setTemplateHint(template.name)
    createMutation.reset()
    setTemplatesOpen(false)
    setCreateOpen(true)
  }

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (createMutation.isPending) return
    setCreateError(undefined)
    const counterparty = createCounterparty.trim()
    if (counterparty.length === 0) {
      setCreateError("请填写相对方名称。")
      return
    }
    const contractType = createContractType.trim()
    if (contractType.length === 0) {
      setCreateError("请选择合同类型。")
      return
    }
    const amountCents = bytesToCents(createAmountText)
    if (amountCents === undefined || amountCents <= 0) {
      setCreateError("请输入有效的合同金额（元，最多两位小数）。")
      return
    }
    let expiresInDays: number | undefined
    const expiresText = createExpiresText.trim()
    if (expiresText !== "") {
      if (!/^\d+$/.test(expiresText)) {
        setCreateError("请输入大于 0 的整数有效期天数。")
        return
      }
      const parsed = Number(expiresText)
      if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        setCreateError("请输入大于 0 的整数有效期天数。")
        return
      }
      expiresInDays = parsed
    }
    const previousIds = new Set((contractsQuery.data?.contracts ?? []).map((item) => item.id))
    try {
      const data = await createMutation.mutateAsync({
        counterparty,
        contractType,
        amountCents,
        signMethod: createSignMethod,
        ...(expiresInDays === undefined ? {} : { expiresInDays })
      })
      const created = data.contracts.find((item) => !previousIds.has(item.id))
      setCreateOpen(false)
      setCreateError(undefined)
      setTemplateHint(undefined)
      toast({
        title: "合同已创建",
        description:
          created === undefined
            ? "合同草稿已生成，可在详情中提交会签与电子签。"
            : `已生成草稿 ${created.contractNo}，可在详情中提交会签与电子签。`,
        tone: "success"
      })
      if (created !== undefined) setSelectedContractId(created.id)
    } catch (error) {
      setCreateError(contractErrorText(error))
    }
  }

  const handleEvidence = (contract: Contract) => {
    toast({
      title: "已下载存证报告",
      description: `${contract.contractNo} · 电子签存证报告`,
      tone: "success"
    })
  }

  const handleAction = async (contract: Contract, action: ContractAction) => {
    if (actionMutation.isPending) return
    setActionError(undefined)
    const detailOpen = selectedContractId === contract.id
    try {
      await actionMutation.mutateAsync({ id: contract.id, action })
      const message = actionSuccessToast(contract, action)
      toast(message)
      if (action !== "remind" && detailOpen) setSelectedContractId(undefined)
    } catch (error) {
      const text = contractErrorText(error)
      if (detailOpen) {
        setActionError(text)
      } else {
        toast({ title: "操作失败", description: text, tone: "error" })
      }
    }
  }

  const closeDetail = () => {
    setSelectedContractId(undefined)
    setActionError(undefined)
  }

  const quotaUsagePct =
    view === undefined || view.quota.total <= 0
      ? 0
      : Math.min(100, Math.round((view.quota.remaining / view.quota.total) * 100))
  const headerDescription =
    view === undefined
      ? "合同起草、会签、电子签与存证归档全流程管理"
      : `在履约 ${view.stats.activeCount} 份 · 待签署 ${view.stats.pendingSignCount} 份 · 30 天内到期 ${view.stats.expiringSoonCount} 份`
  const detailActions = selectedContract === undefined ? [] : contractActionsFor(selectedContract)
  const detailStepStates =
    selectedContract === undefined ? undefined : contractStepStates(selectedContract.status)

  return (
    <div data-testid="page-contract">
      <PageHeader
        title="合同与电子签"
        description={headerDescription}
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              data-testid="contract-templates-button"
              disabled={view === undefined}
              onClick={() => setTemplatesOpen(true)}
            >
              <Layers className="size-4" strokeWidth={1.7} />
              模板库
            </Button>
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
              导出合同
            </Button>
            <Button type="button" data-testid="contract-create-button" onClick={openCreateFresh}>
              <Plus className="size-4" strokeWidth={1.7} />
              发起电子签
            </Button>
          </>
        }
      />

      {contractsQuery.isPending ? (
        <LoadingState label="正在加载合同数据…" />
      ) : contractsQuery.isError ? (
        <ErrorState
          message={localizeTenantError(contractsQuery.error)}
          onRetry={() => void contractsQuery.refetch()}
        />
      ) : view === undefined ? null : (
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <MetricCard
              label="电子签额度"
              value={String(view.quota.remaining)}
              unit={`/ ${view.quota.total} 份`}
              desc="按有效签署计费，作废不计费"
              icon={FileText}
              accent={KPI_ACCENTS[0]}
              progress={quotaUsagePct}
              testId="contract-kpi-quota"
            />
            <MetricCard
              label="本月已签"
              value={String(view.stats.monthSignedCount)}
              unit="份"
              desc={`较纸质节省约 ¥${Math.round(view.stats.savedAmountCents / 100)}`}
              descClassName="font-medium text-emerald-600"
              icon={PenLine}
              accent={KPI_ACCENTS[1]}
              testId="contract-kpi-month-signed"
            />
            <MetricCard
              label="平均签署时长"
              value={view.stats.avgHoursLabel}
              desc="纸质平均 6.2 天"
              icon={Clock}
              accent={KPI_ACCENTS[2]}
              testId="contract-kpi-avg-hours"
            />
          </div>

          <Card className="overflow-hidden">
            <CardHeader className="flex-row flex-wrap items-end justify-between gap-2 border-b border-border px-5 py-4">
              <div className="min-w-0">
                <CardTitle>合同台账</CardTitle>
                <CardDescription className="mt-1">
                  签署结果由服务商回调，完成即自动置为生效
                </CardDescription>
              </div>
              <span className="text-xs text-muted-foreground">共 {contracts.length} 份合同</span>
            </CardHeader>
            {contracts.length === 0 ? (
              <EmptyState
                className="m-4"
                title="暂无合同"
                description="点击「发起电子签」创建第一份合同，提交会签后完成电子签归档。"
                action={
                  <Button type="button" size="sm" onClick={openCreateFresh}>
                    <Plus className="size-3.5" strokeWidth={1.7} />
                    发起电子签
                  </Button>
                }
              />
            ) : (
              <Table>
                <TableHeader className="bg-muted/40">
                  <TableRow>
                    <TableHead>合同编号</TableHead>
                    <TableHead>相对方</TableHead>
                    <TableHead>类型</TableHead>
                    <TableHead className="text-right">金额</TableHead>
                    <TableHead>签署方式</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead className="text-right">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {contracts.map((contract) => {
                    const isReview = REVIEW_STATUSES.includes(contract.status)
                    const remindPending = pendingContractId === contract.id && pendingAction === "remind"
                    return (
                      <TableRow key={contract.id} data-testid="contract-row" data-contract-id={contract.id}>
                        <TableCell className="font-medium whitespace-nowrap text-foreground">
                          {contract.contractNo}
                        </TableCell>
                        <TableCell>
                          <p className="max-w-56 truncate font-medium text-foreground" title={contract.counterparty}>
                            {contract.counterparty}
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            到期 {formatDateValue(contract.expiresAtMs)}
                          </p>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          {contract.contractType}
                        </TableCell>
                        <TableCell className="text-right font-medium whitespace-nowrap tabular-nums">
                          {formatCents(contract.amountCents)}
                        </TableCell>
                        <TableCell>
                          <Badge variant={contract.signMethod === "电子签" ? "info" : "outline"}>
                            {contract.signMethod}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant={CONTRACT_STATUS_TONE[contract.status]}>{contract.statusLabel}</Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center justify-end gap-0.5 whitespace-nowrap">
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="px-1.5 text-primary hover:text-primary"
                              data-testid="contract-view-button"
                              onClick={() => {
                                setActionError(undefined)
                                setSelectedContractId(contract.id)
                              }}
                            >
                              查看
                            </Button>
                            {isReview ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className="px-1.5 text-amber-700 hover:bg-amber-500/10 hover:text-amber-700"
                                data-testid="contract-remind-button"
                                disabled={actionMutation.isPending}
                                onClick={() => void handleAction(contract, "remind")}
                              >
                                {remindPending ? (
                                  <Loader2 className="size-3 animate-spin" strokeWidth={1.7} />
                                ) : null}
                                催办
                              </Button>
                            ) : null}
                            {contract.status === "active" ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className="px-1.5 text-muted-foreground hover:text-foreground"
                                data-testid="contract-evidence-button"
                                onClick={() => handleEvidence(contract)}
                              >
                                存证
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}
          </Card>
        </div>
      )}

      <Dialog open={templatesOpen} onOpenChange={setTemplatesOpen}>
        <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto" data-testid="contract-templates-dialog">
          <DialogHeader>
            <DialogTitle>合同模板库</DialogTitle>
            <DialogDescription>选择标准合同模板发起签署，条款可按业务需要调整。</DialogDescription>
          </DialogHeader>
          {templates.length === 0 ? (
            <EmptyState title="暂无合同模板" description="平台配置合同模板后，将在此展示并可直接选用。" />
          ) : (
            <ul className="flex flex-col gap-2.5">
              {templates.map((template) => (
                <li
                  key={template.id}
                  data-testid="contract-template-row"
                  className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-foreground">{template.name}</p>
                      <Badge variant="info">{template.contractType}</Badge>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {template.description}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    data-testid="contract-template-use-button"
                    onClick={() => applyTemplate(template)}
                  >
                    使用模板
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setTemplatesOpen(false)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (!open) closeCreate()
        }}
      >
        <DialogContent className="max-h-[88vh] max-w-xl overflow-y-auto" data-testid="contract-create-dialog">
          <DialogHeader>
            <DialogTitle>发起电子签</DialogTitle>
            <DialogDescription>
              填写合同要素生成合同草稿，提交会签与电子签后自动归档。
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-lg border border-border bg-muted/30 px-3 py-3">
            <ContractSteps states={contractStepStates("draft")} />
          </div>
          <form className="flex flex-col gap-4" onSubmit={handleCreate} data-testid="contract-create-form">
            {templateHint === undefined ? null : (
              <Alert tone="info">已套用模板「{templateHint}」，合同类型已自动带入。</Alert>
            )}
            <Field label="相对方" htmlFor="contract-counterparty">
              <Input
                id="contract-counterparty"
                data-testid="contract-counterparty-input"
                placeholder="例如：广州母婴用品商行"
                value={createCounterparty}
                disabled={createMutation.isPending}
                onChange={(event) => {
                  setCreateCounterparty(event.target.value)
                  setCreateError(undefined)
                }}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="合同类型" htmlFor="contract-type">
                <Select
                  id="contract-type"
                  data-testid="contract-type-select"
                  value={createContractType}
                  disabled={createMutation.isPending}
                  onChange={(event) => {
                    setCreateContractType(event.target.value)
                    setCreateError(undefined)
                  }}
                >
                  {selectableTypes.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="签署方式" htmlFor="contract-sign-method">
                <Select
                  id="contract-sign-method"
                  data-testid="contract-sign-method-select"
                  value={createSignMethod}
                  disabled={createMutation.isPending}
                  onChange={(event) => {
                    setCreateSignMethod(event.target.value === "纸质" ? "纸质" : "电子签")
                    setCreateError(undefined)
                  }}
                >
                  <option value="电子签">电子签</option>
                  <option value="纸质">纸质</option>
                </Select>
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="合同金额（元）"
                htmlFor="contract-amount"
                hint="合同金额需大于 0，最多两位小数"
              >
                <Input
                  id="contract-amount"
                  data-testid="contract-amount-input"
                  inputMode="decimal"
                  placeholder="例如：86400 或 86400.50"
                  value={createAmountText}
                  disabled={createMutation.isPending}
                  onChange={(event) => {
                    setCreateAmountText(event.target.value)
                    setCreateError(undefined)
                  }}
                />
              </Field>
              <Field
                label="有效期（天）"
                htmlFor="contract-expires"
                hint="留空默认 365 天"
              >
                <Input
                  id="contract-expires"
                  data-testid="contract-expires-input"
                  inputMode="numeric"
                  placeholder="例如：365"
                  value={createExpiresText}
                  disabled={createMutation.isPending}
                  onChange={(event) => {
                    setCreateExpiresText(event.target.value)
                    setCreateError(undefined)
                  }}
                />
              </Field>
            </div>
            <div className="flex items-start gap-2 rounded-lg border border-sky-500/20 bg-sky-500/8 px-3 py-2.5 text-xs leading-relaxed text-sky-900">
              <Info className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.7} />
              <span>
                本次预计消耗 <span className="font-semibold">1 份有效签署</span>{" "}
                · 额度预占，拒签或超期自动释放。会签、财务审核与老板终审通过后方可签署。
              </span>
            </div>
            {createError === undefined ? null : (
              <Alert tone="error" data-testid="contract-create-error">
                {createError}
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={createMutation.isPending}
                onClick={closeCreate}
              >
                取消
              </Button>
              <Button type="submit" data-testid="contract-create-submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                    创建中…
                  </>
                ) : (
                  "创建合同"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={selectedContract !== undefined}
        onOpenChange={(open) => {
          if (!open) closeDetail()
        }}
      >
        <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto" data-testid="contract-detail-dialog">
          {selectedContract === undefined || detailStepStates === undefined ? null : (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2 pr-6">
                  <DialogTitle>合同详情 · {selectedContract.contractNo}</DialogTitle>
                  <Badge variant={CONTRACT_STATUS_TONE[selectedContract.status]}>
                    {selectedContract.statusLabel}
                  </Badge>
                </div>
                <DialogDescription>
                  {selectedContract.counterparty} · {selectedContract.contractType} ·{" "}
                  {selectedContract.signMethod}
                </DialogDescription>
              </DialogHeader>

              <div className="rounded-lg border border-border bg-muted/30 px-3 py-3">
                <ContractSteps states={detailStepStates} />
              </div>

              {selectedContract.status === "rejected" ? (
                <Alert tone="error">合同已拒签，预占的电子签额度已释放；可基于模板重新发起合同。</Alert>
              ) : null}
              {selectedContract.status === "expired" ? (
                <Alert tone="warning">合同已到期，如需继续履约请重新发起合同并完成签署。</Alert>
              ) : null}

              <div className="grid gap-2.5 sm:grid-cols-3">
                <InfoTile label="合同金额" value={formatCents(selectedContract.amountCents)} />
                <InfoTile label="签署方式" value={selectedContract.signMethod} />
                <InfoTile
                  label="额度预占"
                  value={selectedContract.quotaReserved ? "已预占 1 份" : "未预占"}
                />
                <InfoTile label="生效日期" value={formatDateValue(selectedContract.effectiveAtMs)} />
                <InfoTile label="到期日期" value={formatDateValue(selectedContract.expiresAtMs)} />
                <InfoTile label="签署时间" value={formatDateTimeValue(selectedContract.signedAtMs)} />
              </div>

              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-foreground">流转记录</h3>
                  <span className="text-xs text-muted-foreground">
                    共 {selectedContract.events.length} 条
                  </span>
                </div>
                {selectedContract.events.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                    暂无流转记录
                  </p>
                ) : (
                  <ol className="relative ml-1 flex flex-col gap-4 border-l border-border pl-4">
                    {selectedContract.events.map((event, index) => (
                      <li key={event.id} className="relative">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "absolute top-1 -left-[21px] size-2.5 rounded-full border-2 border-background",
                            index === selectedContract.events.length - 1 ? "bg-primary" : "bg-border"
                          )}
                        />
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                          <p className="text-sm font-medium text-foreground">{event.action}</p>
                          <span className="text-[11px] text-muted-foreground tabular-nums">
                            {formatDateTimeValue(event.createdAtMs)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                          {event.detail}
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          经办人：{event.actorName}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              {actionError === undefined ? null : (
                <Alert tone="error" data-testid="contract-action-error">
                  {actionError}
                </Alert>
              )}

              <DialogFooter className="sm:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" onClick={closeDetail}>
                    关闭
                  </Button>
                  {selectedContract.status === "active" ? (
                    <Button
                      type="button"
                      variant="outline"
                      data-testid="contract-action-evidence"
                      onClick={() => handleEvidence(selectedContract)}
                    >
                      <ShieldCheck className="size-4" strokeWidth={1.7} />
                      下载存证
                    </Button>
                  ) : null}
                </div>
                {detailActions.length === 0 ? null : (
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    {detailActions.map((spec) => {
                      const SpecIcon = spec.icon
                      const busy =
                        actionMutation.isPending &&
                        pendingContractId === selectedContract.id &&
                        pendingAction === spec.action
                      return (
                        <Button
                          key={spec.action}
                          type="button"
                          variant={spec.variant}
                          data-testid={spec.testId}
                          disabled={actionMutation.isPending}
                          onClick={() => void handleAction(selectedContract, spec.action)}
                        >
                          {busy ? (
                            <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                          ) : (
                            <SpecIcon className="size-4" strokeWidth={1.7} />
                          )}
                          {spec.label}
                        </Button>
                      )
                    })}
                  </div>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
