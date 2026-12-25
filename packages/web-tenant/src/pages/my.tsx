import { useState, type FormEvent, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { Loader2, Pencil, Printer } from "lucide-react"
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
  Textarea,
  expectData,
  formatCents,
  useToast,
  type MyCenterView,
  type MyPayslip,
  type MyRequest
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { localizeTenantError } from "@/lib/error-text"
import type { BadgeTone } from "@/lib/labels"
import { formatLocalDateTime, initialsOf, yuanToCents } from "@/lib/merchant-format"

const MY_QUERY_KEY = ["merchant", "my"] as const

const REQUEST_TYPE_OPTIONS = ["请假", "加班", "补卡", "年假 / 调休"] as const

const REQUEST_ACTIONS: ReadonlyArray<{ readonly type: string; readonly label: string; readonly testId: string }> = [
  { type: "请假", label: "请假申请", testId: "request-open-leave" },
  { type: "加班", label: "加班申请", testId: "request-open-overtime" },
  { type: "补卡", label: "补卡申请", testId: "request-open-correction" }
]

interface ProfileDraft {
  readonly name: string
  readonly phone: string
  readonly emergencyContact: string
  readonly bankCard: string
  readonly idDocs: string
}

interface RequestDraft {
  readonly type: string
  readonly period: string
  readonly duration: string
}

interface ExpenseDraft {
  readonly reason: string
  readonly amount: string
}

interface PayslipRow {
  readonly label: string
  readonly value: string
  readonly emphasis?: boolean
  readonly highlight?: boolean
}

const msValue = (value: number | string | null | undefined): number | null => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (value === null || value === undefined) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

const staffStatusTone = (status: string): BadgeTone => {
  if (status === "待审核" || status === "待审批") return "warning"
  if (status === "已通过" || status === "已付款" || status === "已归档") return "success"
  if (status === "已驳回" || status === "已拒绝") return "destructive"
  return "secondary"
}

const missingDocCount = (idDocs: string): number =>
  idDocs
    .split(/[、,，;；]/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && /待补|未上传|未提供|缺失|缺/.test(part)).length

const payslipRows = (payslip: MyPayslip): ReadonlyArray<PayslipRow> => [
  { label: "基本工资", value: formatCents(payslip.baseCents) },
  { label: "计件 / 计时工资", value: formatCents(payslip.pieceCents) },
  { label: "加班费", value: formatCents(payslip.overtimeCents) },
  { label: "岗位 / 餐补", value: formatCents(payslip.allowanceCents) },
  { label: "扣款合计", value: formatCents(payslip.deductionCents) },
  { label: "应发合计", value: formatCents(payslip.grossCents), emphasis: true },
  { label: "实发合计", value: formatCents(payslip.netCents), emphasis: true, highlight: true }
]

const InfoRow = ({
  title,
  detail,
  children
}: {
  readonly title: string
  readonly detail: string
  readonly children: ReactNode
}) => (
  <div className="flex items-center gap-3 border-b border-border py-2.5 last:border-0">
    <div className="min-w-0 flex-1">
      <p className="text-[13px] font-medium text-foreground">{title}</p>
      <p className="mt-0.5 text-xs break-words text-muted-foreground">{detail}</p>
    </div>
    <div className="shrink-0">{children}</div>
  </div>
)

export const MyPage = () => {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [profileDraft, setProfileDraft] = useState<ProfileDraft | undefined>(undefined)
  const [profileError, setProfileError] = useState<string | undefined>(undefined)
  const [requestDraft, setRequestDraft] = useState<RequestDraft | undefined>(undefined)
  const [requestError, setRequestError] = useState<string | undefined>(undefined)
  const [expenseDraft, setExpenseDraft] = useState<ExpenseDraft | undefined>(undefined)
  const [expenseError, setExpenseError] = useState<string | undefined>(undefined)
  const [withdrawTarget, setWithdrawTarget] = useState<MyRequest | undefined>(undefined)
  const [withdrawError, setWithdrawError] = useState<string | undefined>(undefined)
  const [payslipView, setPayslipView] = useState<MyPayslip | undefined>(undefined)

  const myQuery = useQuery({
    queryKey: MY_QUERY_KEY,
    queryFn: async () => expectData(await api.GET("/merchant/ops/my"))
  })

  const storeView = (view: MyCenterView) => {
    queryClient.setQueryData(MY_QUERY_KEY, view)
    void queryClient.invalidateQueries({ queryKey: MY_QUERY_KEY })
  }

  const profileMutation = useMutation({
    mutationFn: async (input: ProfileDraft) =>
      expectData(
        await api.PUT("/merchant/ops/my/profile", {
          body: {
            name: input.name.trim(),
            phone: input.phone.trim(),
            emergencyContact: input.emergencyContact.trim(),
            bankCard: input.bankCard.trim(),
            idDocs: input.idDocs.trim()
          }
        })
      ),
    onSuccess: (view) => {
      storeView(view)
      setProfileDraft(undefined)
      setProfileError(undefined)
      toast({ title: "资料已保存，待人事复核", tone: "success" })
    }
  })

  const requestMutation = useMutation({
    mutationFn: async (input: RequestDraft) =>
      expectData(
        await api.POST("/merchant/ops/my/requests", {
          body: {
            type: input.type.trim(),
            period: input.period.trim(),
            duration: input.duration.trim()
          }
        })
      ),
    onSuccess: (view) => {
      storeView(view)
      setRequestDraft(undefined)
      setRequestError(undefined)
      toast({ title: "已提交，待班组长 / 主管审批", tone: "success" })
    }
  })

  const withdrawMutation = useMutation({
    mutationFn: async (input: { readonly id: string; readonly label: string }) =>
      expectData(
        await api.POST("/merchant/ops/my/requests/{id}/withdraw", {
          params: { path: { id: input.id } }
        })
      ),
    onSuccess: (view, input) => {
      storeView(view)
      setWithdrawTarget(undefined)
      setWithdrawError(undefined)
      toast({ title: "申请已撤回", description: input.label, tone: "success" })
    }
  })

  const expenseMutation = useMutation({
    mutationFn: async (input: { readonly reason: string; readonly amountCents: number }) =>
      expectData(
        await api.POST("/merchant/ops/my/expenses", {
          body: { reason: input.reason, amountCents: input.amountCents }
        })
      ),
    onSuccess: (view) => {
      storeView(view)
      setExpenseDraft(undefined)
      setExpenseError(undefined)
      toast({ title: "报销单已提交，待主管审批 → 财务复核", tone: "success" })
    }
  })

  const view = myQuery.data
  const profile = view?.profile

  const summaryItems =
    view === undefined
      ? []
      : [
          { label: "待办事项", value: String(view.summary.todoCount), desc: "待审批 / 待确认" },
          {
            label: "本月出勤",
            value: `${view.summary.attendanceDays} 天`,
            desc: `加班 ${view.summary.overtimeHours} h`
          },
          {
            label: "本月应发",
            value: formatCents(view.summary.grossCents),
            desc: `实发 ${formatCents(view.summary.netCents)}`
          },
          { label: "处理中申请", value: String(view.summary.pendingCount), desc: "请假 / 报销" }
        ]

  const profileErrorText =
    profileError ?? (profileMutation.isError ? localizeTenantError(profileMutation.error) : undefined)
  const requestErrorText =
    requestError ?? (requestMutation.isError ? localizeTenantError(requestMutation.error) : undefined)
  const withdrawErrorText =
    withdrawError ?? (withdrawMutation.isError ? localizeTenantError(withdrawMutation.error) : undefined)
  const expenseErrorText =
    expenseError ?? (expenseMutation.isError ? localizeTenantError(expenseMutation.error) : undefined)

  const openProfile = () => {
    if (profile === undefined) return
    profileMutation.reset()
    setProfileError(undefined)
    setProfileDraft({
      name: profile.name,
      phone: profile.phone,
      emergencyContact: profile.emergencyContact,
      bankCard: profile.bankCard,
      idDocs: profile.idDocs
    })
  }

  const closeProfile = () => {
    setProfileDraft(undefined)
    setProfileError(undefined)
    profileMutation.reset()
  }

  const updateProfileField = (key: keyof ProfileDraft, value: string) => {
    setProfileDraft((previous) => (previous === undefined ? previous : { ...previous, [key]: value }))
    setProfileError(undefined)
    if (profileMutation.isError) profileMutation.reset()
  }

  const handleProfileSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (profileDraft === undefined || profileMutation.isPending) return
    if (profileDraft.name.trim().length === 0) {
      setProfileError("请填写姓名。")
      return
    }
    if (profileDraft.phone.trim().length === 0) {
      setProfileError("请填写手机号。")
      return
    }
    setProfileError(undefined)
    profileMutation.mutate(profileDraft)
  }

  const openRequest = (type: string) => {
    requestMutation.reset()
    setRequestError(undefined)
    setRequestDraft({ type, period: "", duration: "" })
  }

  const closeRequest = () => {
    setRequestDraft(undefined)
    setRequestError(undefined)
    requestMutation.reset()
  }

  const updateRequestField = (key: keyof RequestDraft, value: string) => {
    setRequestDraft((previous) => (previous === undefined ? previous : { ...previous, [key]: value }))
    setRequestError(undefined)
    if (requestMutation.isError) requestMutation.reset()
  }

  const handleRequestSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (requestDraft === undefined || requestMutation.isPending) return
    if (requestDraft.type.trim().length === 0) {
      setRequestError("请选择申请类型。")
      return
    }
    if (requestDraft.period.trim().length === 0) {
      setRequestError("请填写起止时间。")
      return
    }
    setRequestError(undefined)
    requestMutation.mutate(requestDraft)
  }

  const openWithdraw = (request: MyRequest) => {
    withdrawMutation.reset()
    setWithdrawError(undefined)
    setWithdrawTarget(request)
  }

  const closeWithdraw = () => {
    setWithdrawTarget(undefined)
    setWithdrawError(undefined)
    withdrawMutation.reset()
  }

  const handleWithdrawConfirm = () => {
    if (withdrawTarget === undefined || withdrawMutation.isPending) return
    setWithdrawError(undefined)
    withdrawMutation.mutate({
      id: withdrawTarget.id,
      label: `${withdrawTarget.type} · ${withdrawTarget.period}`
    })
  }

  const openExpense = () => {
    expenseMutation.reset()
    setExpenseError(undefined)
    setExpenseDraft({ reason: "", amount: "" })
  }

  const closeExpense = () => {
    setExpenseDraft(undefined)
    setExpenseError(undefined)
    expenseMutation.reset()
  }

  const updateExpenseField = (key: keyof ExpenseDraft, value: string) => {
    setExpenseDraft((previous) => (previous === undefined ? previous : { ...previous, [key]: value }))
    setExpenseError(undefined)
    if (expenseMutation.isError) expenseMutation.reset()
  }

  const handleExpenseSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (expenseDraft === undefined || expenseMutation.isPending) return
    const reason = expenseDraft.reason.trim()
    if (reason.length === 0) {
      setExpenseError("请填写事由说明。")
      return
    }
    const amountText = expenseDraft.amount.trim()
    const amountCents = yuanToCents(amountText)
    if (
      !/^\d+(\.\d{1,2})?$/.test(amountText) ||
      amountCents === undefined ||
      !Number.isSafeInteger(amountCents) ||
      amountCents <= 0
    ) {
      setExpenseError("请输入大于 0 的有效金额（元，最多两位小数）。")
      return
    }
    setExpenseError(undefined)
    expenseMutation.mutate({ reason, amountCents })
  }

  return (
    <div data-testid="page-my">
      <PageHeader
        title="我的中心"
        description="员工自助：考勤请假、工资报销、个人合同与资料一站办理 · 管理岗位同时保留员工身份与自助入口"
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              data-testid="my-edit-profile"
              disabled={view === undefined}
              onClick={openProfile}
            >
              <Pencil className="size-4" strokeWidth={1.7} />
              编辑资料
            </Button>
            <Button type="button" variant="outline" data-testid="print-page" onClick={() => window.print()}>
              <Printer className="size-4" strokeWidth={1.7} />
              打印
            </Button>
          </>
        }
      />

      {myQuery.isPending ? (
        <LoadingState label="正在加载我的中心…" />
      ) : myQuery.isError ? (
        <ErrorState
          message={localizeTenantError(myQuery.error)}
          onRetry={() => void myQuery.refetch()}
        />
      ) : view === undefined ? null : (
        <>
          <Card className="p-4" data-testid="my-profile-card">
            <div className="flex flex-wrap items-center gap-4">
              <span
                aria-hidden="true"
                className="flex size-[52px] shrink-0 items-center justify-center rounded-xl bg-blue-500/10 text-lg font-bold text-blue-600"
              >
                {initialsOf(view.profile.name)}
              </span>
              <div className="min-w-0 flex-1 basis-60">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="text-[15px] font-bold text-foreground">{view.profile.name}</span>
                  <span className="text-xs text-muted-foreground">
                    · {view.profile.employeeNo} · {view.profile.dept} · {view.profile.position}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {`入职 ${view.profile.joinedAt} · ${view.profile.employmentType} · 资料完整度 ${view.profile.completenessPct}%`}
                </p>
                <Progress
                  value={view.profile.completenessPct}
                  className="mt-2 h-1.5 w-[220px] max-w-full"
                  indicatorClassName="bg-blue-600"
                />
              </div>
              <div className="flex flex-wrap gap-x-7 gap-y-3 sm:ml-auto">
                {summaryItems.map((item) => (
                  <div key={item.label} className="min-w-[4.5rem]">
                    <p className="text-[11.5px] text-muted-foreground">{item.label}</p>
                    <p className="mt-0.5 text-xl leading-tight font-bold tabular-nums text-foreground">
                      {item.value}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">{item.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </Card>

          <div className="mt-3.5 grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
            <Card className="min-w-0 xl:col-start-1 xl:row-start-1">
              <CardHeader className="flex-row items-center gap-2.5">
                <CardTitle>考勤与请假</CardTitle>
                <Button
                  type="button"
                  variant="link"
                  size="xs"
                  className="ml-auto h-auto p-0 text-xs"
                  onClick={() => void navigate({ to: "/collab" })}
                >
                  协作看板 ›
                </Button>
              </CardHeader>
              <CardContent className="px-4 pt-3 pb-4">
                <div className="mb-3 flex flex-wrap gap-2">
                  {REQUEST_ACTIONS.map((action) => (
                    <Button
                      key={action.type}
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid={action.testId}
                      onClick={() => openRequest(action.type)}
                    >
                      {action.label}
                    </Button>
                  ))}
                </div>
                <Table className="text-xs">
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead className="px-1.5">类型</TableHead>
                      <TableHead className="px-1.5">起止时间</TableHead>
                      <TableHead className="px-1.5">时长</TableHead>
                      <TableHead className="px-1.5">状态</TableHead>
                      <TableHead className="px-1.5 text-right">操作</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {view.requests.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="px-1.5 py-6 text-center text-xs text-muted-foreground">
                          暂无申请记录
                        </TableCell>
                      </TableRow>
                    ) : (
                      view.requests.map((request) => (
                        <TableRow key={request.id} data-testid="request-row" data-request-id={request.id}>
                          <TableCell className="px-1.5 font-medium whitespace-nowrap text-foreground">
                            {request.type}
                          </TableCell>
                          <TableCell className="px-1.5">{request.period}</TableCell>
                          <TableCell className="px-1.5">
                            {request.duration.trim().length > 0 ? request.duration : "-"}
                          </TableCell>
                          <TableCell className="px-1.5">
                            <Badge variant={staffStatusTone(request.status)}>{request.status}</Badge>
                          </TableCell>
                          <TableCell className="px-1.5 text-right whitespace-nowrap">
                            {request.status === "待审核" ? (
                              <Button
                                type="button"
                                variant="link"
                                size="xs"
                                data-testid="request-withdraw"
                                className="h-auto p-0 text-xs"
                                onClick={() => openWithdraw(request)}
                              >
                                撤回
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                variant="link"
                                size="xs"
                                data-testid="request-view"
                                className="h-auto p-0 text-xs"
                                onClick={() =>
                                  toast({
                                    title: "查看申请审批进度",
                                    description: `${request.type} · ${request.period}`,
                                    tone: "default"
                                  })
                                }
                              >
                                查看
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card className="min-w-0 xl:col-start-2 xl:row-start-1">
              <CardHeader className="flex-row items-center gap-2.5">
                <CardTitle>我的报销</CardTitle>
                <Button
                  type="button"
                  variant="link"
                  size="xs"
                  className="ml-auto h-auto p-0 text-xs"
                  onClick={() => void navigate({ to: "/ledger" })}
                >
                  台账 ›
                </Button>
              </CardHeader>
              <CardContent className="px-4 pt-3 pb-4">
                <div className="mb-3">
                  <Button type="button" size="sm" data-testid="expense-open" onClick={openExpense}>
                    ＋ 提交报销
                  </Button>
                </div>
                <Table className="text-xs">
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead className="px-1.5">报销单</TableHead>
                      <TableHead className="px-1.5">事由</TableHead>
                      <TableHead className="px-1.5 text-right">金额</TableHead>
                      <TableHead className="px-1.5">状态</TableHead>
                      <TableHead className="px-1.5 text-right">操作</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {view.expenses.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="px-1.5 py-6 text-center text-xs text-muted-foreground">
                          暂无报销记录
                        </TableCell>
                      </TableRow>
                    ) : (
                      view.expenses.map((expense) => (
                        <TableRow key={expense.id} data-testid="expense-row" data-expense-id={expense.id}>
                          <TableCell
                            className="px-1.5 font-medium whitespace-nowrap text-foreground"
                            title={`提交于 ${formatLocalDateTime(msValue(expense.createdAtMs))}`}
                          >
                            {expense.docNo}
                          </TableCell>
                          <TableCell className="px-1.5">{expense.reason}</TableCell>
                          <TableCell className="px-1.5 text-right tabular-nums">
                            {formatCents(expense.amountCents)}
                          </TableCell>
                          <TableCell className="px-1.5">
                            <Badge variant={staffStatusTone(expense.status)}>{expense.status}</Badge>
                          </TableCell>
                          <TableCell className="px-1.5 text-right whitespace-nowrap">
                            <Button
                              type="button"
                              variant="link"
                              size="xs"
                              data-testid="expense-action"
                              className="h-auto p-0 text-xs"
                              onClick={() =>
                                toast({
                                  title: "查看报销进度 / 凭证",
                                  description: `${expense.docNo} · ${expense.reason}`,
                                  tone: "default"
                                })
                              }
                            >
                              {expense.status === "已付款" ? "凭证" : "进度"}
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card className="min-w-0 xl:col-start-1 xl:row-start-2">
              <CardHeader className="flex-row items-center gap-2.5">
                <CardTitle>我的工资</CardTitle>
                <span className="text-xs text-muted-foreground">近 3 月</span>
              </CardHeader>
              <CardContent className="px-4 pt-3 pb-4">
                <Table className="text-xs">
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead className="px-1.5">月份</TableHead>
                      <TableHead className="px-1.5 text-right">基本</TableHead>
                      <TableHead className="px-1.5 text-right">计件</TableHead>
                      <TableHead className="px-1.5 text-right">加班</TableHead>
                      <TableHead className="px-1.5 text-right">补贴</TableHead>
                      <TableHead className="px-1.5 text-right">扣款</TableHead>
                      <TableHead className="px-1.5 text-right">应发</TableHead>
                      <TableHead className="px-1.5 text-right">实发</TableHead>
                      <TableHead className="px-1.5 text-right">工资条</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {view.payslips.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={9} className="px-1.5 py-6 text-center text-xs text-muted-foreground">
                          暂无工资记录
                        </TableCell>
                      </TableRow>
                    ) : (
                      view.payslips.map((payslip) => (
                        <TableRow key={payslip.id} data-testid="payslip-row" data-payslip-id={payslip.id}>
                          <TableCell className="px-1.5 font-medium whitespace-nowrap text-foreground">
                            {payslip.month}
                          </TableCell>
                          <TableCell className="px-1.5 text-right tabular-nums">
                            {formatCents(payslip.baseCents)}
                          </TableCell>
                          <TableCell className="px-1.5 text-right tabular-nums">
                            {formatCents(payslip.pieceCents)}
                          </TableCell>
                          <TableCell className="px-1.5 text-right tabular-nums">
                            {formatCents(payslip.overtimeCents)}
                          </TableCell>
                          <TableCell className="px-1.5 text-right tabular-nums">
                            {formatCents(payslip.allowanceCents)}
                          </TableCell>
                          <TableCell className="px-1.5 text-right tabular-nums">
                            {formatCents(payslip.deductionCents)}
                          </TableCell>
                          <TableCell className="px-1.5 text-right tabular-nums">
                            {formatCents(payslip.grossCents)}
                          </TableCell>
                          <TableCell className="px-1.5 text-right font-semibold tabular-nums text-emerald-700">
                            {formatCents(payslip.netCents)}
                          </TableCell>
                          <TableCell className="px-1.5 text-right">
                            <Button
                              type="button"
                              variant="link"
                              size="xs"
                              data-testid="payslip-open"
                              className="h-auto p-0 text-xs"
                              onClick={() => setPayslipView(payslip)}
                            >
                              明细
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card className="min-w-0 xl:col-start-2 xl:row-start-2">
              <CardHeader>
                <CardTitle>我的合同</CardTitle>
              </CardHeader>
              <CardContent className="pt-3">
                <p className="text-[13.5px] font-semibold text-foreground">{view.contract.title}</p>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{view.contract.term}</p>
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                  <Badge variant={staffStatusTone(view.contract.status)}>{view.contract.status}</Badge>
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    data-testid="contract-download"
                    className="h-auto p-0 text-xs"
                    onClick={() =>
                      toast({
                        title: "下载合同 PDF 与签署存证",
                        description: view.contract.title,
                        tone: "default"
                      })
                    }
                  >
                    {view.contract.note}
                  </Button>
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    data-testid="contract-center-link"
                    className="h-auto p-0 text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => void navigate({ to: "/contract" })}
                  >
                    企业合同中心
                  </Button>
                </div>
                <p className="mt-3 border-t border-border pt-2.5 text-xs leading-relaxed text-muted-foreground">
                  个人可发起补充协议 / 劳务协议签署；待签署合同将在此提醒本人实名确认。
                </p>
              </CardContent>
            </Card>

            <Card className="min-w-0 xl:col-start-2 xl:row-start-3">
              <CardHeader className="flex-row items-center gap-2.5">
                <CardTitle>个人资料</CardTitle>
                <Button
                  type="button"
                  variant="link"
                  size="xs"
                  data-testid="my-profile-complete"
                  className="ml-auto h-auto p-0 text-xs"
                  onClick={openProfile}
                >
                  完善 ›
                </Button>
              </CardHeader>
              <CardContent className="pt-2">
                <div className="flex flex-col">
                  <InfoRow
                    title="手机号 / 紧急联系人"
                    detail={`${view.profile.phone.trim().length > 0 ? view.profile.phone : "未填写"} · ${
                      view.profile.emergencyContact.trim().length > 0 ? view.profile.emergencyContact : "未填写"
                    }`}
                  >
                    {view.profile.phone.trim().length > 0 &&
                    view.profile.emergencyContact.trim().length > 0 ? (
                      <span className="text-xs text-muted-foreground">已填写</span>
                    ) : (
                      <Badge variant="warning">待完善</Badge>
                    )}
                  </InfoRow>
                  <InfoRow
                    title="收款银行卡"
                    detail={view.profile.bankCard.trim().length > 0 ? view.profile.bankCard : "未填写"}
                  >
                    {view.profile.bankCard.trim().length > 0 ? (
                      <span className="text-xs text-muted-foreground">已填写</span>
                    ) : (
                      <Badge variant="warning">待完善</Badge>
                    )}
                  </InfoRow>
                  <InfoRow
                    title="证照材料"
                    detail={view.profile.idDocs.trim().length > 0 ? view.profile.idDocs : "未填写"}
                  >
                    {view.profile.idDocs.trim().length === 0 ? (
                      <Badge variant="destructive">待完善</Badge>
                    ) : missingDocCount(view.profile.idDocs) > 0 ? (
                      <Badge variant="destructive">缺 {missingDocCount(view.profile.idDocs)} 项</Badge>
                    ) : (
                      <Badge variant="success">已完善</Badge>
                    )}
                  </InfoRow>
                </div>
              </CardContent>
            </Card>
          </div>

          <p className="mt-3 text-[11.5px] leading-relaxed text-muted-foreground">
            跨部门协作单据（订单 / 售后 / 采购 / 返工 / 报销 / 合同 / 借调）可在「协作看板」跟进节点与责任人，在「协同沟通」@ 对应部门对接。
          </p>
        </>
      )}

      <Dialog
        open={profileDraft !== undefined}
        onOpenChange={(open) => {
          if (!open) closeProfile()
        }}
      >
        <DialogContent data-testid="profile-dialog">
          <DialogHeader>
            <DialogTitle>个人资料完善</DialogTitle>
            <DialogDescription>
              补全手机号、紧急联系人与收款信息，证件与银行卡信息仅授权人事 / 财务查看。
            </DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={handleProfileSubmit}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="姓名" htmlFor="my-profile-name">
                <Input
                  id="my-profile-name"
                  data-testid="profile-name-input"
                  placeholder="请输入姓名"
                  value={profileDraft?.name ?? ""}
                  onChange={(event) => updateProfileField("name", event.target.value)}
                />
              </Field>
              <Field label="手机号" htmlFor="my-profile-phone">
                <Input
                  id="my-profile-phone"
                  data-testid="profile-phone-input"
                  placeholder="请输入手机号"
                  value={profileDraft?.phone ?? ""}
                  onChange={(event) => updateProfileField("phone", event.target.value)}
                />
              </Field>
              <Field label="紧急联系人 / 电话" htmlFor="my-profile-emergency">
                <Input
                  id="my-profile-emergency"
                  data-testid="profile-emergency-input"
                  placeholder="例如：张父 · 135****0099"
                  value={profileDraft?.emergencyContact ?? ""}
                  onChange={(event) => updateProfileField("emergencyContact", event.target.value)}
                />
              </Field>
              <Field label="收款银行卡" htmlFor="my-profile-bank">
                <Input
                  id="my-profile-bank"
                  data-testid="profile-bank-input"
                  placeholder="例如：建设银行 ****8821"
                  value={profileDraft?.bankCard ?? ""}
                  onChange={(event) => updateProfileField("bankCard", event.target.value)}
                />
              </Field>
            </div>
            <Field
              label="证照材料"
              htmlFor="my-profile-iddocs"
              hint="填写已上传与待补的证照，例如：身份证、健康证已上传 · 叉车证待补。"
            >
              <Textarea
                id="my-profile-iddocs"
                data-testid="profile-iddocs-input"
                placeholder="身份证、健康证已上传 · 叉车证待补"
                value={profileDraft?.idDocs ?? ""}
                onChange={(event) => updateProfileField("idDocs", event.target.value)}
              />
            </Field>
            <p className="text-[11.5px] leading-relaxed text-muted-foreground">
              证件、银行卡等信息仅授权人事 / 财务查看，修改与查看全程留痕。
            </p>
            {profileErrorText === undefined ? null : <Alert tone="error">{profileErrorText}</Alert>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeProfile}>
                取消
              </Button>
              <Button type="submit" data-testid="profile-save-submit" disabled={profileMutation.isPending}>
                {profileMutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                    保存中…
                  </>
                ) : (
                  "保存资料"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={requestDraft !== undefined}
        onOpenChange={(open) => {
          if (!open) closeRequest()
        }}
      >
        <DialogContent data-testid="request-dialog">
          <DialogHeader>
            <DialogTitle>提交 · {requestDraft?.type ?? ""}</DialogTitle>
            <DialogDescription>
              提交后进入班组长 / 主管审批，可在申请列表中查看进度或撤回。
            </DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={handleRequestSubmit}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="申请类型" htmlFor="my-request-type">
                <Select
                  id="my-request-type"
                  data-testid="request-type-select"
                  value={requestDraft?.type ?? "请假"}
                  onChange={(event) => updateRequestField("type", event.target.value)}
                >
                  {REQUEST_TYPE_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="起止时间" htmlFor="my-request-period">
                <Input
                  id="my-request-period"
                  data-testid="request-period-input"
                  placeholder="例如：2026-12-09 08:30 至 2026-12-09 17:30"
                  value={requestDraft?.period ?? ""}
                  onChange={(event) => updateRequestField("period", event.target.value)}
                />
              </Field>
            </div>
            <Field label="时长" htmlFor="my-request-duration" hint="选填，例如：1 天、上班卡、2 小时。">
              <Input
                id="my-request-duration"
                data-testid="request-duration-input"
                placeholder="例如：1 天"
                value={requestDraft?.duration ?? ""}
                onChange={(event) => updateRequestField("duration", event.target.value)}
              />
            </Field>
            {requestErrorText === undefined ? null : <Alert tone="error">{requestErrorText}</Alert>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeRequest}>
                取消
              </Button>
              <Button type="submit" data-testid="request-submit" disabled={requestMutation.isPending}>
                {requestMutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                    提交中…
                  </>
                ) : (
                  "提交申请"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={withdrawTarget !== undefined}
        onOpenChange={(open) => {
          if (!open) closeWithdraw()
        }}
      >
        <DialogContent data-testid="withdraw-dialog">
          <DialogHeader>
            <DialogTitle>撤回申请</DialogTitle>
            <DialogDescription>
              {`确认撤回「${withdrawTarget?.type ?? ""}」申请（${withdrawTarget?.period ?? ""}）吗？撤回后状态将变为「已撤回」。`}
            </DialogDescription>
          </DialogHeader>
          {withdrawErrorText === undefined ? null : <Alert tone="error">{withdrawErrorText}</Alert>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeWithdraw}>
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="withdraw-confirm"
              disabled={withdrawMutation.isPending}
              onClick={handleWithdrawConfirm}
            >
              {withdrawMutation.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                  撤回中…
                </>
              ) : (
                "确认撤回"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={expenseDraft !== undefined}
        onOpenChange={(open) => {
          if (!open) closeExpense()
        }}
      >
        <DialogContent data-testid="expense-dialog">
          <DialogHeader>
            <DialogTitle>提交报销单</DialogTitle>
            <DialogDescription>填写金额与事由，提交后待主管审批 → 财务复核。</DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={handleExpenseSubmit}>
            <Field label="金额（元）" htmlFor="my-expense-amount">
              <Input
                id="my-expense-amount"
                data-testid="expense-amount-input"
                inputMode="decimal"
                placeholder="0.00"
                value={expenseDraft?.amount ?? ""}
                onChange={(event) => updateExpenseField("amount", event.target.value)}
              />
            </Field>
            <Field label="事由说明" htmlFor="my-expense-reason">
              <Textarea
                id="my-expense-reason"
                data-testid="expense-reason-input"
                placeholder="报销事由、关联单据 / 工单"
                value={expenseDraft?.reason ?? ""}
                onChange={(event) => updateExpenseField("reason", event.target.value)}
              />
            </Field>
            <p className="text-[11.5px] leading-relaxed text-muted-foreground">
              无发票或缺发票将被自动拦截；提交后可在「我的报销」查看进度与凭证。
            </p>
            {expenseErrorText === undefined ? null : <Alert tone="error">{expenseErrorText}</Alert>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeExpense}>
                取消
              </Button>
              <Button type="submit" data-testid="expense-submit" disabled={expenseMutation.isPending}>
                {expenseMutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                    提交中…
                  </>
                ) : (
                  "提交报销"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={payslipView !== undefined}
        onOpenChange={(open) => {
          if (!open) setPayslipView(undefined)
        }}
      >
        <DialogContent data-testid="payslip-dialog">
          <DialogHeader>
            <DialogTitle>工资条 · {payslipView?.month ?? ""}</DialogTitle>
            <DialogDescription>以下为工资条明细，金额单位为元。</DialogDescription>
          </DialogHeader>
          {payslipView === undefined ? null : (
            <>
              <Table className="text-xs">
                <TableBody>
                  {payslipRows(payslipView).map((row) => (
                    <TableRow key={row.label}>
                      <TableCell className={row.emphasis === true ? "px-1.5 font-semibold text-foreground" : "px-1.5"}>
                        {row.label}
                      </TableCell>
                      <TableCell
                        className={
                          row.highlight === true
                            ? "px-1.5 text-right font-bold tabular-nums text-emerald-700"
                            : row.emphasis === true
                              ? "px-1.5 text-right font-semibold tabular-nums text-foreground"
                              : "px-1.5 text-right tabular-nums text-foreground"
                        }
                      >
                        {row.value}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                计件工资按「工序单价 × 检验合格数」计算，不良品不计价；明细可在报工 / 质检记录中追溯。
              </p>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setPayslipView(undefined)}>
                  关闭
                </Button>
                <Button
                  type="button"
                  data-testid="payslip-push"
                  onClick={() => {
                    setPayslipView(undefined)
                    toast({ title: "工资条已推送至本人手机 App", tone: "success" })
                  }}
                >
                  推送 App
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
