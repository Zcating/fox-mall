import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Badge,
  Button,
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
  formatDate,
  messageOfError,
  type Application
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { formatDateTimeValue } from "@/features/format"
import { NoticeAlert, errorNotice, successNotice, type Notice } from "@/features/notice"
import {
  applicationStatusLabels,
  applicationStatusTone,
  type ApplicationStatus
} from "@/lib/labels"

type StatusFilter = ApplicationStatus | ""

const statusOptions: ReadonlyArray<{ readonly value: StatusFilter; readonly label: string }> = [
  { value: "pending", label: "待审核" },
  { value: "approved", label: "已通过" },
  { value: "rejected", label: "已拒绝" },
  { value: "", label: "全部" }
]

const tenantStatusLabels: Readonly<Record<string, string>> = {
  pending: "待激活",
  active: "已激活",
  suspended: "已停用",
  rejected: "已拒绝"
}

type ReviewAction = "approve" | "reject"

type ReviewVariables = {
  readonly id: string
  readonly action: ReviewAction
  readonly note: string | null
  readonly companyName: string
}

const formatExpiry = (expiresAtMs: Application["qualification"]["expiresAtMs"]): string =>
  typeof expiresAtMs === "number" ? formatDate(expiresAtMs) : "-"

export const OnboardingPage = () => {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<StatusFilter>("pending")
  const [notes, setNotes] = useState<Readonly<Record<string, string>>>({})
  const [notice, setNotice] = useState<Notice | undefined>(undefined)

  const applicationsQuery = useQuery({
    queryKey: ["platform", "onboarding", "applications", status],
    queryFn: async () =>
      expectData(
        await api.GET("/platform/onboarding/applications", {
          params: { query: status === "" ? {} : { status } }
        })
      )
  })

  const reviewMutation = useMutation({
    mutationFn: async ({ id, action, note }: ReviewVariables) => {
      if (action === "approve") {
        return expectData(
          await api.POST("/platform/onboarding/applications/{id}/approve", {
            params: { path: { id } },
            body: { note }
          })
        )
      }
      return expectData(
        await api.POST("/platform/onboarding/applications/{id}/reject", {
          params: { path: { id } },
          body: { note }
        })
      )
    },
    onSuccess: (data, variables) => {
      const actionLabel = variables.action === "approve" ? "已通过" : "已拒绝"
      const tenantStatus = tenantStatusLabels[data.tenant.status] ?? data.tenant.status
      setNotice(
        successNotice(
          `${actionLabel}「${variables.companyName}」的入驻申请，租户 ${data.tenant.slug} 状态：${tenantStatus}（${data.tenant.status}）`
        )
      )
      setNotes((previous) => {
        const next = { ...previous }
        delete next[variables.id]
        return next
      })
      void queryClient.invalidateQueries({ queryKey: ["platform", "onboarding", "applications"] })
    },
    onError: (error) => setNotice(errorNotice(messageOfError(error)))
  })

  const applications = applicationsQuery.data?.applications ?? []

  const handleReview = (application: Application, action: ReviewAction) => {
    const raw = notes[application.id] ?? ""
    const trimmed = raw.trim()
    setNotice(undefined)
    reviewMutation.mutate({
      id: application.id,
      action,
      note: trimmed === "" ? null : trimmed,
      companyName: application.companyName
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="入驻审核" description="审核商户入驻申请并激活租户。" />
      <Field label="申请状态" htmlFor="application-status-filter" className="max-w-xs">
        <Select
          id="application-status-filter"
          value={status}
          onChange={(event) => {
            const next = statusOptions.find((option) => option.value === event.target.value)
            if (next !== undefined) setStatus(next.value)
          }}
        >
          {statusOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      </Field>
      <NoticeAlert notice={notice} />
      {applicationsQuery.isLoading ? (
        <LoadingState label="加载入驻申请…" />
      ) : applicationsQuery.isError ? (
        <ErrorState
          message={messageOfError(applicationsQuery.error)}
          onRetry={() => void applicationsQuery.refetch()}
        />
      ) : applications.length === 0 ? (
        <EmptyState
          title="暂无入驻申请"
          description={status === "pending" ? "当前没有待审核的入驻申请。" : "当前筛选条件下没有入驻申请。"}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>企业</TableHead>
                <TableHead>资质</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>提交时间</TableHead>
                <TableHead>审核备注</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {applications.map((application) => {
                const reviewing =
                  reviewMutation.isPending && reviewMutation.variables?.id === application.id
                return (
                  <TableRow
                    key={application.id}
                    data-testid="application-row"
                    data-application-id={application.id}
                  >
                    <TableCell>
                      <p className="font-medium text-foreground">{application.companyName}</p>
                      <p className="text-xs text-muted-foreground">{application.contactEmail}</p>
                    </TableCell>
                    <TableCell>
                      <p className="text-sm">
                        {application.qualification.licenseType} · {application.qualification.licenseNo}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        有效期至 {formatExpiry(application.qualification.expiresAtMs)}
                      </p>
                    </TableCell>
                    <TableCell>
                      <Badge variant={applicationStatusTone[application.status]}>
                        {applicationStatusLabels[application.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {formatDateTimeValue(application.submittedAtMs)}
                    </TableCell>
                    <TableCell className="max-w-48 text-xs text-muted-foreground">
                      {application.reviewNote === null || application.reviewNote === ""
                        ? "-"
                        : application.reviewNote}
                    </TableCell>
                    <TableCell>
                      {application.status === "pending" ? (
                        <div className="flex flex-col gap-2">
                          <Input
                            data-testid="application-note-input"
                            placeholder="审核备注（可选）"
                            value={notes[application.id] ?? ""}
                            disabled={reviewing}
                            onChange={(event) =>
                              setNotes((previous) => ({
                                ...previous,
                                [application.id]: event.target.value
                              }))
                            }
                          />
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              data-testid="application-approve-button"
                              disabled={reviewing}
                              onClick={() => handleReview(application, "approve")}
                            >
                              通过
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              data-testid="application-reject-button"
                              disabled={reviewing}
                              onClick={() => handleReview(application, "reject")}
                            >
                              拒绝
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">已处理</span>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
