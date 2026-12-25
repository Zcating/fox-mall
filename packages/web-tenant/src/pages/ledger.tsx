import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Archive,
  BookOpen,
  Boxes,
  Briefcase,
  ChevronLeft,
  Download,
  Landmark,
  Loader2,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Users,
  Wallet,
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
  bytesToCents,
  cn,
  expectData,
  formatCents,
  messageOfError,
  useToast
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { exportMerchantCsv } from "@/lib/download"
import { localizeTenantError } from "@/lib/error-text"
import type { BadgeTone } from "@/lib/labels"
import { formatLocalDateTime } from "@/lib/merchant-format"

interface LedgerAccountView {
  readonly id: string
  readonly name: string
  readonly recordCount: number
  readonly columns: ReadonlyArray<string>
}

interface LedgerBookView {
  readonly id: string
  readonly bookKey: string
  readonly bookName: string
  readonly note: string
  readonly accounts: ReadonlyArray<LedgerAccountView>
}

interface LedgerDocView {
  readonly id: string
  readonly docNo: string
  readonly accountType: string
  readonly bookName: string
  readonly bookKey: string
  readonly dept: string
  readonly summary: string
  readonly status: string
  readonly period: string
  readonly amountCents: number
  readonly rowData: ReadonlyArray<string>
  readonly createdAtMs: number | null
  readonly updatedAtMs: number | null
}

interface LedgerPeriodView {
  readonly id: string
  readonly period: string
  readonly status: string
  readonly note: string
}

interface LedgerRuleView {
  readonly mark: string
  readonly title: string
  readonly detail: string
}

interface LedgerKpiView {
  readonly label: string
  readonly value: string
  readonly desc: string
}

interface LedgerData {
  readonly kpis: ReadonlyArray<LedgerKpiView>
  readonly books: ReadonlyArray<LedgerBookView>
  readonly docs: ReadonlyArray<LedgerDocView>
  readonly periods: ReadonlyArray<LedgerPeriodView>
  readonly rules: ReadonlyArray<LedgerRuleView>
}

interface DocTransition {
  readonly status: string
  readonly label: string
  readonly variant: "default" | "destructive"
  readonly testId: string
}

interface BookTheme {
  readonly icon: LucideIcon
  readonly tileClass: string
  readonly barClass: string
}

const LEDGER_QUERY_KEY = ["merchant", "ledger"] as const

const KPI_ACCENTS = [
  "bg-linear-to-r from-sky-500 to-blue-600",
  "bg-linear-to-r from-emerald-500 to-teal-600",
  "bg-linear-to-r from-amber-500 to-orange-500",
  "bg-linear-to-r from-violet-500 to-purple-600"
] as const

const RULE_MARK_CLASSES = [
  "bg-emerald-500/12 text-emerald-700",
  "bg-sky-500/12 text-sky-700",
  "bg-amber-500/15 text-amber-700",
  "bg-violet-500/12 text-violet-700"
] as const

const BOOK_THEMES: Readonly<Record<string, BookTheme>> = {
  finance: {
    icon: Landmark,
    tileClass: "bg-sky-500/12 text-sky-700",
    barClass: "from-sky-500 to-blue-600"
  },
  hr: {
    icon: Users,
    tileClass: "bg-violet-500/12 text-violet-700",
    barClass: "from-violet-500 to-purple-600"
  },
  stock: {
    icon: Boxes,
    tileClass: "bg-amber-500/15 text-amber-700",
    barClass: "from-amber-500 to-orange-500"
  },
  biz: {
    icon: Briefcase,
    tileClass: "bg-emerald-500/12 text-emerald-700",
    barClass: "from-emerald-500 to-teal-600"
  }
}

const DEFAULT_BOOK_THEME: BookTheme = {
  icon: Wallet,
  tileClass: "bg-muted text-muted-foreground",
  barClass: "from-slate-400 to-slate-500"
}

const FALLBACK_COLUMN_LABELS = ["单据号", "台账类型", "部门", "摘要", "金额", "状态"] as const

const LEDGER_ERROR_RULES: ReadonlyArray<readonly [string, string]> = [
  ["period already exists", "该账期已存在，请更换账期。"],
  ["period is required", "请填写账期。"],
  ["summary is required", "请填写摘要。"],
  ["account not found", "所选台账类型不存在，请重新选择。"],
  ["book not found", "所选账簿不存在，请重新选择。"],
  ["amountCents must be a non-negative integer", "请输入有效的金额（元，最多两位小数）。"],
  ["could not generate unique doc number", "单据编号生成失败，请稍后重试。"],
  ["invalid ledger status", "当前单据状态不支持该操作。"]
]

const bookTheme = (bookKey: string): BookTheme => BOOK_THEMES[bookKey] ?? DEFAULT_BOOK_THEME

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined

const asRecordArray = (value: unknown): ReadonlyArray<Record<string, unknown>> =>
  Array.isArray(value)
    ? value.flatMap((item) => {
        const record = asRecord(item)
        return record === undefined ? [] : [record]
      })
    : []

const asString = (value: unknown): string =>
  typeof value === "string" ? value : value === null || value === undefined ? "" : String(value)

const asNumber = (value: unknown): number => {
  if (typeof value === "number" && Number.isFinite(value)) return value
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

const asStringArray = (value: unknown): ReadonlyArray<string> =>
  Array.isArray(value)
    ? value.map((item) => (typeof item === "string" ? item : item === null || item === undefined ? "" : String(item)))
    : []

const timeMs = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null

const formatDateTimeValue = (value: unknown): string => {
  const ms = timeMs(value)
  return ms === null ? "-" : formatLocalDateTime(ms)
}

const fallbackColumns = (length: number): ReadonlyArray<string> =>
  Array.from({ length: Math.max(length, 1) }, (_, index) => FALLBACK_COLUMN_LABELS[index] ?? `字段 ${index + 1}`)

const normalizeLedger = (raw: unknown): LedgerData => {
  const root = asRecord(raw) ?? {}

  const kpis: ReadonlyArray<LedgerKpiView> = asRecordArray(root["kpis"]).map((item) => ({
    label: asString(item["label"]),
    value: asString(item["value"]),
    desc: asString(item["desc"])
  }))

  const docs: ReadonlyArray<LedgerDocView> = asRecordArray(root["docs"]).flatMap((item) => {
    const id = asString(item["id"])
    if (id === "") return []
    const docNo = asString(item["docNo"])
    const accountType = asString(item["accountType"])
    const dept = asString(item["dept"])
    const summary = asString(item["summary"])
    const status = asString(item["status"])
    const amountCents = asNumber(item["amountCents"])
    const rawRowData = asStringArray(item["rowData"])
    const rowData =
      rawRowData.length > 0
        ? rawRowData
        : [docNo, accountType, dept, summary, formatCents(amountCents), status]
    return [
      {
        id,
        docNo,
        accountType,
        bookName: asString(item["bookName"]),
        bookKey: asString(item["bookKey"]),
        dept,
        summary,
        status,
        period: asString(item["period"]),
        amountCents,
        rowData,
        createdAtMs: timeMs(item["createdAtMs"]),
        updatedAtMs: timeMs(item["updatedAtMs"])
      }
    ]
  })

  const books: ReadonlyArray<LedgerBookView> = asRecordArray(root["books"]).flatMap((item) => {
    const bookKey = asString(item["bookKey"])
    if (bookKey === "") return []
    const accounts: ReadonlyArray<LedgerAccountView> = asRecordArray(item["accounts"]).flatMap((accountItem) => {
      const accountId = asString(accountItem["id"])
      if (accountId === "") return []
      const name = asString(accountItem["name"])
      let columns = asStringArray(accountItem["columns"])
      if (columns.length === 0) {
        const maxLength = docs
          .filter((doc) => doc.bookKey === bookKey && doc.accountType === name)
          .reduce((max, doc) => Math.max(max, doc.rowData.length), 0)
        columns = fallbackColumns(maxLength)
      }
      return [
        {
          id: accountId,
          name,
          recordCount: asNumber(accountItem["recordCount"]),
          columns
        }
      ]
    })
    return [
      {
        id: asString(item["id"]) || `ledger-book-${bookKey}`,
        bookKey,
        bookName: asString(item["bookName"]) || bookKey,
        note: asString(item["note"]),
        accounts
      }
    ]
  })

  const periods: ReadonlyArray<LedgerPeriodView> = asRecordArray(root["periods"]).flatMap((item) => {
    const id = asString(item["id"])
    const period = asString(item["period"])
    if (id === "" || period === "") return []
    return [
      {
        id,
        period,
        status: asString(item["status"]),
        note: asString(item["note"])
      }
    ]
  })

  const rules: ReadonlyArray<LedgerRuleView> = asRecordArray(root["rules"]).map((item) => ({
    mark: asString(item["mark"]),
    title: asString(item["title"]),
    detail: asString(item["detail"])
  }))

  return { kpis, books, docs, periods, rules }
}

const ledgerErrorText = (error: unknown): string => {
  const raw = messageOfError(error).trim()
  for (const [needle, text] of LEDGER_ERROR_RULES) {
    if (raw.includes(needle)) return text
  }
  return localizeTenantError(error)
}

const ledgerStatusTone = (status: string): BadgeTone => {
  if (/驳回|拒|异常/.test(status)) return "destructive"
  if (/待|进行|复核|补|审核|中/.test(status)) return "warning"
  if (/已|完成|通过|入账|生效|在用|正常|相符|闭环/.test(status)) return "success"
  return "secondary"
}

const periodStatusTone = (status: string): BadgeTone => {
  if (status === "进行中") return "success"
  if (status === "已锁定") return "destructive"
  if (status === "已归档") return "info"
  return "secondary"
}

const formatPeriodLabel = (period: string): string => {
  const match = /^(\d{4})-(\d{1,2})$/.exec(period.trim())
  if (match === null) return period
  const year = match[1] ?? ""
  const month = Number(match[2] ?? "0")
  if (!Number.isFinite(month) || month < 1 || month > 12) return period
  return `${year} 年 ${month} 月`
}

const periodSubtitle = (period: LedgerPeriodView): string => {
  const note = period.note.trim()
  if (period.status === "进行中") return `进行中 · ${note === "" ? "可新增与编辑" : note}`
  if (period.status === "已锁定") return `已锁账 · ${note === "" ? "只读，调整走调账凭证" : note}`
  if (period.status === "已归档") return `已归档 · ${note === "" ? "可查询导出" : note}`
  return note === "" ? period.status : `${period.status} · ${note}`
}

const docTransitions = (status: string): ReadonlyArray<DocTransition> => {
  switch (status) {
    case "待审核":
      return [
        { status: "已完成", label: "确认完成", variant: "default", testId: "ledger-doc-action-confirm" },
        { status: "已驳回", label: "驳回", variant: "destructive", testId: "ledger-doc-action-reject" }
      ]
    case "已完成":
      return [{ status: "已归档", label: "归档", variant: "default", testId: "ledger-doc-action-archive" }]
    case "已驳回":
      return [{ status: "待审核", label: "重新提交", variant: "default", testId: "ledger-doc-action-resubmit" }]
    case "已归档":
      return []
    default:
      return [{ status: "已完成", label: "确认完成", variant: "default", testId: "ledger-doc-action-confirm" }]
  }
}

const docStatusToast = (status: string): { readonly title: string; readonly tone: "success" | "default" } => {
  if (status === "已完成") return { title: "单据已确认完成", tone: "success" }
  if (status === "已驳回") return { title: "单据已驳回", tone: "default" }
  if (status === "已归档") return { title: "单据已归档", tone: "success" }
  if (status === "待审核") return { title: "单据已重新提交", tone: "success" }
  return { title: "单据状态已更新", tone: "success" }
}

const findAccountForDoc = (
  doc: LedgerDocView,
  books: ReadonlyArray<LedgerBookView>
): { readonly book: LedgerBookView; readonly account: LedgerAccountView } | undefined => {
  const book = books.find((item) => item.bookKey === doc.bookKey)
  if (book === undefined) return undefined
  const account = book.accounts.find((item) => item.name === doc.accountType)
  if (account === undefined) return undefined
  return { book, account }
}

const columnsForDoc = (doc: LedgerDocView, books: ReadonlyArray<LedgerBookView>): ReadonlyArray<string> => {
  const matched = findAccountForDoc(doc, books)
  if (matched !== undefined && matched.account.columns.length > 0) return matched.account.columns
  return fallbackColumns(doc.rowData.length)
}

const docSearchText = (doc: LedgerDocView): string =>
  [
    doc.docNo,
    doc.accountType,
    doc.bookName,
    doc.bookKey,
    doc.dept,
    doc.summary,
    doc.status,
    doc.period,
    doc.rowData.join(" ")
  ]
    .join(" ")
    .toLowerCase()

const DocMetaTile = ({ label, value }: { readonly label: string; readonly value: string }) => (
  <div className="min-w-0 rounded-lg border border-border bg-muted/30 px-3 py-2.5">
    <p className="text-[11px] text-muted-foreground">{label}</p>
    <p className="mt-0.5 truncate text-sm font-medium tabular-nums text-foreground" title={value}>
      {value}
    </p>
  </div>
)

export const LedgerPage = () => {
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [selectedAccountId, setSelectedAccountId] = useState<string | undefined>(undefined)
  const [selectedDocId, setSelectedDocId] = useState<string | undefined>(undefined)
  const [exportingKind, setExportingKind] = useState<string | undefined>(undefined)

  const [homeSearch, setHomeSearch] = useState("")
  const [homeBookFilter, setHomeBookFilter] = useState("")
  const [homeStatusFilter, setHomeStatusFilter] = useState("")
  const [showAllRecent, setShowAllRecent] = useState(false)

  const [accountSearch, setAccountSearch] = useState("")
  const [accountStatusFilter, setAccountStatusFilter] = useState("")

  const [createOpen, setCreateOpen] = useState(false)
  const [createBookKey, setCreateBookKey] = useState("")
  const [createAccountName, setCreateAccountName] = useState("")
  const [createSummary, setCreateSummary] = useState("")
  const [createAmountText, setCreateAmountText] = useState("")
  const [createError, setCreateError] = useState<string | undefined>(undefined)

  const [periodOpen, setPeriodOpen] = useState(false)
  const [periodInput, setPeriodInput] = useState("")
  const [periodError, setPeriodError] = useState<string | undefined>(undefined)
  const [docActionError, setDocActionError] = useState<string | undefined>(undefined)

  const ledgerQuery = useQuery({
    queryKey: LEDGER_QUERY_KEY,
    queryFn: async () => normalizeLedger(expectData(await api.GET("/merchant/ops/ledger")))
  })

  const createDocMutation = useMutation({
    mutationFn: async (body: {
      readonly bookKey: string
      readonly accountType: string
      readonly summary: string
      readonly amountCents: number
    }) => normalizeLedger(expectData(await api.POST("/merchant/ops/ledger/docs", { body }))),
    onSuccess: (data) => {
      queryClient.setQueryData(LEDGER_QUERY_KEY, data)
      void queryClient.invalidateQueries({ queryKey: LEDGER_QUERY_KEY })
    }
  })

  const statusMutation = useMutation({
    mutationFn: async (input: { readonly id: string; readonly status: string }) =>
      normalizeLedger(
        expectData(
          await api.POST("/merchant/ops/ledger/docs/{id}/status", {
            params: { path: { id: input.id } },
            body: { status: input.status }
          })
        )
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(LEDGER_QUERY_KEY, data)
      void queryClient.invalidateQueries({ queryKey: LEDGER_QUERY_KEY })
    }
  })

  const createPeriodMutation = useMutation({
    mutationFn: async (period: string) =>
      normalizeLedger(expectData(await api.POST("/merchant/ops/ledger/periods", { body: { period } }))),
    onSuccess: (data) => {
      queryClient.setQueryData(LEDGER_QUERY_KEY, data)
      void queryClient.invalidateQueries({ queryKey: LEDGER_QUERY_KEY })
    }
  })

  const advancePeriodMutation = useMutation({
    mutationFn: async (id: string) =>
      normalizeLedger(
        expectData(
          await api.POST("/merchant/ops/ledger/periods/{id}/advance", {
            params: { path: { id } }
          })
        )
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(LEDGER_QUERY_KEY, data)
      void queryClient.invalidateQueries({ queryKey: LEDGER_QUERY_KEY })
    }
  })

  const data = ledgerQuery.data
  const kpis = data?.kpis ?? []
  const books = data?.books ?? []
  const docs = data?.docs ?? []
  const periods = data?.periods ?? []
  const rules = data?.rules ?? []

  const selectedBook =
    selectedAccountId === undefined
      ? undefined
      : books.find((book) => book.accounts.some((account) => account.id === selectedAccountId))
  const selectedAccount = selectedBook?.accounts.find((account) => account.id === selectedAccountId)
  const selectedDoc = selectedDocId === undefined ? undefined : docs.find((doc) => doc.id === selectedDocId)
  const selectedDocMatch =
    selectedDoc === undefined ? undefined : findAccountForDoc(selectedDoc, books)
  const selectedDocColumns = selectedDoc === undefined ? [] : columnsForDoc(selectedDoc, books)
  const selectedDocTransitions = selectedDoc === undefined ? [] : docTransitions(selectedDoc.status)

  const creatingBook = books.find((book) => book.bookKey === createBookKey)
  const creatingAccounts = creatingBook?.accounts ?? []
  const creatingAccount = creatingAccounts.find((account) => account.name === createAccountName)

  const homeStatusOptions = Array.from(new Set(docs.map((doc) => doc.status).filter((s) => s.trim() !== ""))).sort(
    (left, right) => left.localeCompare(right, "zh-Hans-CN")
  )
  const homeKeyword = homeSearch.trim().toLowerCase()
  const filteredHomeDocs = docs.filter((doc) => {
    if (homeBookFilter !== "" && doc.bookKey !== homeBookFilter) return false
    if (homeStatusFilter !== "" && doc.status !== homeStatusFilter) return false
    if (homeKeyword !== "" && !docSearchText(doc).includes(homeKeyword)) return false
    return true
  })
  const visibleHomeDocs = showAllRecent ? filteredHomeDocs : filteredHomeDocs.slice(0, 9)

  const accountDocs =
    selectedBook === undefined || selectedAccount === undefined
      ? []
      : docs.filter(
          (doc) => doc.bookKey === selectedBook.bookKey && doc.accountType === selectedAccount.name
        )
  const accountStatusOptions = Array.from(
    new Set(accountDocs.map((doc) => doc.status).filter((s) => s.trim() !== ""))
  ).sort((left, right) => left.localeCompare(right, "zh-Hans-CN"))
  const accountKeyword = accountSearch.trim().toLowerCase()
  const filteredAccountDocs = accountDocs.filter((doc) => {
    if (accountStatusFilter !== "" && doc.status !== accountStatusFilter) return false
    if (accountKeyword !== "" && !docSearchText(doc).includes(accountKeyword)) return false
    return true
  })

  const advancingPeriodId = advancePeriodMutation.isPending ? advancePeriodMutation.variables : undefined
  const docActionPendingStatus = statusMutation.isPending ? statusMutation.variables?.status : undefined
  const accountExportKind = selectedAccount === undefined ? undefined : `ledger-account:${selectedAccount.id}`

  const resetHomeFilters = () => {
    setHomeSearch("")
    setHomeBookFilter("")
    setHomeStatusFilter("")
    setShowAllRecent(false)
  }

  const resetAccountFilters = () => {
    setAccountSearch("")
    setAccountStatusFilter("")
  }

  const runExport = async (kind: string, title: string, detailPrefix?: string) => {
    if (exportingKind !== undefined) return
    setExportingKind(kind)
    try {
      const exported = await exportMerchantCsv(kind)
      toast({
        title,
        description: detailPrefix === undefined ? exported.filename : `${detailPrefix} · ${exported.filename}`,
        tone: "success"
      })
    } catch (error) {
      toast({ title: "导出失败", description: localizeTenantError(error), tone: "error" })
    } finally {
      setExportingKind(undefined)
    }
  }

  const handleBookExport = (book: LedgerBookView) => {
    void runExport(`ledger-book:${book.bookKey}`, `已导出「${book.bookName}」台账包`)
  }

  const handleAccountExport = () => {
    if (selectedAccount === undefined) return
    void runExport(`ledger-account:${selectedAccount.id}`, `已导出「${selectedAccount.name}」`)
  }

  const handleDocExport = (doc: LedgerDocView) => {
    const matched = findAccountForDoc(doc, books)
    if (matched === undefined) {
      toast({ title: "导出失败", description: "未找到该单据对应的台账，请刷新后重试。", tone: "error" })
      return
    }
    void runExport(
      `ledger-account:${matched.account.id}`,
      `已导出「${matched.account.name}」`,
      `单据 ${doc.docNo}`
    )
  }

  const openAccount = (accountId: string) => {
    resetAccountFilters()
    setSelectedAccountId(accountId)
  }

  const backToHome = () => {
    setSelectedAccountId(undefined)
    resetAccountFilters()
  }

  const openDocDetail = (docId: string) => {
    statusMutation.reset()
    setDocActionError(undefined)
    setSelectedDocId(docId)
  }

  const closeDocDetail = () => {
    setSelectedDocId(undefined)
    setDocActionError(undefined)
    statusMutation.reset()
  }

  const openCreateDoc = (presetAccountId?: string) => {
    let bookKey = books[0]?.bookKey ?? ""
    let accountName = books[0]?.accounts[0]?.name ?? ""
    if (presetAccountId !== undefined) {
      const matched = books
        .flatMap((book) => book.accounts.map((account) => ({ book, account })))
        .find((entry) => entry.account.id === presetAccountId)
      if (matched !== undefined) {
        bookKey = matched.book.bookKey
        accountName = matched.account.name
      }
    }
    setCreateBookKey(bookKey)
    setCreateAccountName(accountName)
    setCreateSummary("")
    setCreateAmountText("")
    setCreateError(undefined)
    createDocMutation.reset()
    setCreateOpen(true)
  }

  const closeCreateDoc = () => {
    setCreateOpen(false)
    setCreateError(undefined)
    createDocMutation.reset()
  }

  const handleCreateBookChange = (value: string) => {
    setCreateBookKey(value)
    const nextBook = books.find((book) => book.bookKey === value)
    setCreateAccountName(nextBook?.accounts[0]?.name ?? "")
    setCreateError(undefined)
  }

  const handleCreateDoc = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (createDocMutation.isPending) return
    setCreateError(undefined)
    if (creatingBook === undefined) {
      setCreateError("所选账簿不存在，请重新选择。")
      return
    }
    if (creatingAccount === undefined) {
      setCreateError("所选台账类型不存在，请重新选择。")
      return
    }
    const summary = createSummary.trim()
    if (summary === "") {
      setCreateError("请填写摘要。")
      return
    }
    const amountCents = bytesToCents(createAmountText)
    if (amountCents === undefined) {
      setCreateError("请输入有效的金额（元，最多两位小数）。")
      return
    }
    const accountLabel = creatingAccount.name
    try {
      await createDocMutation.mutateAsync({
        bookKey: creatingBook.bookKey,
        accountType: creatingAccount.name,
        summary,
        amountCents
      })
      setCreateOpen(false)
      setCreateError(undefined)
      toast({
        title: "单据已创建",
        description: `${summary} 已写入「${accountLabel}」，状态为待审核。`,
        tone: "success"
      })
    } catch (error) {
      setCreateError(ledgerErrorText(error))
    }
  }

  const openPeriodDialog = () => {
    setPeriodInput("")
    setPeriodError(undefined)
    createPeriodMutation.reset()
    setPeriodOpen(true)
  }

  const closePeriodDialog = () => {
    setPeriodOpen(false)
    setPeriodError(undefined)
    createPeriodMutation.reset()
  }

  const handleCreatePeriod = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (createPeriodMutation.isPending) return
    setPeriodError(undefined)
    const period = periodInput.trim()
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
      setPeriodError("请输入正确的账期格式（YYYY-MM，例如 2027-01）。")
      return
    }
    if (periods.some((item) => item.period === period)) {
      setPeriodError("该账期已存在，请更换账期。")
      return
    }
    try {
      await createPeriodMutation.mutateAsync(period)
      setPeriodOpen(false)
      setPeriodError(undefined)
      toast({
        title: "账期已创建",
        description: `${formatPeriodLabel(period)} 已进入进行中，可正常新增与编辑。`,
        tone: "success"
      })
    } catch (error) {
      setPeriodError(ledgerErrorText(error))
    }
  }

  const handleAdvancePeriod = async (period: LedgerPeriodView) => {
    if (advancePeriodMutation.isPending) return
    const nextStatus = period.status === "进行中" ? "已锁定" : "已归档"
    try {
      await advancePeriodMutation.mutateAsync(period.id)
      toast({
        title: nextStatus === "已锁定" ? "账期已锁定" : "账期已归档",
        description:
          nextStatus === "已锁定"
            ? `${formatPeriodLabel(period.period)} 已锁账，旧凭证只读；调整请走调账凭证。`
            : `${formatPeriodLabel(period.period)} 已归档，可查询导出。`,
        tone: "success"
      })
    } catch (error) {
      toast({ title: "账期状态更新失败", description: ledgerErrorText(error), tone: "error" })
    }
  }

  const handleDocStatus = async (doc: LedgerDocView, nextStatus: string) => {
    if (statusMutation.isPending) return
    setDocActionError(undefined)
    try {
      await statusMutation.mutateAsync({ id: doc.id, status: nextStatus })
      const message = docStatusToast(nextStatus)
      toast({
        title: message.title,
        description: `${doc.docNo} 状态已更新为「${nextStatus}」。`,
        tone: message.tone
      })
    } catch (error) {
      setDocActionError(ledgerErrorText(error))
    }
  }

  const homeHeaderActions = (
    <>
      <Button
        type="button"
        variant="outline"
        data-testid="export-csv"
        disabled={exportingKind !== undefined}
        onClick={() => void runExport("ledger", "已导出全部台账")}
      >
        {exportingKind === "ledger" ? (
          <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
        ) : (
          <Download className="size-4" strokeWidth={1.7} />
        )}
        导出全部台账
      </Button>
      <Button type="button" variant="outline" data-testid="print-page" onClick={() => window.print()}>
        <Printer className="size-4" strokeWidth={1.7} />
        打印
      </Button>
      <Button
        type="button"
        data-testid="ledger-create-button"
        disabled={data === undefined}
        onClick={() => openCreateDoc()}
      >
        <Plus className="size-4" strokeWidth={1.7} />
        新增单据
      </Button>
    </>
  )

  return (
    <div data-testid="page-ledger">
      {ledgerQuery.isPending ? (
        <>
          <PageHeader
            title="台账中心"
            description="统一台账模板引擎 · 各部门账册集中归档，支持线上编辑、协同检查与导出"
            actions={homeHeaderActions}
          />
          <LoadingState label="正在加载台账数据…" />
        </>
      ) : ledgerQuery.isError ? (
        <>
          <PageHeader
            title="台账中心"
            description="统一台账模板引擎 · 各部门账册集中归档，支持线上编辑、协同检查与导出"
            actions={homeHeaderActions}
          />
          <ErrorState
            message={localizeTenantError(ledgerQuery.error)}
            onRetry={() => void ledgerQuery.refetch()}
          />
        </>
      ) : data === undefined ? null : selectedAccount !== undefined && selectedBook !== undefined ? (
        <>
          <div className="mb-3">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="-ml-1.5 px-1.5 text-primary hover:text-primary"
              data-testid="ledger-back-button"
              onClick={backToHome}
            >
              <ChevronLeft className="size-3.5" strokeWidth={1.8} />
              返回台账中心 · {selectedBook.bookName}
            </Button>
          </div>
          <PageHeader
            title={selectedAccount.name}
            description={`主键为单据编号 · 人员关联工号（不以姓名作为唯一标识）· 共 ${accountDocs.length} 条`}
            actions={
              <>
                <Button
                  type="button"
                  variant="outline"
                  data-testid="ledger-save-query-button"
                  onClick={() =>
                    toast({
                      title: "已保存当前查询条件为常用模板",
                      description: `「${selectedAccount.name}」${
                        accountSearch.trim() !== "" || accountStatusFilter !== ""
                          ? "已记录当前搜索与状态筛选。"
                          : "已记录默认查询方案。"
                      }`,
                      tone: "success"
                    })
                  }
                >
                  <Save className="size-4" strokeWidth={1.7} />
                  保存查询方案
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  data-testid="export-ledger-account"
                  disabled={exportingKind !== undefined}
                  onClick={handleAccountExport}
                >
                  {exportingKind === accountExportKind && accountExportKind !== undefined ? (
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                  ) : (
                    <Download className="size-4" strokeWidth={1.7} />
                  )}
                  导出 Excel
                </Button>
                <Button type="button" variant="outline" data-testid="print-page" onClick={() => window.print()}>
                  <Printer className="size-4" strokeWidth={1.7} />
                  打印
                </Button>
                <Button
                  type="button"
                  data-testid="ledger-create-button"
                  onClick={() => openCreateDoc(selectedAccount.id)}
                >
                  <Plus className="size-4" strokeWidth={1.7} />
                  新增单据
                </Button>
              </>
            }
          />

          <Card className="overflow-hidden" data-testid="ledger-account-view">
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3.5">
              <div className="relative w-full sm:w-64">
                <Search
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                  strokeWidth={1.7}
                />
                <Input
                  className="pl-8"
                  aria-label="搜索单据"
                  data-testid="ledger-search-input"
                  placeholder="搜索单据号 / 经办人 / 摘要关键词"
                  value={accountSearch}
                  onChange={(event) => setAccountSearch(event.target.value)}
                />
              </div>
              <Select
                className="w-full sm:w-36"
                aria-label="按状态筛选"
                data-testid="ledger-status-filter"
                value={accountStatusFilter}
                onChange={(event) => setAccountStatusFilter(event.target.value)}
              >
                <option value="">全部状态</option>
                {accountStatusOptions.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </Select>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-muted-foreground hover:text-foreground"
                data-testid="ledger-reset-filter"
                onClick={resetAccountFilters}
              >
                <RotateCcw className="size-3.5" strokeWidth={1.7} />
                重置
              </Button>
              <span className="ml-auto text-xs text-muted-foreground">
                共 {accountDocs.length} 条 · 当前显示 {filteredAccountDocs.length} 条
              </span>
            </div>

            {accountDocs.length === 0 ? (
              <EmptyState
                className="m-4"
                title="该台账暂无单据"
                description="点击「新增单据」，为这个台账添加第一条记录。"
                action={
                  <Button type="button" size="sm" onClick={() => openCreateDoc(selectedAccount.id)}>
                    <Plus className="size-3.5" strokeWidth={1.7} />
                    新增单据
                  </Button>
                }
              />
            ) : filteredAccountDocs.length === 0 ? (
              <EmptyState
                className="m-4"
                title="没有符合条件的单据"
                description="调整关键词或状态筛选后再试。"
                action={
                  <Button type="button" variant="outline" size="sm" onClick={resetAccountFilters}>
                    重置筛选
                  </Button>
                }
              />
            ) : (
              <Table>
                <TableHeader className="bg-muted/40">
                  <TableRow>
                    {selectedAccount.columns.map((column, index) => (
                      <TableHead key={`${column}-${index}`}>{column}</TableHead>
                    ))}
                    <TableHead className="text-right">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredAccountDocs.map((doc) => (
                    <TableRow key={doc.id} data-testid="ledger-doc-row" data-doc-id={doc.id}>
                      {selectedAccount.columns.map((column, index) => {
                        const raw = doc.rowData[index]
                        const display = raw === undefined || raw.trim() === "" ? "—" : raw
                        const isStatusColumn = column.includes("状态")
                        const isNumericColumn = /金额|余额|数量|税额|应收|应付|实发|应发|合计|单价|价/.test(column)
                        return (
                          <TableCell
                            key={`${column}-${index}`}
                            className={cn(
                              "whitespace-nowrap",
                              index === 0 && "font-medium text-foreground",
                              isNumericColumn && "tabular-nums"
                            )}
                          >
                            {isStatusColumn ? (
                              <Badge variant={ledgerStatusTone(display)}>{display}</Badge>
                            ) : (
                              display
                            )}
                          </TableCell>
                        )
                      })}
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-0.5 whitespace-nowrap">
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            className="px-1.5 text-primary hover:text-primary"
                            data-testid="ledger-doc-view-button"
                            onClick={() => openDocDetail(doc.id)}
                          >
                            查看
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            className="px-1.5 text-muted-foreground hover:text-foreground"
                            data-testid="ledger-doc-export-button"
                            disabled={exportingKind !== undefined}
                            onClick={() => handleDocExport(doc)}
                          >
                            导出
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            {accountDocs.length === 0 ? null : (
              <div className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
                支持按关键词与状态组合检索；常用查询可保存为方案，重复翻账无需重复填写。
              </div>
            )}
          </Card>
        </>
      ) : (
        <>
          <PageHeader
            title="台账中心"
            description="统一台账模板引擎 · 各部门账册集中归档，支持线上编辑、协同检查与导出"
            actions={homeHeaderActions}
          />

          <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {kpis.map((kpi, index) => (
                <Card
                  key={`${kpi.label}-${index}`}
                  data-testid="ledger-kpi-card"
                  className="relative overflow-hidden"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "absolute inset-x-0 top-0 h-1",
                      KPI_ACCENTS[index % KPI_ACCENTS.length]
                    )}
                  />
                  <CardContent className="flex flex-col gap-1.5 p-5 pt-6">
                    <p className="text-xs font-medium text-muted-foreground">{kpi.label}</p>
                    <p
                      className="truncate text-2xl leading-none font-bold tracking-tight tabular-nums text-foreground"
                      title={kpi.value}
                    >
                      {kpi.value}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{kpi.desc}</p>
                  </CardContent>
                </Card>
              ))}
            </div>

            <div className="flex flex-col gap-4">
              {books.map((book) => {
                const theme = bookTheme(book.bookKey)
                const BookIcon = theme.icon
                const bookExportKind = `ledger-book:${book.bookKey}`
                const bookExporting = exportingKind === bookExportKind
                return (
                  <Card
                    key={book.id}
                    data-testid="ledger-book-card"
                    className="relative overflow-hidden"
                  >
                    <span
                      aria-hidden="true"
                      className={cn("absolute inset-x-0 top-0 h-1 bg-linear-to-r", theme.barClass)}
                    />
                    <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "flex size-9 shrink-0 items-center justify-center rounded-lg",
                            theme.tileClass
                          )}
                        >
                          <BookIcon className="size-4" strokeWidth={1.7} />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <CardTitle className="text-[15px]">{book.bookName}</CardTitle>
                            <span className="text-[11px] text-muted-foreground">
                              {book.accounts.length} 个台账
                            </span>
                          </div>
                          <CardDescription className="mt-1 leading-relaxed">{book.note}</CardDescription>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="shrink-0 px-1.5 text-primary hover:text-primary"
                        data-testid="ledger-book-export-button"
                        disabled={exportingKind !== undefined}
                        onClick={() => handleBookExport(book)}
                      >
                        {bookExporting ? (
                          <Loader2 className="size-3.5 animate-spin" strokeWidth={1.7} />
                        ) : null}
                        导出本组 ›
                      </Button>
                    </CardHeader>
                    <CardContent className="pt-1">
                      {book.accounts.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                          该账册暂无台账
                        </p>
                      ) : (
                        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                          {book.accounts.map((account) => (
                            <button
                              key={account.id}
                              type="button"
                              data-testid="ledger-account-card"
                              onClick={() => openAccount(account.id)}
                              className="group flex w-full items-center gap-3 rounded-lg border border-border bg-background px-3 py-2.5 text-left transition-all outline-none hover:border-primary/35 hover:bg-primary/[0.035] hover:shadow-xs focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                            >
                              <span
                                aria-hidden="true"
                                className={cn(
                                  "flex size-8 shrink-0 items-center justify-center rounded-md",
                                  theme.tileClass
                                )}
                              >
                                <BookOpen className="size-3.5" strokeWidth={1.7} />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium text-foreground">
                                  {account.name}
                                </span>
                                <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                                  {account.recordCount} 条记录 · 线上可编辑
                                </span>
                              </span>
                              <span className="shrink-0 text-[11px] font-medium text-primary opacity-80 transition-opacity group-hover:opacity-100">
                                打开 ›
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )
              })}
            </div>

            <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] xl:items-start">
              <Card className="overflow-hidden">
                <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 px-5 pt-5 pb-3">
                  <div className="min-w-0">
                    <CardTitle>最近单据（跨部门）</CardTitle>
                    <CardDescription className="mt-1">
                      默认展示最近 9 条，支持按账簿、状态与关键词检索
                    </CardDescription>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="shrink-0 px-1.5 text-primary hover:text-primary"
                    disabled={filteredHomeDocs.length <= 9}
                    onClick={() => setShowAllRecent((previous) => !previous)}
                  >
                    {showAllRecent ? "收起 ‹" : "全部 ›"}
                  </Button>
                </CardHeader>

                <div className="flex flex-wrap items-center gap-2 px-5 pb-4">
                  <div className="relative w-full sm:w-60">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                      strokeWidth={1.7}
                    />
                    <Input
                      className="pl-8"
                      aria-label="搜索单据"
                      data-testid="ledger-search-input"
                      placeholder="搜索单据号 / 摘要 / 部门"
                      value={homeSearch}
                      onChange={(event) => setHomeSearch(event.target.value)}
                    />
                  </div>
                  <Select
                    className="w-full sm:w-36"
                    aria-label="按账簿筛选"
                    data-testid="ledger-book-filter"
                    value={homeBookFilter}
                    onChange={(event) => setHomeBookFilter(event.target.value)}
                  >
                    <option value="">全部账簿</option>
                    {books.map((book) => (
                      <option key={book.id} value={book.bookKey}>
                        {book.bookName}
                      </option>
                    ))}
                  </Select>
                  <Select
                    className="w-full sm:w-32"
                    aria-label="按状态筛选"
                    data-testid="ledger-status-filter"
                    value={homeStatusFilter}
                    onChange={(event) => setHomeStatusFilter(event.target.value)}
                  >
                    <option value="">全部状态</option>
                    {homeStatusOptions.map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </Select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground hover:text-foreground"
                    data-testid="ledger-reset-filter"
                    onClick={resetHomeFilters}
                  >
                    <RotateCcw className="size-3.5" strokeWidth={1.7} />
                    重置
                  </Button>
                </div>

                {visibleHomeDocs.length === 0 ? (
                  <EmptyState
                    className="m-4"
                    title={docs.length === 0 ? "暂无单据" : "没有匹配的单据"}
                    description={
                      docs.length === 0
                        ? "点击「新增单据」创建第一张台账单据。"
                        : "调整关键词或筛选条件后再试，或重置筛选查看全部单据。"
                    }
                    action={
                      docs.length === 0 ? (
                        <Button type="button" size="sm" onClick={() => openCreateDoc()}>
                          <Plus className="size-3.5" strokeWidth={1.7} />
                          新增单据
                        </Button>
                      ) : (
                        <Button type="button" variant="outline" size="sm" onClick={resetHomeFilters}>
                          重置筛选
                        </Button>
                      )
                    }
                  />
                ) : (
                  <>
                    <div className="border-t border-border">
                      <Table>
                        <TableHeader className="bg-muted/40">
                          <TableRow>
                            <TableHead>单据号</TableHead>
                            <TableHead>台账类型</TableHead>
                            <TableHead>部门</TableHead>
                            <TableHead>摘要</TableHead>
                            <TableHead>状态</TableHead>
                            <TableHead className="text-right">操作</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {visibleHomeDocs.map((doc) => (
                            <TableRow key={doc.id} data-testid="ledger-doc-row" data-doc-id={doc.id}>
                              <TableCell className="font-medium whitespace-nowrap text-foreground">
                                {doc.docNo}
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-muted-foreground">
                                {doc.accountType}
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-muted-foreground">
                                {doc.dept}
                              </TableCell>
                              <TableCell>
                                <p className="max-w-48 truncate text-foreground" title={doc.summary}>
                                  {doc.summary}
                                </p>
                              </TableCell>
                              <TableCell>
                                <Badge variant={ledgerStatusTone(doc.status)}>{doc.status}</Badge>
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-0.5 whitespace-nowrap">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    className="px-1.5 text-primary hover:text-primary"
                                    data-testid="ledger-doc-view-button"
                                    onClick={() => openDocDetail(doc.id)}
                                  >
                                    查看
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    className="px-1.5 text-muted-foreground hover:text-foreground"
                                    data-testid="ledger-doc-export-button"
                                    disabled={exportingKind !== undefined}
                                    onClick={() => handleDocExport(doc)}
                                  >
                                    导出
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                    {filteredHomeDocs.length > 9 && !showAllRecent ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-3 text-xs text-muted-foreground">
                        <span>
                          当前展示前 {visibleHomeDocs.length} 条，共 {filteredHomeDocs.length} 条
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          className="px-1.5 text-primary hover:text-primary"
                          onClick={() => setShowAllRecent(true)}
                        >
                          查看全部 ›
                        </Button>
                      </div>
                    ) : null}
                  </>
                )}
              </Card>

              <div className="flex flex-col gap-4">
                <Card>
                  <CardHeader className="flex-row flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle>账期与归档</CardTitle>
                      <CardDescription className="mt-1">按月结账，锁账后旧凭证只读</CardDescription>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      data-testid="ledger-period-create-button"
                      onClick={openPeriodDialog}
                    >
                      <Plus className="size-3.5" strokeWidth={1.7} />
                      新建账期
                    </Button>
                  </CardHeader>
                  {periods.length === 0 ? (
                    <div className="mt-3 border-t border-border px-5 py-4">
                      <p className="text-xs text-muted-foreground">
                        暂无账期，点击「新建账期」创建第一个账期。
                      </p>
                    </div>
                  ) : (
                    <ul className="mt-3 divide-y divide-border border-t border-border">
                      {periods.map((period) => {
                        const actionLabel =
                          period.status === "进行中" ? "锁账" : period.status === "已锁定" ? "归档" : undefined
                        const busy = advancingPeriodId === period.id
                        return (
                          <li
                            key={period.id}
                            data-testid="ledger-period-row"
                            data-period-id={period.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-5 py-3"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-foreground">
                                {formatPeriodLabel(period.period)}
                              </p>
                              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                                {periodSubtitle(period)}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <Badge variant={periodStatusTone(period.status)}>{period.status}</Badge>
                              {actionLabel === undefined ? null : (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  className="px-1.5 text-primary hover:text-primary"
                                  data-testid="ledger-period-advance"
                                  disabled={advancePeriodMutation.isPending}
                                  onClick={() => void handleAdvancePeriod(period)}
                                >
                                  {busy ? (
                                    <Loader2 className="size-3.5 animate-spin" strokeWidth={1.7} />
                                  ) : actionLabel === "锁账" ? (
                                    <Lock className="size-3.5" strokeWidth={1.7} />
                                  ) : (
                                    <Archive className="size-3.5" strokeWidth={1.7} />
                                  )}
                                  {actionLabel}
                                </Button>
                              )}
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                  <div className="mt-0 border-t border-border px-5 py-3">
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      锁账后普通财务不可直接改旧凭证；确需更正须申请解锁或新增调整凭证，全程留痕。
                    </p>
                  </div>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>协同与安全规则</CardTitle>
                    <CardDescription className="mt-1">编辑锁、版本与导出全程留痕</CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3 pt-3">
                    {rules.length === 0 ? (
                      <p className="text-xs text-muted-foreground">暂无协同与安全规则</p>
                    ) : (
                      rules.map((rule, index) => (
                        <div
                          key={`${rule.mark}-${rule.title}-${index}`}
                          data-testid="ledger-rule-row"
                          className="flex items-start gap-3"
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              "flex size-8 shrink-0 items-center justify-center rounded-lg text-xs font-semibold",
                              RULE_MARK_CLASSES[index % RULE_MARK_CLASSES.length]
                            )}
                          >
                            {rule.mark}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-foreground">{rule.title}</p>
                            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                              {rule.detail}
                            </p>
                          </div>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              </div>
            </div>
          </div>
        </>
      )}

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (!open) closeCreateDoc()
        }}
      >
        <DialogContent className="max-w-lg" data-testid="ledger-create-dialog">
          <DialogHeader>
            <DialogTitle>新增单据</DialogTitle>
            <DialogDescription>
              保存后状态为「待审核」，并按所选台账的字段结构生成记录。
            </DialogDescription>
          </DialogHeader>
          {books.length === 0 ? (
            <>
              <Alert tone="warning">暂无可选账簿，请先创建账簿后再新增单据。</Alert>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeCreateDoc}>
                  关闭
                </Button>
              </DialogFooter>
            </>
          ) : (
            <form className="flex flex-col gap-4" onSubmit={handleCreateDoc} data-testid="ledger-create-form">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="所属账簿" htmlFor="ledger-create-book">
                  <Select
                    id="ledger-create-book"
                    data-testid="ledger-create-book-select"
                    value={createBookKey}
                    disabled={createDocMutation.isPending}
                    onChange={(event) => handleCreateBookChange(event.target.value)}
                  >
                    {books.map((book) => (
                      <option key={book.id} value={book.bookKey}>
                        {book.bookName}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="台账类型" htmlFor="ledger-create-account">
                  <Select
                    id="ledger-create-account"
                    data-testid="ledger-create-account-select"
                    value={createAccountName}
                    disabled={createDocMutation.isPending || creatingAccounts.length === 0}
                    onChange={(event) => {
                      setCreateAccountName(event.target.value)
                      setCreateError(undefined)
                    }}
                  >
                    {creatingAccounts.length === 0 ? (
                      <option value="">暂无可选台账</option>
                    ) : (
                      creatingAccounts.map((account) => (
                        <option key={account.id} value={account.name}>
                          {account.name}
                        </option>
                      ))
                    )}
                  </Select>
                </Field>
              </div>
              <Field label="摘要" htmlFor="ledger-create-summary">
                <Input
                  id="ledger-create-summary"
                  data-testid="ledger-create-summary-input"
                  placeholder="例如：12 月办公耗材采购报销"
                  value={createSummary}
                  disabled={createDocMutation.isPending}
                  onChange={(event) => {
                    setCreateSummary(event.target.value)
                    setCreateError(undefined)
                  }}
                />
              </Field>
              <Field
                label="金额（元）"
                htmlFor="ledger-create-amount"
                hint="支持 0 元，最多两位小数；金额将写入台账金额字段。"
              >
                <Input
                  id="ledger-create-amount"
                  data-testid="ledger-create-amount-input"
                  inputMode="decimal"
                  placeholder="例如：518 或 518.50"
                  value={createAmountText}
                  disabled={createDocMutation.isPending}
                  onChange={(event) => {
                    setCreateAmountText(event.target.value)
                    setCreateError(undefined)
                  }}
                />
              </Field>
              {createError === undefined ? null : (
                <Alert tone="error" data-testid="ledger-create-error">
                  {createError}
                </Alert>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={createDocMutation.isPending}
                  onClick={closeCreateDoc}
                >
                  取消
                </Button>
                <Button
                  type="submit"
                  data-testid="ledger-create-submit"
                  disabled={createDocMutation.isPending || creatingAccounts.length === 0}
                >
                  {createDocMutation.isPending ? (
                    <>
                      <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                      保存中…
                    </>
                  ) : (
                    "保存单据"
                  )}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={periodOpen}
        onOpenChange={(open) => {
          if (!open) closePeriodDialog()
        }}
      >
        <DialogContent className="max-w-md" data-testid="ledger-period-dialog">
          <DialogHeader>
            <DialogTitle>新建账期</DialogTitle>
            <DialogDescription>新增账期默认为「进行中」，同一账期不可重复创建。</DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={handleCreatePeriod}>
            <Field label="账期" htmlFor="ledger-period-input" hint="格式：YYYY-MM，例如 2027-01">
              <Input
                id="ledger-period-input"
                data-testid="ledger-period-input"
                placeholder="例如：2027-01"
                value={periodInput}
                disabled={createPeriodMutation.isPending}
                onChange={(event) => {
                  setPeriodInput(event.target.value)
                  setPeriodError(undefined)
                }}
              />
            </Field>
            {periodError === undefined ? null : (
              <Alert tone="error" data-testid="ledger-period-error">
                {periodError}
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={createPeriodMutation.isPending}
                onClick={closePeriodDialog}
              >
                取消
              </Button>
              <Button type="submit" data-testid="ledger-period-submit" disabled={createPeriodMutation.isPending}>
                {createPeriodMutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                    创建中…
                  </>
                ) : (
                  "创建账期"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={selectedDoc !== undefined}
        onOpenChange={(open) => {
          if (!open) closeDocDetail()
        }}
      >
        <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto" data-testid="ledger-doc-dialog">
          {selectedDoc === undefined ? null : (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2 pr-6">
                  <DialogTitle>单据详情 · {selectedDoc.docNo}</DialogTitle>
                  <Badge variant={ledgerStatusTone(selectedDoc.status)}>{selectedDoc.status}</Badge>
                </div>
                <DialogDescription>
                  {selectedDoc.bookName} · {selectedDoc.accountType} · 账期{" "}
                  {formatPeriodLabel(selectedDoc.period)}
                </DialogDescription>
              </DialogHeader>

              {selectedDoc.status === "已归档" ? (
                <Alert tone="info">
                  归档单据默认只读，解锁需权限审批；可导出所属台账或账簿留存。
                </Alert>
              ) : null}

              <div className="grid gap-2.5 sm:grid-cols-3">
                <DocMetaTile label="所属账簿" value={selectedDoc.bookName} />
                <DocMetaTile label="台账类型" value={selectedDoc.accountType} />
                <DocMetaTile label="所属账期" value={formatPeriodLabel(selectedDoc.period)} />
                <DocMetaTile label="所属部门" value={selectedDoc.dept} />
                <DocMetaTile label="金额" value={formatCents(selectedDoc.amountCents)} />
                <DocMetaTile label="最近更新" value={formatDateTimeValue(selectedDoc.updatedAtMs)} />
              </div>

              <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5">
                <p className="text-[11px] text-muted-foreground">摘要</p>
                <p className="mt-0.5 text-sm leading-relaxed text-foreground">{selectedDoc.summary}</p>
              </div>

              <div className="overflow-hidden rounded-lg border border-border">
                <Table className="text-xs">
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      {selectedDocColumns.map((column, index) => (
                        <TableHead key={`${column}-${index}`} className="px-3">
                          {column}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow className="hover:bg-transparent">
                      {selectedDocColumns.map((column, index) => {
                        const raw = selectedDoc.rowData[index]
                        const display = raw === undefined || raw.trim() === "" ? "—" : raw
                        return (
                          <TableCell
                            key={`${column}-${index}`}
                            className="px-3 font-medium whitespace-nowrap text-foreground"
                          >
                            {column.includes("状态") ? (
                              <Badge variant={ledgerStatusTone(display)}>{display}</Badge>
                            ) : (
                              display
                            )}
                          </TableCell>
                        )
                      })}
                    </TableRow>
                  </TableBody>
                </Table>
              </div>

              <p className="text-[11px] text-muted-foreground">
                创建于 {formatDateTimeValue(selectedDoc.createdAtMs)} · 记录编号 {selectedDoc.id}
              </p>

              {docActionError === undefined ? null : (
                <Alert tone="error" data-testid="ledger-doc-action-error">
                  {docActionError}
                </Alert>
              )}

              <DialogFooter className="sm:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    data-testid="ledger-doc-export-account"
                    disabled={selectedDocMatch === undefined || exportingKind !== undefined}
                    onClick={() => handleDocExport(selectedDoc)}
                  >
                    <Download className="size-4" strokeWidth={1.7} />
                    导出该台账
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    data-testid="ledger-doc-export-book"
                    disabled={exportingKind !== undefined}
                    onClick={() =>
                      void runExport(
                        `ledger-book:${selectedDoc.bookKey}`,
                        `已导出「${selectedDoc.bookName}」台账包`
                      )
                    }
                  >
                    导出本组
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                  {selectedDocTransitions.map((transition) => {
                    const busy =
                      statusMutation.isPending && docActionPendingStatus === transition.status
                    return (
                      <Button
                        key={`${transition.status}-${transition.testId}`}
                        type="button"
                        variant={transition.variant}
                        data-testid={transition.testId}
                        disabled={statusMutation.isPending}
                        onClick={() => void handleDocStatus(selectedDoc, transition.status)}
                      >
                        {busy ? (
                          <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                        ) : transition.variant === "destructive" ? (
                          <Trash2 className="size-4" strokeWidth={1.7} />
                        ) : null}
                        {transition.label}
                      </Button>
                    )
                  })}
                  <Button type="button" variant="outline" onClick={closeDocDetail}>
                    关闭
                  </Button>
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
