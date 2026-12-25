import { createHash, randomInt, randomUUID } from "node:crypto"
import { Clock, Effect, Layer } from "effect"
import { SqlError } from "effect/sql"
import type { SqlClient } from "effect/sql"
import { AuditService } from "../application/audit.ts"
import { authorize } from "../application/authorize.ts"
import { MerchantOpsCoreService } from "../application/merchantOps.ts"
import { PlatformTx, TenantTx } from "../application/ports.ts"
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PersistenceError,
  PolicyRejectedError,
  ValidationError,
  type AppError
} from "../domain/errors.ts"
import { isPlatformActor, type RequestContext } from "../domain/identity.ts"
import type {
  AdvanceCollabInput,
  ChatConversation,
  ChatConversationsResponse,
  ChatMessage,
  ChatMessagesResponse,
  CollabItem,
  CollabView,
  CompletenessDept,
  CompletenessItem,
  CompletenessView,
  CreateCollabItemInput,
  CreateConversationInput,
  CreateDocTemplateInput,
  CreateLedgerDocInput,
  CreateLedgerPeriodInput,
  CreateMyExpenseInput,
  CreateMyRequestInput,
  CreateOfflineRecordInput,
  CreateSubaccountInput,
  DashboardHotProduct,
  DashboardTodo,
  DashboardTrendPoint,
  DashboardView,
  DocTemplate,
  DocTemplateField,
  DocTemplatesResponse,
  DocTemplateVersion,
  DocTemplateVersionsResponse,
  ExportCsvResponse,
  ImportProductError,
  ImportProductsInput,
  ImportProductsResult,
  LedgerBook,
  LedgerBookAccount,
  LedgerDoc,
  LedgerPeriod,
  LedgerRule,
  LedgerView,
  MerchantMetric,
  MyCenterView,
  MyContract,
  MyExpense,
  MyPayslip,
  MyProfile,
  MyRequest,
  MySummary,
  OfflineDevice,
  OfflineRecord,
  OfflineRule,
  OfflineView,
  ReviewOfflineInput,
  SendChatMessageInput,
  Subaccount,
  SubaccountRoleOption,
  SubaccountsResponse,
  SubmitOfflineInput,
  UpdateDocTemplateInput,
  UpdateLedgerDocStatusInput,
  UpdateMyProfileInput
} from "../domain/merchantUi.ts"
import { PlatformDb, requireSql } from "./db/Database.ts"
import { mapUniqueViolation } from "./repos/util.ts"

type CoreService = MerchantOpsCoreService["Service"]

const DAY_MS = 86_400_000
const VALID_LEDGER_STATUSES: ReadonlyArray<string> = ["待审核", "已完成", "已归档", "已驳回"]
const COMPLETENESS_NOTE =
  "完整度 = 必填项齐全的记录数 ÷ 记录总数；必填项含人员身份信息、所属部门、关联单据、必备附件与资质证照。资料在业务办理页录入后，台账中心与本看板实时同步，不重复建账。缺漏项支持按部门、责任人、缺漏类型筛选与导出。"
const MY_CONTRACT: MyContract = {
  title: "劳动合同（标准版 · 3 年）",
  term: "期限 2026-12-01 至 2029-11-30 · 电子签已归档存证",
  status: "已归档",
  note: "下载合同 PDF 与签署存证"
}
const LEDGER_RULES: ReadonlyArray<LedgerRule> = [
  { mark: "锁", title: "单据编辑锁", detail: "他人编辑时仅只读，避免互相覆盖" },
  { mark: "历", title: "版本快照", detail: "每次修改留存前后对比与操作人" },
  { mark: "痕", title: "操作日志", detail: "新增/修改/审核/导出/解锁均可追溯" },
  { mark: "档", title: "归档只读", detail: "归档单据默认只读，解锁需权限审批" }
]
const ROLE_LABELS: Readonly<Record<string, string>> = {
  merchant_admin: "主管理员",
  merchant_order: "订单专员",
  merchant_goods: "商品运营",
  merchant_support: "客服售后",
  merchant_finance: "财务对账"
}
const ROLE_OPTIONS: ReadonlyArray<SubaccountRoleOption> = [
  { role: "merchant_order", label: "订单专员" },
  { role: "merchant_goods", label: "商品运营" },
  { role: "merchant_support", label: "客服售后" },
  { role: "merchant_finance", label: "财务对账" }
]
const CAMPAIGN_TYPE_LABELS: Readonly<Record<string, string>> = {
  coupon: "优惠券",
  seckill: "秒杀",
  groupbuy: "拼团",
  fullreduce: "满减"
}
const CAMPAIGN_STATUS_LABELS: Readonly<Record<string, string>> = {
  draft: "草稿",
  scheduled: "待开始",
  active: "进行中",
  ended: "已结束"
}

const asAppError = (error: unknown): AppError =>
  error instanceof SqlError.SqlError ? new PersistenceError({ message: error.message }) : (error as AppError)

const withSql = <A>(
  fn: (sql: SqlClient.SqlClient) => Effect.Effect<A, SqlError.SqlError | AppError>
): Effect.Effect<A, AppError> =>
  Effect.gen(function*() {
    const sql = yield* requireSql
    return yield* fn(sql)
  }).pipe(Effect.mapError(asAppError))

const assertMerchantEndpoint = (ctx: RequestContext): Effect.Effect<void, ForbiddenError> =>
  ctx.actor.tenantId === ctx.tenant.id && !isPlatformActor(ctx.actor.roles)
    ? Effect.void
    : Effect.fail(new ForbiddenError({ message: "cross_tenant_forbidden" }))

const str = (value: unknown): string =>
  typeof value === "string" ? value : value === null || value === undefined ? "" : String(value)

const nullableStr = (value: unknown): string | null =>
  typeof value === "string" ? value : value === null || value === undefined ? null : String(value)

const num = (value: unknown): number => (typeof value === "number" ? value : Number(value ?? 0))

const nullableNum = (value: unknown): number | null =>
  value === null || value === undefined ? null : Number(value)

const bool = (value: unknown): boolean => value === true || value === "true" || value === 1 || value === "t"

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined

const parseJsonValue = (value: unknown): unknown => {
  if (typeof value !== "string") return value
  try {
    return JSON.parse(value) as unknown
  } catch {
    return undefined
  }
}

const parseStringArray = (value: unknown): ReadonlyArray<string> => {
  const parsed = parseJsonValue(value)
  return Array.isArray(parsed) ? parsed.map((item) => String(item)) : []
}

const parseDocFields = (value: unknown): ReadonlyArray<DocTemplateField> => {
  const parsed = parseJsonValue(value)
  if (!Array.isArray(parsed)) return []
  return parsed.flatMap((item) => {
    const rec = asRecord(item)
    if (rec === undefined) return []
    return [{ label: str(rec["label"]), type: str(rec["type"]) }]
  })
}

const pad2 = (value: number): string => String(value).padStart(2, "0")

const startOfDayMs = (ms: number): number => {
  const date = new Date(ms)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

const dayLabel = (ms: number): string => {
  const date = new Date(ms)
  return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

const ymd = (ms: number): string => {
  const date = new Date(ms)
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

const compactDate = (ms: number): string => {
  const date = new Date(ms)
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`
}

const mmdd = (ms: number): string => {
  const date = new Date(ms)
  return `${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`
}

const hhmm = (ms: number): string => {
  const date = new Date(ms)
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

const formatDateTime = (ms: number): string => {
  const date = new Date(ms)
  return `${ymd(ms)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

const formatYuan = (cents: number): string => "¥" + Math.round(cents / 100).toLocaleString("en-US")

const threeDigits = (): string => String(randomInt(0, 1000)).padStart(3, "0")

const hashPassword = (password: string): string => createHash("sha256").update(password).digest("hex")

const roleLabelOf = (roles: ReadonlyArray<string>): string => {
  for (const role of roles) {
    const label = ROLE_LABELS[role]
    if (label !== undefined) return label
  }
  return roles[0] ?? ""
}

const csvCell = (value: string): string =>
  /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value

const buildCsv = (header: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): string =>
  "\uFEFF" +
  [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")

const parseCsvLine = (line: string): ReadonlyArray<string> => {
  const cells: string[] = []
  let current = ""
  let inQuotes = false
  for (let index = 0; index < line.length; index += 1) {
    const ch = line[index]
    if (inQuotes) {
      if (ch === '"') {
        if (line[index + 1] === '"') {
          current += '"'
          index += 1
        } else {
          inQuotes = false
        }
      } else {
        current += ch ?? ""
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ",") {
      cells.push(current)
      current = ""
    } else {
      current += ch ?? ""
    }
  }
  cells.push(current)
  return cells
}

const exportFilenameBase = (kind: string): string => {
  if (kind === "dashboard") return "今日指标"
  if (kind === "products") return "商品列表"
  if (kind === "orders") return "订单列表"
  if (kind === "refunds") return "售后列表"
  if (kind === "crm") return "客户列表"
  if (kind === "reviews") return "评价列表"
  if (kind === "campaigns") return "活动列表"
  if (kind === "purchases") return "采购列表"
  if (kind === "contracts") return "合同列表"
  if (kind === "ledger" || kind.startsWith("ledger-book:") || kind.startsWith("ledger-account:")) {
    return "台账单据"
  }
  if (kind === "templates") return "单据模板"
  if (kind === "collab") return "协同单据"
  if (kind === "offline") return "离线补录"
  if (kind === "subaccounts") return "子账号"
  if (kind === "finance") return "结算台账"
  return kind
}

const decodeTodo = (row: Record<string, unknown>): DashboardTodo => ({
  id: str(row["id"]),
  icon: str(row["icon"]),
  title: str(row["title"]),
  detail: str(row["detail"]),
  timeLabel: str(row["time_label"]),
  done: bool(row["done"])
})

const decodeHotProduct = (row: Record<string, unknown>): DashboardHotProduct => ({
  id: str(row["id"]),
  name: str(row["name"]),
  skuLabel: str(row["sku_label"]),
  category: str(row["category"]),
  todaySales: str(row["today_sales"]),
  stockLabel: str(row["stock_label"]),
  status: str(row["status"])
})

const decodeMetric = (row: Record<string, unknown>): MerchantMetric => ({
  label: str(row["label"]),
  value: str(row["value"]),
  desc: str(row["desc_text"])
})

const decodeMyProfile = (row: Record<string, unknown>): MyProfile => ({
  name: str(row["name"]),
  employeeNo: str(row["employee_no"]),
  dept: str(row["dept"]),
  position: str(row["position"]),
  joinedAt: str(row["joined_at"]),
  employmentType: str(row["employment_type"]),
  completenessPct: num(row["completeness_pct"]),
  phone: str(row["phone"]),
  emergencyContact: str(row["emergency_contact"]),
  bankCard: str(row["bank_card"]),
  idDocs: str(row["id_docs"])
})

const decodeMyRequest = (row: Record<string, unknown>): MyRequest => ({
  id: str(row["id"]),
  type: str(row["type"]),
  period: str(row["period"]),
  duration: str(row["duration"]),
  status: str(row["status"]),
  createdAtMs: num(row["created_at_ms"])
})

const decodeMyExpense = (row: Record<string, unknown>): MyExpense => ({
  id: str(row["id"]),
  docNo: str(row["doc_no"]),
  reason: str(row["reason"]),
  amountCents: num(row["amount_cents"]),
  status: str(row["status"]),
  createdAtMs: num(row["created_at_ms"])
})

const decodeMyPayslip = (row: Record<string, unknown>): MyPayslip => ({
  id: str(row["id"]),
  month: str(row["month"]),
  baseCents: num(row["base_cents"]),
  pieceCents: num(row["piece_cents"]),
  overtimeCents: num(row["overtime_cents"]),
  allowanceCents: num(row["allowance_cents"]),
  deductionCents: num(row["deduction_cents"]),
  grossCents: num(row["gross_cents"]),
  netCents: num(row["net_cents"])
})

const decodeCompletenessDept = (row: Record<string, unknown>): CompletenessDept => ({
  id: str(row["id"]),
  dept: str(row["dept"]),
  pendingCount: num(row["pending_count"]),
  metricPct: num(row["metric_pct"]),
  totalCount: num(row["total_count"]),
  owner: str(row["owner"]),
  items: parseStringArray(row["items"])
})

const decodeCompletenessItem = (row: Record<string, unknown>): CompletenessItem => ({
  id: str(row["id"]),
  dept: str(row["dept"]),
  item: str(row["item"]),
  owner: str(row["owner"]),
  status: str(row["status"]),
  lastRemindedAtMs: nullableNum(row["last_reminded_at_ms"])
})

const decodeLedgerBookAccount = (row: Record<string, unknown>): LedgerBookAccount => ({
  id: str(row["id"]),
  name: str(row["name"]),
  recordCount: num(row["record_count"]),
  columns: parseStringArray(row["columns"])
})

const decodeLedgerDoc = (row: Record<string, unknown>): LedgerDoc => ({
  id: str(row["id"]),
  docNo: str(row["doc_no"]),
  accountType: str(row["account_type"]),
  bookName: str(row["book_name"]),
  bookKey: str(row["book_key"]),
  dept: str(row["dept"]),
  summary: str(row["summary"]),
  status: str(row["status"]),
  period: str(row["period"]),
  amountCents: num(row["amount_cents"]),
  rowData: parseStringArray(row["row_data"]),
  createdAtMs: num(row["created_at_ms"]),
  updatedAtMs: num(row["updated_at_ms"])
})

const decodeLedgerPeriod = (row: Record<string, unknown>): LedgerPeriod => ({
  id: str(row["id"]),
  period: str(row["period"]),
  status: str(row["status"]),
  note: str(row["note"])
})

const decodeDocTemplate = (row: Record<string, unknown>): DocTemplate => ({
  id: str(row["id"]),
  name: str(row["name"]),
  category: str(row["category"]),
  appliesTo: str(row["applies_to"]),
  fields: parseDocFields(row["fields"]),
  enabled: bool(row["enabled"]),
  editLock: bool(row["edit_lock"]),
  versionLog: bool(row["version_log"]),
  autoArchive: bool(row["auto_archive"]),
  allowExport: bool(row["allow_export"]),
  version: num(row["version"]),
  updatedAtMs: num(row["updated_at_ms"])
})

const decodeTemplateVersion = (row: Record<string, unknown>): DocTemplateVersion => ({
  id: str(row["id"]),
  templateId: str(row["template_id"]),
  version: num(row["version"]),
  note: str(row["note"]),
  changedBy: str(row["changed_by"]),
  createdAtMs: num(row["created_at_ms"])
})

const decodeCollabItem = (row: Record<string, unknown>): CollabItem => ({
  id: str(row["id"]),
  docNo: str(row["doc_no"]),
  type: str(row["type"]),
  chain: str(row["chain"]),
  currentNode: str(row["current_node"]),
  nextNode: str(row["next_node"]),
  owner: str(row["owner"]),
  stayLabel: str(row["stay_label"]),
  status: str(row["status"]),
  overdue: bool(row["overdue"])
})

const decodeChatConversation = (row: Record<string, unknown>): ChatConversation => ({
  id: str(row["id"]),
  kind: str(row["kind"]),
  title: str(row["title"]),
  preview: str(row["preview"]),
  timeLabel: str(row["time_label"]),
  unread: num(row["unread"]),
  memberCount: num(row["member_count"]),
  meta: str(row["meta"])
})

const decodeChatMessage = (row: Record<string, unknown>, actorName: string): ChatMessage => {
  const senderName = str(row["sender_name"])
  return {
    id: str(row["id"]),
    conversationId: str(row["conversation_id"]),
    senderName,
    senderRole: str(row["sender_role"]),
    content: str(row["content"]),
    timeLabel: str(row["time_label"]),
    mine: senderName === "我" || senderName === actorName
  }
}

const decodeOfflineDevice = (row: Record<string, unknown>): OfflineDevice => ({
  id: str(row["id"]),
  name: str(row["name"]),
  detail: str(row["detail"]),
  status: str(row["status"])
})

const decodeOfflineRule = (row: Record<string, unknown>): OfflineRule => ({
  id: str(row["id"]),
  dept: str(row["dept"]),
  deptLabel: str(row["dept_label"]),
  manualAction: str(row["manual_action"]),
  entry: str(row["entry"]),
  reviewer: str(row["reviewer"]),
  requiredProof: str(row["required_proof"])
})

const decodeOfflineRecord = (row: Record<string, unknown>): OfflineRecord => ({
  id: str(row["id"]),
  docNo: str(row["doc_no"]),
  dept: str(row["dept"]),
  subject: str(row["subject"]),
  occurredLabel: str(row["occurred_label"]),
  reason: str(row["reason"]),
  proof: str(row["proof"]),
  owner: str(row["owner"]),
  status: str(row["status"]),
  createdAtMs: num(row["created_at_ms"])
})

const decodeSubaccount = (row: Record<string, unknown>): Subaccount => {
  const role = str(row["role"])
  return {
    id: str(row["id"]),
    userId: str(row["user_id"]),
    name: str(row["name"]),
    username: str(row["username"]),
    role,
    roleLabel: ROLE_LABELS[role] ?? role,
    status: str(row["status"]) === "disabled" ? "disabled" : "active",
    createdAtMs: num(row["created_at_ms"])
  }
}

const templateColumns = `
  id, name, category, applies_to, fields, enabled, edit_lock, version_log,
  auto_archive, allow_export, version,
  updated_at_ms::double precision AS updated_at_ms
`

const findTemplate = (
  sql: SqlClient.SqlClient,
  tenantId: string,
  id: string
): Effect.Effect<DocTemplate | undefined, SqlError.SqlError> =>
  sql.unsafe<Record<string, unknown>>(
    `SELECT ${templateColumns} FROM merchant_doc_templates WHERE tenant_id = $1 AND id = $2`,
    [tenantId, id]
  ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeDocTemplate(rows[0]))))

const nextSort = (
  sql: SqlClient.SqlClient,
  table: string,
  tenantId: string
): Effect.Effect<number, SqlError.SqlError> =>
  sql.unsafe<{ readonly next_sort: number }>(
    `SELECT (COALESCE(MAX(sort), 0) + 1)::int AS next_sort FROM ${table} WHERE tenant_id = $1`,
    [tenantId]
  ).pipe(Effect.map((rows) => rows[0]?.next_sort ?? 1))

const insertTemplateVersion = (
  sql: SqlClient.SqlClient,
  tenantId: string,
  templateId: string,
  version: number,
  note: string,
  changedBy: string,
  snapshot: DocTemplate,
  nowMs: number
): Effect.Effect<void, SqlError.SqlError> =>
  sql`
    INSERT INTO merchant_doc_template_versions (
      id, tenant_id, template_id, version, note, changed_by, snapshot, created_at_ms
    ) VALUES (
      ${randomUUID()}, ${tenantId}, ${templateId}, ${version}, ${note}, ${changedBy},
      ${JSON.stringify(snapshot)}::jsonb, ${nowMs}
    )
  `.pipe(Effect.asVoid)

const queryDashboard = (
  sql: SqlClient.SqlClient,
  tenantId: string,
  nowMs: number
): Effect.Effect<DashboardView, SqlError.SqlError | AppError> =>
  Effect.gen(function*() {
    const todayStart = startOfDayMs(nowMs)
    const yesterdayStart = todayStart - DAY_MS

    const shopRows = yield* sql.unsafe<Record<string, unknown>>(
      `SELECT business_status FROM merchant_shop_settings WHERE tenant_id = $1`,
      [tenantId]
    )
    const shopRow = shopRows[0]
    const businessStatus = shopRow === undefined ? "营业中" : str(shopRow["business_status"])

    const orderAggRows = yield* sql.unsafe<Record<string, unknown>>(
      `SELECT
         COALESCE(SUM(CASE WHEN created_at_ms >= $2 AND status NOT IN ('created', 'pending_payment', 'cancelled')
           THEN payable_cents ELSE 0 END), 0)::double precision AS today_paid,
         (COUNT(*) FILTER (WHERE created_at_ms >= $2))::int AS today_count,
         COALESCE(SUM(CASE WHEN created_at_ms >= $3 AND created_at_ms < $2
           AND status NOT IN ('created', 'pending_payment', 'cancelled')
           THEN payable_cents ELSE 0 END), 0)::double precision AS yesterday_paid
       FROM orders WHERE tenant_id = $1`,
      [tenantId, todayStart, yesterdayStart]
    )
    const orderAgg = orderAggRows[0]
    const todayPaidCents = num(orderAgg?.["today_paid"])
    const todayOrderCount = num(orderAgg?.["today_count"])
    const yesterdayPaidCents = num(orderAgg?.["yesterday_paid"])
    const diff = todayPaidCents - yesterdayPaidCents
    const pct =
      yesterdayPaidCents > 0
        ? Math.abs((diff / yesterdayPaidCents) * 100).toFixed(1)
        : "0.0"
    const sign = diff >= 0 ? "＋" : "－"

    const shipRows = yield* sql.unsafe<Record<string, unknown>>(
      `SELECT
         (COUNT(*) FILTER (WHERE status IN ('paid', 'fulfilling')))::int AS pending,
         (COUNT(*) FILTER (WHERE status IN ('paid', 'fulfilling') AND created_at_ms <= $2))::int AS overdue
       FROM orders WHERE tenant_id = $1`,
      [tenantId, nowMs - DAY_MS]
    )
    const shipRow = shipRows[0]
    const pendingShipCount = num(shipRow?.["pending"])
    const overdueShipCount = num(shipRow?.["overdue"])

    const refundRows = yield* sql.unsafe<Record<string, unknown>>(
      `SELECT
         (COUNT(*) FILTER (WHERE reason LIKE '退货退款%'))::int AS return_count,
         (COUNT(*) FILTER (WHERE reason LIKE '退款%'))::int AS refund_count,
         (COUNT(*) FILTER (WHERE reason LIKE '换货%'))::int AS exchange_count
       FROM refund_requests WHERE tenant_id = $1 AND status = 'pending'`,
      [tenantId]
    )
    const refundRow = refundRows[0]
    const returnCount = num(refundRow?.["return_count"])
    const refundCount = num(refundRow?.["refund_count"])
    const exchangeCount = num(refundRow?.["exchange_count"])
    const totalRefundCount = refundCount + returnCount + exchangeCount

    const productRows = yield* sql.unsafe<Record<string, unknown>>(
      `SELECT
         (COUNT(*) FILTER (
           WHERE p.status = 'approved'
             AND EXISTS (
               SELECT 1 FROM skus s
               WHERE s.tenant_id = p.tenant_id AND s.product_id = p.id AND s.status = 'active'
             )
             AND COALESCE((
               SELECT SUM(i.on_hand)
               FROM skus s
               JOIN inventory i ON i.tenant_id = s.tenant_id AND i.sku_id = s.id
               WHERE s.tenant_id = p.tenant_id AND s.product_id = p.id AND s.status = 'active'
             ), 0) > 0
         ))::int AS on_sale,
         (COUNT(*) FILTER (
           WHERE p.status = 'approved'
             AND EXISTS (
               SELECT 1 FROM skus s
               WHERE s.tenant_id = p.tenant_id AND s.product_id = p.id AND s.status = 'active'
             )
             AND COALESCE((
               SELECT SUM(i.on_hand)
               FROM skus s
               JOIN inventory i ON i.tenant_id = s.tenant_id AND i.sku_id = s.id
               WHERE s.tenant_id = p.tenant_id AND s.product_id = p.id AND s.status = 'active'
             ), 0) <= 0
         ))::int AS out_of_stock,
         (COUNT(*) FILTER (
           WHERE NOT (
             p.status = 'approved'
             AND EXISTS (
               SELECT 1 FROM skus s
               WHERE s.tenant_id = p.tenant_id AND s.product_id = p.id AND s.status = 'active'
             )
           )
         ))::int AS offline
       FROM products p WHERE p.tenant_id = $1`,
      [tenantId]
    )
    const productRow = productRows[0]
    const onSale = num(productRow?.["on_sale"])
    const outOfStock = num(productRow?.["out_of_stock"])
    const offline = num(productRow?.["offline"])

    const metrics: ReadonlyArray<MerchantMetric> = [
      {
        label: "今日成交额",
        value: formatYuan(todayPaidCents),
        desc: `较昨日 ${sign}${pct}% · ${todayOrderCount} 单`
      },
      {
        label: "待发货订单",
        value: String(pendingShipCount),
        desc: `其中 ${overdueShipCount} 单已超 24 小时`
      },
      {
        label: "待处理售后",
        value: String(totalRefundCount),
        desc: `退款 ${refundCount} · 退货 ${returnCount} · 换货 ${exchangeCount}`
      },
      {
        label: "在售商品",
        value: String(onSale),
        desc: `缺货 ${outOfStock} · 已下架 ${offline}`
      }
    ]

    const trendStart = startOfDayMs(todayStart - 6 * DAY_MS)
    const trendRows = yield* sql.unsafe<Record<string, unknown>>(
      `SELECT created_at_ms::double precision AS created_at_ms, payable_cents
       FROM orders
       WHERE tenant_id = $1
         AND status NOT IN ('created', 'pending_payment', 'cancelled')
         AND created_at_ms >= $2`,
      [tenantId, trendStart]
    )
    const dayBuckets = new Map<number, number>()
    for (const row of trendRows) {
      const bucket = startOfDayMs(num(row["created_at_ms"]))
      dayBuckets.set(bucket, (dayBuckets.get(bucket) ?? 0) + num(row["payable_cents"]))
    }
    const trendList: DashboardTrendPoint[] = []
    for (let offset = 6; offset >= 0; offset -= 1) {
      const dayMs = startOfDayMs(todayStart - offset * DAY_MS)
      trendList.push({ dateLabel: dayLabel(dayMs), amountCents: dayBuckets.get(dayMs) ?? 0 })
    }

    const todoRows = yield* sql.unsafe<Record<string, unknown>>(
      `SELECT id, icon, title, detail, time_label, done
       FROM merchant_todos
       WHERE tenant_id = $1
       ORDER BY sort ASC, created_at_ms ASC`,
      [tenantId]
    )

    const hotRows = yield* sql.unsafe<Record<string, unknown>>(
      `SELECT id, name, sku_label, category, today_sales, stock_label, status
       FROM merchant_dashboard_hot_products
       WHERE tenant_id = $1
       ORDER BY sort ASC`,
      [tenantId]
    )

    const nowDate = new Date(nowMs)
    const weekday = "日一二三四五六"[nowDate.getDay()] ?? "日"
    const dateLabel = `${nowDate.getFullYear()} 年 ${nowDate.getMonth() + 1} 月 ${nowDate.getDate()} 日 · 星期${weekday} · 店铺${businessStatus}`

    return {
      dateLabel,
      storeStatus: businessStatus,
      metrics,
      trend: trendList,
      todos: todoRows.map(decodeTodo),
      hotProducts: hotRows.map(decodeHotProduct)
    }
  })

export const MerchantOpsCoreLive = Layer.effect(
  MerchantOpsCoreService,
  Effect.gen(function*() {
    const tenantTx = yield* TenantTx
    yield* PlatformTx
    const platformDb = yield* PlatformDb
    const audit = yield* AuditService

    const loadMyCenter = (ctx: RequestContext): Effect.Effect<MyCenterView, AppError> =>
      tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const tenantId = ctx.tenant.id
            const profileRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT name, employee_no, dept, position, joined_at, employment_type,
                      completeness_pct, phone, emergency_contact, bank_card, id_docs
               FROM merchant_staff_profiles WHERE tenant_id = $1 AND user_id = $2`,
              [tenantId, ctx.actor.userId]
            )
            const profileRow = profileRows[0]
            const profile: MyProfile =
              profileRow === undefined
                ? {
                    name: ctx.actor.name,
                    employeeNo: "—",
                    dept: "运营部",
                    position: "主管理员",
                    joinedAt: "—",
                    employmentType: "正式",
                    completenessPct: 85,
                    phone: "",
                    emergencyContact: "",
                    bankCard: "",
                    idDocs: ""
                  }
                : decodeMyProfile(profileRow)

            const kpiRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT "key", value FROM merchant_kpi_cards WHERE tenant_id = $1 AND scope = 'my'`,
              [tenantId]
            )
            const kpiValues = new Map<string, number>()
            for (const row of kpiRows) {
              const parsed = Number.parseInt(str(row["value"]), 10)
              kpiValues.set(str(row["key"]), Number.isFinite(parsed) ? parsed : 0)
            }
            const kpiInt = (key: string): number => kpiValues.get(key) ?? 0

            const payslipRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, month, base_cents, piece_cents, overtime_cents, allowance_cents,
                      deduction_cents, gross_cents, net_cents
               FROM merchant_payslips
               WHERE tenant_id = $1 AND user_id = $2
               ORDER BY sort ASC, month DESC`,
              [tenantId, ctx.actor.userId]
            )
            const payslips = payslipRows.map(decodeMyPayslip)
            const latestPayslip = payslips[payslips.length - 1]

            const requestRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, type, period, duration, status, created_at_ms::double precision AS created_at_ms
               FROM merchant_staff_requests
               WHERE tenant_id = $1 AND user_id = $2
               ORDER BY created_at_ms DESC`,
              [tenantId, ctx.actor.userId]
            )

            const expenseRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, doc_no, reason, amount_cents, status,
                      created_at_ms::double precision AS created_at_ms
               FROM merchant_staff_expenses
               WHERE tenant_id = $1 AND user_id = $2
               ORDER BY created_at_ms DESC`,
              [tenantId, ctx.actor.userId]
            )

            const summary: MySummary = {
              todoCount: kpiInt("todoCount"),
              attendanceDays: kpiInt("attendanceDays"),
              overtimeHours: kpiInt("overtimeHours"),
              grossCents: latestPayslip?.grossCents ?? 0,
              netCents: latestPayslip?.netCents ?? 0,
              pendingCount: kpiInt("pendingCount")
            }

            return {
              profile,
              summary,
              requests: requestRows.map(decodeMyRequest),
              expenses: expenseRows.map(decodeMyExpense),
              payslips,
              contract: MY_CONTRACT
            }
          })
        )
      )

    const getMyCenter: CoreService["getMyCenter"] = Effect.fn("MerchantOpsCore.getMyCenter")(function*(ctx) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.my.read", {
        action: "merchant.my.get",
        objectType: "staff_profile",
        objectId: ctx.actor.userId
      })
      return yield* loadMyCenter(ctx)
    })

    const getDashboard: CoreService["getDashboard"] = Effect.fn("MerchantOpsCore.getDashboard")(function*(ctx) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.dashboard.read", {
        action: "merchant.dashboard.get",
        objectType: "dashboard",
        objectId: ctx.tenant.id
      })
      return yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const nowMs = yield* Clock.currentTimeMillis
            return yield* queryDashboard(sql, ctx.tenant.id, nowMs)
          })
        )
      )
    })

    const toggleTodo: CoreService["toggleTodo"] = Effect.fn("MerchantOpsCore.toggleTodo")(function*(ctx, id, input) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.dashboard.read", {
        action: "merchant.dashboard.toggle_todo",
        objectType: "todo",
        objectId: id
      })
      return yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const nowMs = yield* Clock.currentTimeMillis
            const rows = yield* sql.unsafe<Record<string, unknown>>(
              `UPDATE merchant_todos
               SET done = $3, updated_at_ms = $4
               WHERE tenant_id = $1 AND id = $2
               RETURNING id, icon, title, detail, time_label, done`,
              [ctx.tenant.id, id, input.done, nowMs]
            )
            const row = rows[0]
            if (row === undefined) {
              return yield* new NotFoundError({ resource: "todo", id })
            }
            return decodeTodo(row)
          })
        )
      )
    })

    const updateMyProfile: CoreService["updateMyProfile"] = Effect.fn("MerchantOpsCore.updateMyProfile")(
      function*(ctx, input: UpdateMyProfileInput) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "merchant.my.write", {
          action: "merchant.my.update_profile",
          objectType: "staff_profile",
          objectId: ctx.actor.userId
        })
        const name = input.name.trim()
        const phone = input.phone.trim()
        if (name.length === 0 || phone.length === 0) {
          return yield* new ValidationError({ message: "name and phone are required" })
        }
        yield* tenantTx.run(
          ctx.tenant.id,
          withSql((sql) =>
            Effect.gen(function*() {
              const tenantId = ctx.tenant.id
              const nowMs = yield* Clock.currentTimeMillis
              const existing = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT id FROM merchant_staff_profiles WHERE tenant_id = $1 AND user_id = $2`,
                [tenantId, ctx.actor.userId]
              )
              if (existing.length > 0) {
                yield* sql`
                  UPDATE merchant_staff_profiles
                  SET name = ${name},
                      phone = ${phone},
                      emergency_contact = ${input.emergencyContact},
                      bank_card = ${input.bankCard},
                      id_docs = ${input.idDocs},
                      updated_at_ms = ${nowMs}
                  WHERE tenant_id = ${tenantId} AND user_id = ${ctx.actor.userId}
                `
              } else {
                yield* sql`
                  INSERT INTO merchant_staff_profiles (
                    id, tenant_id, user_id, name, employee_no, dept, position, joined_at,
                    employment_type, completeness_pct, phone, emergency_contact, bank_card,
                    id_docs, created_at_ms, updated_at_ms
                  ) VALUES (
                    ${randomUUID()}, ${tenantId}, ${ctx.actor.userId}, ${name}, '—', '运营部', '员工',
                    ${ymd(nowMs)}, '正式', 85, ${phone}, ${input.emergencyContact}, ${input.bankCard},
                    ${input.idDocs}, ${nowMs}, ${nowMs}
                  )
                `
              }
            })
          )
        )
        return yield* loadMyCenter(ctx)
      }
    )

    const createMyRequest: CoreService["createMyRequest"] = Effect.fn("MerchantOpsCore.createMyRequest")(
      function*(ctx, input: CreateMyRequestInput) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "merchant.my.write", {
          action: "merchant.my.create_request",
          objectType: "staff_request",
          objectId: ctx.actor.userId
        })
        const type = input.type.trim()
        const period = input.period.trim()
        if (type.length === 0 || period.length === 0) {
          return yield* new ValidationError({ message: "type and period are required" })
        }
        const duration = input.duration ?? ""
        yield* tenantTx.run(
          ctx.tenant.id,
          withSql((sql) =>
            Effect.gen(function*() {
              const nowMs = yield* Clock.currentTimeMillis
              yield* sql`
                INSERT INTO merchant_staff_requests (
                  id, tenant_id, user_id, type, period, duration, status, created_at_ms, updated_at_ms
                ) VALUES (
                  ${randomUUID()}, ${ctx.tenant.id}, ${ctx.actor.userId}, ${type}, ${period},
                  ${duration}, '待审核', ${nowMs}, ${nowMs}
                )
              `
            })
          )
        )
        return yield* loadMyCenter(ctx)
      }
    )

    const withdrawMyRequest: CoreService["withdrawMyRequest"] = Effect.fn("MerchantOpsCore.withdrawMyRequest")(
      function*(ctx, id: string) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "merchant.my.write", {
          action: "merchant.my.withdraw_request",
          objectType: "staff_request",
          objectId: id
        })
        yield* tenantTx.run(
          ctx.tenant.id,
          withSql((sql) =>
            Effect.gen(function*() {
              const tenantId = ctx.tenant.id
              const rows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT status FROM merchant_staff_requests
                 WHERE tenant_id = $1 AND id = $2 AND user_id = $3`,
                [tenantId, id, ctx.actor.userId]
              )
              const row = rows[0]
              if (row === undefined) {
                return yield* new NotFoundError({ resource: "staff_request", id })
              }
              if (str(row["status"]) !== "待审核") {
                return yield* new PolicyRejectedError({
                  code: "request_not_pending",
                  message: "only pending requests can be withdrawn"
                })
              }
              const nowMs = yield* Clock.currentTimeMillis
              yield* sql`
                UPDATE merchant_staff_requests
                SET status = '已撤回', updated_at_ms = ${nowMs}
                WHERE tenant_id = ${tenantId} AND id = ${id} AND user_id = ${ctx.actor.userId}
              `
            })
          )
        )
        return yield* loadMyCenter(ctx)
      }
    )

    const createMyExpense: CoreService["createMyExpense"] = Effect.fn("MerchantOpsCore.createMyExpense")(
      function*(ctx, input: CreateMyExpenseInput) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "merchant.my.write", {
          action: "merchant.my.create_expense",
          objectType: "staff_expense",
          objectId: ctx.actor.userId
        })
        const reason = input.reason.trim()
        if (reason.length === 0) {
          return yield* new ValidationError({ message: "reason is required" })
        }
        if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
          return yield* new ValidationError({ message: "amountCents must be a positive integer" })
        }
        yield* tenantTx.run(
          ctx.tenant.id,
          withSql((sql) =>
            Effect.gen(function*() {
              const nowMs = yield* Clock.currentTimeMillis
              const docNo = `BX${mmdd(nowMs)}${threeDigits()}`
              yield* sql`
                INSERT INTO merchant_staff_expenses (
                  id, tenant_id, user_id, doc_no, reason, amount_cents, status, created_at_ms, updated_at_ms
                ) VALUES (
                  ${randomUUID()}, ${ctx.tenant.id}, ${ctx.actor.userId}, ${docNo}, ${reason},
                  ${input.amountCents}, '待审核', ${nowMs}, ${nowMs}
                )
              `
            })
          )
        )
        return yield* loadMyCenter(ctx)
      }
    )

    const loadCompleteness = (ctx: RequestContext): Effect.Effect<CompletenessView, AppError> =>
      tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const tenantId = ctx.tenant.id
            const kpiRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT label, value, "desc" AS desc_text
               FROM merchant_kpi_cards
               WHERE tenant_id = $1 AND scope = 'completeness'
               ORDER BY sort ASC`,
              [tenantId]
            )
            const deptRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, dept, pending_count, metric_pct, total_count, owner, items
               FROM merchant_completeness_records
               WHERE tenant_id = $1
               ORDER BY sort ASC`,
              [tenantId]
            )
            const itemRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, dept, item, owner, status,
                      last_reminded_at_ms::double precision AS last_reminded_at_ms
               FROM merchant_completeness_items
               WHERE tenant_id = $1
               ORDER BY dept ASC, sort ASC`,
              [tenantId]
            )
            return {
              kpis: kpiRows.map(decodeMetric),
              depts: deptRows.map(decodeCompletenessDept),
              items: itemRows.map(decodeCompletenessItem),
              note: COMPLETENESS_NOTE
            }
          })
        )
      )

    const getCompleteness: CoreService["getCompleteness"] = Effect.fn("MerchantOpsCore.getCompleteness")(
      function*(ctx) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "merchant.completeness.read", {
          action: "merchant.completeness.get",
          objectType: "completeness_record",
          objectId: ctx.tenant.id
        })
        return yield* loadCompleteness(ctx)
      }
    )

    const remindCompleteness: CoreService["remindCompleteness"] = Effect.fn(
      "MerchantOpsCore.remindCompleteness"
    )(function*(ctx, id: string) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.completeness.write", {
        action: "merchant.completeness.remind",
        objectType: "completeness_item",
        objectId: id
      })
      yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const tenantId = ctx.tenant.id
            const rows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id FROM merchant_completeness_items WHERE tenant_id = $1 AND id = $2`,
              [tenantId, id]
            )
            if (rows[0] === undefined) {
              return yield* new NotFoundError({ resource: "completeness_item", id })
            }
            const nowMs = yield* Clock.currentTimeMillis
            yield* sql`
              UPDATE merchant_completeness_items
              SET last_reminded_at_ms = ${nowMs}, updated_at_ms = ${nowMs}
              WHERE tenant_id = ${tenantId} AND id = ${id}
            `
          })
        )
      )
      return yield* loadCompleteness(ctx)
    })

    const loadLedger = (ctx: RequestContext): Effect.Effect<LedgerView, AppError> =>
      tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const tenantId = ctx.tenant.id
            const kpiRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT label, value, "desc" AS desc_text
               FROM merchant_kpi_cards
               WHERE tenant_id = $1 AND scope = 'ledger'
               ORDER BY sort ASC`,
              [tenantId]
            )
            const bookRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, book_key, book_name, note
               FROM merchant_ledger_books
               WHERE tenant_id = $1
               ORDER BY sort ASC`,
              [tenantId]
            )
            const accountRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, book_key, name, record_count, columns
               FROM merchant_ledger_accounts
               WHERE tenant_id = $1
               ORDER BY sort ASC`,
              [tenantId]
            )
            const docRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, doc_no, account_type, book_name, book_key, dept, summary, status,
                      period, amount_cents, row_data,
                      created_at_ms::double precision AS created_at_ms,
                      updated_at_ms::double precision AS updated_at_ms
               FROM merchant_ledger_docs
               WHERE tenant_id = $1
               ORDER BY updated_at_ms DESC, id ASC`,
              [tenantId]
            )
            const periodRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, period, status, note
               FROM merchant_ledger_periods
               WHERE tenant_id = $1
               ORDER BY sort ASC`,
              [tenantId]
            )
            const accountEntries = accountRows.map((row) => ({
              bookKey: str(row["book_key"]),
              account: decodeLedgerBookAccount(row)
            }))
            const books: ReadonlyArray<LedgerBook> = bookRows.map((row) => {
              const bookKey = str(row["book_key"])
              return {
                id: str(row["id"]),
                bookKey,
                bookName: str(row["book_name"]),
                note: str(row["note"]),
                accounts: accountEntries
                  .filter((entry) => entry.bookKey === bookKey)
                  .map((entry) => entry.account)
              }
            })
            return {
              kpis: kpiRows.map(decodeMetric),
              books,
              docs: docRows.map(decodeLedgerDoc),
              periods: periodRows.map(decodeLedgerPeriod),
              rules: LEDGER_RULES
            }
          })
        )
      )

    const getLedger: CoreService["getLedger"] = Effect.fn("MerchantOpsCore.getLedger")(function*(ctx) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.ledger.read", {
        action: "merchant.ledger.get",
        objectType: "ledger_book",
        objectId: ctx.tenant.id
      })
      return yield* loadLedger(ctx)
    })

    const createLedgerDoc: CoreService["createLedgerDoc"] = Effect.fn("MerchantOpsCore.createLedgerDoc")(
      function*(ctx, input: CreateLedgerDocInput) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "merchant.ledger.write", {
          action: "merchant.ledger.create_doc",
          objectType: "ledger_doc",
          objectId: input.bookKey
        })
        const summary = input.summary.trim()
        if (summary.length === 0) {
          return yield* new ValidationError({ message: "summary is required" })
        }
        if (!Number.isSafeInteger(input.amountCents) || input.amountCents < 0) {
          return yield* new ValidationError({ message: "amountCents must be a non-negative integer" })
        }
        yield* tenantTx.run(
          ctx.tenant.id,
          withSql((sql) =>
            Effect.gen(function*() {
              const tenantId = ctx.tenant.id
              const nowMs = yield* Clock.currentTimeMillis
              const bookRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT book_key, book_name FROM merchant_ledger_books
                 WHERE tenant_id = $1 AND book_key = $2`,
                [tenantId, input.bookKey]
              )
              const book = bookRows[0]
              if (book === undefined) {
                return yield* new ValidationError({ message: `book not found: ${input.bookKey}` })
              }
              const bookKey = str(book["book_key"])
              const bookName = str(book["book_name"])
              const accountRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT id, name, columns FROM merchant_ledger_accounts
                 WHERE tenant_id = $1 AND book_key = $2 AND name = $3`,
                [tenantId, bookKey, input.accountType]
              )
              const account = accountRows[0]
              if (account === undefined) {
                return yield* new ValidationError({ message: "account not found" })
              }
              const accountId = str(account["id"])
              const accountName = str(account["name"])
              const columns = parseStringArray(account["columns"])

              const periodRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT period FROM merchant_ledger_periods
                 WHERE tenant_id = $1 AND status = '进行中'
                 ORDER BY sort DESC LIMIT 1`,
                [tenantId]
              )
              const period = periodRows[0] === undefined ? "2026-12" : str(periodRows[0]["period"])

              const profileRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT dept, employee_no FROM merchant_staff_profiles
                 WHERE tenant_id = $1 AND user_id = $2`,
                [tenantId, ctx.actor.userId]
              )
              const profile = profileRows[0]
              const dept = profile === undefined ? "运营部" : str(profile["dept"])
              const employeeNo = profile === undefined ? "—" : str(profile["employee_no"])

              let docNo = ""
              for (let attempt = 0; attempt < 8; attempt += 1) {
                const candidate = `LS${compactDate(nowMs)}${threeDigits()}`
                const existing = yield* sql.unsafe<Record<string, unknown>>(
                  `SELECT id FROM merchant_ledger_docs WHERE tenant_id = $1 AND doc_no = $2`,
                  [tenantId, candidate]
                )
                if (existing.length === 0) {
                  docNo = candidate
                  break
                }
              }
              if (docNo.length === 0) {
                return yield* new ConflictError({ message: "could not generate unique doc number" })
              }

              const rowData = columns.map((column, index) => {
                const label = column.trim()
                if (index === 0) return docNo
                if (label.includes("申请人") || label.includes("经办人") || label.includes("姓名")) {
                  return ctx.actor.name
                }
                if (label.includes("工号")) return employeeNo.length > 0 ? employeeNo : "—"
                if (label.includes("事由") || label.includes("摘要")) return summary
                if (label.includes("金额")) return `¥${(input.amountCents / 100).toFixed(2)}`
                if (label.includes("部门")) return dept
                if (label.includes("状态")) return "待审核"
                if (label.includes("日期") || label.includes("时间")) return ymd(nowMs)
                if (
                  ["单据号", "编号", "凭证号", "流水号", "发票号", "资产编号"].some(
                    (token) => label === token || label.includes(token)
                  )
                ) {
                  return docNo
                }
                return "—"
              })

              yield* sql`
                INSERT INTO merchant_ledger_docs (
                  id, tenant_id, doc_no, account_id, account_type, book_key, book_name,
                  dept, summary, status, period, amount_cents, row_data, created_at_ms, updated_at_ms
                ) VALUES (
                  ${randomUUID()}, ${tenantId}, ${docNo}, ${accountId}, ${accountName}, ${bookKey},
                  ${bookName}, ${dept}, ${summary}, '待审核', ${period}, ${input.amountCents},
                  ${JSON.stringify(rowData)}::jsonb, ${nowMs}, ${nowMs}
                )
              `
              yield* sql`
                UPDATE merchant_ledger_accounts
                SET record_count = record_count + 1, updated_at_ms = ${nowMs}
                WHERE tenant_id = ${tenantId} AND id = ${accountId}
              `
            })
          )
        )
        return yield* loadLedger(ctx)
      }
    )

    const updateLedgerDocStatus: CoreService["updateLedgerDocStatus"] = Effect.fn(
      "MerchantOpsCore.updateLedgerDocStatus"
    )(function*(ctx, id: string, input: UpdateLedgerDocStatusInput) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.ledger.write", {
        action: "merchant.ledger.update_doc_status",
        objectType: "ledger_doc",
        objectId: id
      })
      if (!VALID_LEDGER_STATUSES.includes(input.status)) {
        return yield* new ValidationError({ message: `invalid ledger status: ${input.status}` })
      }
      yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const tenantId = ctx.tenant.id
            const nowMs = yield* Clock.currentTimeMillis
            const docRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, account_id, row_data FROM merchant_ledger_docs
               WHERE tenant_id = $1 AND id = $2`,
              [tenantId, id]
            )
            const doc = docRows[0]
            if (doc === undefined) {
              return yield* new NotFoundError({ resource: "ledger_doc", id })
            }
            const rowData = [...parseStringArray(doc["row_data"])]
            if (rowData.length > 0) {
              const accountRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT columns FROM merchant_ledger_accounts
                 WHERE tenant_id = $1 AND id = $2`,
                [tenantId, str(doc["account_id"])]
              )
              const columns =
                accountRows[0] === undefined ? [] : parseStringArray(accountRows[0]["columns"])
              let statusIndex = columns.findIndex((column) => column.includes("状态"))
              if (statusIndex < 0 || statusIndex >= rowData.length) {
                statusIndex = rowData.length - 1
              }
              rowData[statusIndex] = input.status
            }
            yield* sql`
              UPDATE merchant_ledger_docs
              SET status = ${input.status},
                  row_data = ${JSON.stringify(rowData)}::jsonb,
                  updated_at_ms = ${nowMs}
              WHERE tenant_id = ${tenantId} AND id = ${id}
            `
          })
        )
      )
      return yield* loadLedger(ctx)
    })

    const createLedgerPeriod: CoreService["createLedgerPeriod"] = Effect.fn(
      "MerchantOpsCore.createLedgerPeriod"
    )(function*(ctx, input: CreateLedgerPeriodInput) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.ledger.write", {
        action: "merchant.ledger.create_period",
        objectType: "ledger_period",
        objectId: ctx.tenant.id
      })
      const period = input.period.trim()
      if (period.length === 0) {
        return yield* new ValidationError({ message: "period is required" })
      }
      yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const tenantId = ctx.tenant.id
            const existing = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id FROM merchant_ledger_periods WHERE tenant_id = $1 AND period = $2`,
              [tenantId, period]
            )
            if (existing.length > 0) {
              return yield* new ConflictError({ message: "period already exists" })
            }
            const nowMs = yield* Clock.currentTimeMillis
            const sort = yield* nextSort(sql, "merchant_ledger_periods", tenantId)
            yield* sql`
              INSERT INTO merchant_ledger_periods (
                id, tenant_id, period, status, note, sort, created_at_ms, updated_at_ms
              ) VALUES (
                ${randomUUID()}, ${tenantId}, ${period}, '进行中', '', ${sort}, ${nowMs}, ${nowMs}
              )
            `
          })
        )
      )
      return yield* loadLedger(ctx)
    })

    const advanceLedgerPeriod: CoreService["advanceLedgerPeriod"] = Effect.fn(
      "MerchantOpsCore.advanceLedgerPeriod"
    )(function*(ctx, id: string) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.ledger.write", {
        action: "merchant.ledger.advance_period",
        objectType: "ledger_period",
        objectId: id
      })
      yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const tenantId = ctx.tenant.id
            const rows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, status FROM merchant_ledger_periods WHERE tenant_id = $1 AND id = $2`,
              [tenantId, id]
            )
            const row = rows[0]
            if (row === undefined) {
              return yield* new NotFoundError({ resource: "ledger_period", id })
            }
            const current = str(row["status"])
            const nextStatus =
              current === "进行中" ? "已锁定" : current === "已锁定" ? "已归档" : "已归档"
            const note =
              nextStatus === "已锁定"
                ? "只读，调整走调账凭证"
                : nextStatus === "已归档"
                  ? "可查询导出"
                  : ""
            const nowMs = yield* Clock.currentTimeMillis
            yield* sql`
              UPDATE merchant_ledger_periods
              SET status = ${nextStatus}, note = ${note}, updated_at_ms = ${nowMs}
              WHERE tenant_id = ${tenantId} AND id = ${id}
            `
          })
        )
      )
      return yield* loadLedger(ctx)
    })

    const getTemplates: CoreService["getTemplates"] = Effect.fn("MerchantOpsCore.getTemplates")(
      function*(ctx) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "merchant.template.read", {
          action: "merchant.template.list",
          objectType: "doc_template",
          objectId: ctx.tenant.id
        })
        return yield* tenantTx.run(
          ctx.tenant.id,
          withSql((sql) =>
            Effect.gen(function*() {
              const rows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT ${templateColumns} FROM merchant_doc_templates
                 WHERE tenant_id = $1 ORDER BY sort ASC`,
                [ctx.tenant.id]
              )
              const templates: DocTemplatesResponse = { templates: rows.map(decodeDocTemplate) }
              return templates
            })
          )
        )
      }
    )

    const createTemplate: CoreService["createTemplate"] = Effect.fn("MerchantOpsCore.createTemplate")(
      function*(ctx, input: CreateDocTemplateInput) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "merchant.template.write", {
          action: "merchant.template.create",
          objectType: "doc_template",
          objectId: ctx.tenant.id
        })
        const name = input.name.trim()
        const category = input.category.trim()
        const appliesTo = input.appliesTo.trim()
        if (name.length === 0 || category.length === 0 || appliesTo.length === 0) {
          return yield* new ValidationError({ message: "name, category and appliesTo are required" })
        }
        if (!Array.isArray(input.fields)) {
          return yield* new ValidationError({ message: "fields must be an array" })
        }
        const editLock = input.editLock ?? true
        const versionLog = input.versionLog ?? true
        const autoArchive = input.autoArchive ?? true
        const allowExport = input.allowExport ?? true
        return yield* tenantTx.run(
          ctx.tenant.id,
          withSql((sql) =>
            Effect.gen(function*() {
              const tenantId = ctx.tenant.id
              const nowMs = yield* Clock.currentTimeMillis
              const id = randomUUID()
              const sort = yield* nextSort(sql, "merchant_doc_templates", tenantId)
              const template: DocTemplate = {
                id,
                name,
                category,
                appliesTo,
                fields: input.fields,
                enabled: true,
                editLock,
                versionLog,
                autoArchive,
                allowExport,
                version: 1,
                updatedAtMs: nowMs
              }
              yield* sql`
                INSERT INTO merchant_doc_templates (
                  id, tenant_id, name, category, applies_to, fields, enabled, edit_lock,
                  version_log, auto_archive, allow_export, version, sort, created_at_ms, updated_at_ms
                ) VALUES (
                  ${id}, ${tenantId}, ${name}, ${category}, ${appliesTo},
                  ${JSON.stringify(input.fields)}::jsonb, true, ${editLock}, ${versionLog},
                  ${autoArchive}, ${allowExport}, 1, ${sort}, ${nowMs}, ${nowMs}
                )
              `
              yield* insertTemplateVersion(
                sql,
                tenantId,
                id,
                1,
                "创建模板",
                ctx.actor.name,
                template,
                nowMs
              )
              return template
            })
          )
        )
      }
    )

    const updateTemplate: CoreService["updateTemplate"] = Effect.fn("MerchantOpsCore.updateTemplate")(
      function*(ctx, id: string, input: UpdateDocTemplateInput) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "merchant.template.write", {
          action: "merchant.template.update",
          objectType: "doc_template",
          objectId: id
        })
        return yield* tenantTx.run(
          ctx.tenant.id,
          withSql((sql) =>
            Effect.gen(function*() {
              const tenantId = ctx.tenant.id
              const current = yield* findTemplate(sql, tenantId, id)
              if (current === undefined) {
                return yield* new NotFoundError({ resource: "doc_template", id })
              }
              if (input.fields !== undefined && !Array.isArray(input.fields)) {
                return yield* new ValidationError({ message: "fields must be an array" })
              }
              const name = input.name !== undefined ? input.name.trim() : current.name
              const category = input.category !== undefined ? input.category.trim() : current.category
              const appliesTo = input.appliesTo !== undefined ? input.appliesTo.trim() : current.appliesTo
              if (name.length === 0 || category.length === 0 || appliesTo.length === 0) {
                return yield* new ValidationError({ message: "name, category and appliesTo are required" })
              }
              const fields = input.fields !== undefined ? input.fields : current.fields
              const enabled = input.enabled ?? current.enabled
              const editLock = input.editLock ?? current.editLock
              const versionLog = input.versionLog ?? current.versionLog
              const autoArchive = input.autoArchive ?? current.autoArchive
              const allowExport = input.allowExport ?? current.allowExport
              const changed =
                name !== current.name ||
                category !== current.category ||
                appliesTo !== current.appliesTo ||
                JSON.stringify(fields) !== JSON.stringify(current.fields) ||
                enabled !== current.enabled ||
                editLock !== current.editLock ||
                versionLog !== current.versionLog ||
                autoArchive !== current.autoArchive ||
                allowExport !== current.allowExport
              const version = changed ? current.version + 1 : current.version
              const nowMs = yield* Clock.currentTimeMillis
              const updated: DocTemplate = {
                id,
                name,
                category,
                appliesTo,
                fields,
                enabled,
                editLock,
                versionLog,
                autoArchive,
                allowExport,
                version,
                updatedAtMs: nowMs
              }
              yield* sql`
                UPDATE merchant_doc_templates
                SET name = ${name},
                    category = ${category},
                    applies_to = ${appliesTo},
                    fields = ${JSON.stringify(fields)}::jsonb,
                    enabled = ${enabled},
                    edit_lock = ${editLock},
                    version_log = ${versionLog},
                    auto_archive = ${autoArchive},
                    allow_export = ${allowExport},
                    version = ${version},
                    updated_at_ms = ${nowMs}
                WHERE tenant_id = ${tenantId} AND id = ${id}
              `
              if (changed) {
                yield* insertTemplateVersion(
                  sql,
                  tenantId,
                  id,
                  version,
                  "更新模板",
                  ctx.actor.name,
                  updated,
                  nowMs
                )
              }
              return updated
            })
          )
        )
      }
    )

    const toggleTemplate: CoreService["toggleTemplate"] = Effect.fn("MerchantOpsCore.toggleTemplate")(
      function*(ctx, id: string) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "merchant.template.write", {
          action: "merchant.template.toggle",
          objectType: "doc_template",
          objectId: id
        })
        return yield* tenantTx.run(
          ctx.tenant.id,
          withSql((sql) =>
            Effect.gen(function*() {
              const tenantId = ctx.tenant.id
              const current = yield* findTemplate(sql, tenantId, id)
              if (current === undefined) {
                return yield* new NotFoundError({ resource: "doc_template", id })
              }
              const nowMs = yield* Clock.currentTimeMillis
              const enabled = !current.enabled
              yield* sql`
                UPDATE merchant_doc_templates
                SET enabled = ${enabled}, updated_at_ms = ${nowMs}
                WHERE tenant_id = ${tenantId} AND id = ${id}
              `
              return { ...current, enabled, updatedAtMs: nowMs }
            })
          )
        )
      }
    )

    const duplicateTemplate: CoreService["duplicateTemplate"] = Effect.fn(
      "MerchantOpsCore.duplicateTemplate"
    )(function*(ctx, id: string) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.template.write", {
        action: "merchant.template.duplicate",
        objectType: "doc_template",
        objectId: id
      })
      return yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const tenantId = ctx.tenant.id
            const current = yield* findTemplate(sql, tenantId, id)
            if (current === undefined) {
              return yield* new NotFoundError({ resource: "doc_template", id })
            }
            const nowMs = yield* Clock.currentTimeMillis
            const newId = randomUUID()
            const sort = yield* nextSort(sql, "merchant_doc_templates", tenantId)
            const duplicated: DocTemplate = {
              ...current,
              id: newId,
              name: `${current.name}（副本）`,
              enabled: true,
              version: 1,
              updatedAtMs: nowMs
            }
            yield* sql`
              INSERT INTO merchant_doc_templates (
                id, tenant_id, name, category, applies_to, fields, enabled, edit_lock,
                version_log, auto_archive, allow_export, version, sort, created_at_ms, updated_at_ms
              ) VALUES (
                ${newId}, ${tenantId}, ${duplicated.name}, ${duplicated.category},
                ${duplicated.appliesTo}, ${JSON.stringify(duplicated.fields)}::jsonb, true,
                ${duplicated.editLock}, ${duplicated.versionLog}, ${duplicated.autoArchive},
                ${duplicated.allowExport}, 1, ${sort}, ${nowMs}, ${nowMs}
              )
            `
            yield* insertTemplateVersion(
              sql,
              tenantId,
              newId,
              1,
              "复制模板",
              ctx.actor.name,
              duplicated,
              nowMs
            )
            return duplicated
          })
        )
      )
    })

    const getTemplateVersions: CoreService["getTemplateVersions"] = Effect.fn(
      "MerchantOpsCore.getTemplateVersions"
    )(function*(ctx, id: string) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.template.read", {
        action: "merchant.template.versions",
        objectType: "doc_template",
        objectId: id
      })
      return yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const tenantId = ctx.tenant.id
            const template = yield* findTemplate(sql, tenantId, id)
            if (template === undefined) {
              return yield* new NotFoundError({ resource: "doc_template", id })
            }
            const rows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, template_id, version, note, changed_by,
                      created_at_ms::double precision AS created_at_ms
               FROM merchant_doc_template_versions
               WHERE tenant_id = $1 AND template_id = $2
               ORDER BY version DESC, created_at_ms DESC`,
              [tenantId, id]
            )
            const response: DocTemplateVersionsResponse = { versions: rows.map(decodeTemplateVersion) }
            return response
          })
        )
      )
    })

    const loadCollabItems = (ctx: RequestContext): Effect.Effect<ReadonlyArray<CollabItem>, AppError> =>
      tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          sql
            .unsafe<Record<string, unknown>>(
              `SELECT id, doc_no, type, chain, current_node, next_node, owner, stay_label,
                      status, overdue
               FROM merchant_collab_items
               WHERE tenant_id = $1
               ORDER BY sort ASC, created_at_ms ASC`,
              [ctx.tenant.id]
            )
            .pipe(Effect.map((rows) => rows.map(decodeCollabItem)))
        )
      )

    const getCollab: CoreService["getCollab"] = Effect.fn("MerchantOpsCore.getCollab")(function*(ctx) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.collab.read", {
        action: "merchant.collab.get",
        objectType: "collab_item",
        objectId: ctx.tenant.id
      })
      const items = yield* loadCollabItems(ctx)
      const kpis = yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          sql
            .unsafe<Record<string, unknown>>(
              `SELECT label, value, "desc" AS desc_text
               FROM merchant_kpi_cards
               WHERE tenant_id = $1 AND scope = 'collab'
               ORDER BY sort ASC`,
              [ctx.tenant.id]
            )
            .pipe(Effect.map((rows) => rows.map(decodeMetric)))
        )
      )
      const view: CollabView = { kpis, items }
      return view
    })

    const createCollabItem: CoreService["createCollabItem"] = Effect.fn("MerchantOpsCore.createCollabItem")(
      function*(ctx, input: CreateCollabItemInput) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "merchant.collab.write", {
          action: "merchant.collab.create",
          objectType: "collab_item",
          objectId: ctx.tenant.id
        })
        const docNo = input.docNo.trim()
        const type = input.type.trim()
        const chain = input.chain.trim()
        const currentNode = input.currentNode.trim()
        const nextNode = input.nextNode.trim()
        const owner = input.owner.trim()
        if (
          docNo.length === 0 ||
          type.length === 0 ||
          chain.length === 0 ||
          currentNode.length === 0 ||
          nextNode.length === 0 ||
          owner.length === 0
        ) {
          return yield* new ValidationError({ message: "all collab fields are required" })
        }
        return yield* tenantTx.run(
          ctx.tenant.id,
          withSql((sql) =>
            Effect.gen(function*() {
              const tenantId = ctx.tenant.id
              const nowMs = yield* Clock.currentTimeMillis
              const id = randomUUID()
              const sort = yield* nextSort(sql, "merchant_collab_items", tenantId)
              yield* sql`
                INSERT INTO merchant_collab_items (
                  id, tenant_id, doc_no, type, chain, current_node, next_node, owner,
                  stay_label, status, overdue, sort, created_at_ms, updated_at_ms
                ) VALUES (
                  ${id}, ${tenantId}, ${docNo}, ${type}, ${chain}, ${currentNode}, ${nextNode},
                  ${owner}, '30 分', '进行中', false, ${sort}, ${nowMs}, ${nowMs}
                )
              `
              const item: CollabItem = {
                id,
                docNo,
                type,
                chain,
                currentNode,
                nextNode,
                owner,
                stayLabel: "30 分",
                status: "进行中",
                overdue: false
              }
              return item
            })
          )
        )
      }
    )

    const advanceCollabItem: CoreService["advanceCollabItem"] = Effect.fn(
      "MerchantOpsCore.advanceCollabItem"
    )(function*(ctx, id: string, input: AdvanceCollabInput) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.collab.write", {
        action: "merchant.collab.advance",
        objectType: "collab_item",
        objectId: id
      })
      const nextNode = input.nextNode.trim()
      const owner = input.owner.trim()
      if (nextNode.length === 0 || owner.length === 0) {
        return yield* new ValidationError({ message: "nextNode and owner are required" })
      }
      return yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const tenantId = ctx.tenant.id
            const rows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, doc_no, type, chain, current_node, next_node, owner, stay_label,
                      status, overdue
               FROM merchant_collab_items
               WHERE tenant_id = $1 AND id = $2`,
              [tenantId, id]
            )
            const row = rows[0]
            if (row === undefined) {
              return yield* new NotFoundError({ resource: "collab_item", id })
            }
            const current = decodeCollabItem(row)
            const complete = input.complete === true
            const updated: CollabItem = {
              ...current,
              currentNode: nextNode,
              nextNode: complete ? "已闭环" : "待指定",
              owner,
              status: complete ? "已闭环" : "进行中",
              overdue: false,
              stayLabel: "刚刚"
            }
            const nowMs = yield* Clock.currentTimeMillis
            yield* sql`
              UPDATE merchant_collab_items
              SET current_node = ${nextNode},
                  next_node = ${updated.nextNode},
                  owner = ${owner},
                  status = ${updated.status},
                  overdue = false,
                  stay_label = '刚刚',
                  updated_at_ms = ${nowMs}
              WHERE tenant_id = ${tenantId} AND id = ${id}
            `
            return updated
          })
        )
      )
    })

    const getChatConversations: CoreService["getChatConversations"] = Effect.fn(
      "MerchantOpsCore.getChatConversations"
    )(function*(ctx) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.chat.read", {
        action: "merchant.chat.list_conversations",
        objectType: "chat_conversation",
        objectId: ctx.tenant.id
      })
      return yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          sql
            .unsafe<Record<string, unknown>>(
              `SELECT id, kind, title, preview, time_label, unread, member_count, meta
               FROM merchant_chat_conversations
               WHERE tenant_id = $1
               ORDER BY sort ASC, updated_at_ms DESC`,
              [ctx.tenant.id]
            )
            .pipe(
              Effect.map((rows): ChatConversationsResponse => ({
                conversations: rows.map(decodeChatConversation)
              }))
            )
        )
      )
    })

    const createChatConversation: CoreService["createChatConversation"] = Effect.fn(
      "MerchantOpsCore.createChatConversation"
    )(function*(ctx, input: CreateConversationInput) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.chat.write", {
        action: "merchant.chat.create_conversation",
        objectType: "chat_conversation",
        objectId: ctx.tenant.id
      })
      const kind = input.kind.trim()
      const title = input.title.trim()
      if (kind.length === 0 || title.length === 0) {
        return yield* new ValidationError({ message: "kind and title are required" })
      }
      return yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const tenantId = ctx.tenant.id
            const nowMs = yield* Clock.currentTimeMillis
            const id = randomUUID()
            const sort = yield* nextSort(sql, "merchant_chat_conversations", tenantId)
            const timeLabel = hhmm(nowMs)
            yield* sql`
              INSERT INTO merchant_chat_conversations (
                id, tenant_id, kind, title, preview, time_label, unread, member_count,
                meta, sort, created_at_ms, updated_at_ms
              ) VALUES (
                ${id}, ${tenantId}, ${kind}, ${title}, '', ${timeLabel}, 0, 1, '', ${sort},
                ${nowMs}, ${nowMs}
              )
            `
            const conversation: ChatConversation = {
              id,
              kind,
              title,
              preview: "",
              timeLabel,
              unread: 0,
              memberCount: 1,
              meta: ""
            }
            return conversation
          })
        )
      )
    })

    const loadChatMessages = (ctx: RequestContext, id: string): Effect.Effect<ChatMessagesResponse, AppError> =>
      tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const tenantId = ctx.tenant.id
            const conversationRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, kind, title, preview, time_label, unread, member_count, meta
               FROM merchant_chat_conversations
               WHERE tenant_id = $1 AND id = $2`,
              [tenantId, id]
            )
            const conversationRow = conversationRows[0]
            if (conversationRow === undefined) {
              return yield* new NotFoundError({ resource: "chat_conversation", id })
            }
            const messageRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, conversation_id, sender_name, sender_role, content, time_label
               FROM merchant_chat_messages
               WHERE tenant_id = $1 AND conversation_id = $2
               ORDER BY created_at_ms ASC, id ASC`,
              [tenantId, id]
            )
            return {
              conversation: decodeChatConversation(conversationRow),
              messages: messageRows.map((row) => decodeChatMessage(row, ctx.actor.name))
            }
          })
        )
      )

    const getChatMessages: CoreService["getChatMessages"] = Effect.fn("MerchantOpsCore.getChatMessages")(
      function*(ctx, id: string) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "merchant.chat.read", {
          action: "merchant.chat.get_messages",
          objectType: "chat_conversation",
          objectId: id
        })
        return yield* loadChatMessages(ctx, id)
      }
    )

    const sendChatMessage: CoreService["sendChatMessage"] = Effect.fn("MerchantOpsCore.sendChatMessage")(
      function*(ctx, id: string, input: SendChatMessageInput) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "merchant.chat.write", {
          action: "merchant.chat.send_message",
          objectType: "chat_conversation",
          objectId: id
        })
        const content = input.content.trim()
        if (content.length === 0) {
          return yield* new ValidationError({ message: "content is required" })
        }
        yield* tenantTx.run(
          ctx.tenant.id,
          withSql((sql) =>
            Effect.gen(function*() {
              const tenantId = ctx.tenant.id
              const conversationRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT id FROM merchant_chat_conversations WHERE tenant_id = $1 AND id = $2`,
                [tenantId, id]
              )
              if (conversationRows[0] === undefined) {
                return yield* new NotFoundError({ resource: "chat_conversation", id })
              }
              const nowMs = yield* Clock.currentTimeMillis
              const timeLabel = hhmm(nowMs)
              yield* sql`
                INSERT INTO merchant_chat_messages (
                  id, tenant_id, conversation_id, sender_name, sender_role, content,
                  time_label, created_at_ms
                ) VALUES (
                  ${randomUUID()}, ${tenantId}, ${id}, ${ctx.actor.name},
                  ${roleLabelOf(ctx.actor.roles)}, ${content}, ${timeLabel}, ${nowMs}
                )
              `
              yield* sql`
                UPDATE merchant_chat_conversations
                SET preview = ${content.slice(0, 60)},
                    time_label = ${timeLabel},
                    updated_at_ms = ${nowMs},
                    unread = 0
                WHERE tenant_id = ${tenantId} AND id = ${id}
              `
            })
          )
        )
        return yield* loadChatMessages(ctx, id)
      }
    )

    const loadOffline = (ctx: RequestContext): Effect.Effect<OfflineView, AppError> =>
      tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const tenantId = ctx.tenant.id
            const kpiRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT label, value, "desc" AS desc_text
               FROM merchant_kpi_cards
               WHERE tenant_id = $1 AND scope = 'offline'
               ORDER BY sort ASC`,
              [tenantId]
            )
            const deviceRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, name, detail, status
               FROM merchant_offline_devices
               WHERE tenant_id = $1
               ORDER BY sort ASC`,
              [tenantId]
            )
            const ruleRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, dept, dept_label, manual_action, entry, reviewer, required_proof
               FROM merchant_offline_rules
               WHERE tenant_id = $1
               ORDER BY sort ASC`,
              [tenantId]
            )
            const recordRows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, doc_no, dept, subject, occurred_label, reason, proof, owner, status,
                      created_at_ms::double precision AS created_at_ms
               FROM merchant_offline_records
               WHERE tenant_id = $1
               ORDER BY created_at_ms DESC, id DESC`,
              [tenantId]
            )
            return {
              kpis: kpiRows.map(decodeMetric),
              devices: deviceRows.map(decodeOfflineDevice),
              rules: ruleRows.map(decodeOfflineRule),
              records: recordRows.map(decodeOfflineRecord)
            }
          })
        )
      )

    const getOffline: CoreService["getOffline"] = Effect.fn("MerchantOpsCore.getOffline")(function*(ctx) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.offline.read", {
        action: "merchant.offline.get",
        objectType: "offline_record",
        objectId: ctx.tenant.id
      })
      return yield* loadOffline(ctx)
    })

    const createOfflineRecord: CoreService["createOfflineRecord"] = Effect.fn(
      "MerchantOpsCore.createOfflineRecord"
    )(function*(ctx, input: CreateOfflineRecordInput) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.offline.write", {
        action: "merchant.offline.create_record",
        objectType: "offline_record",
        objectId: ctx.tenant.id
      })
      const dept = input.dept.trim()
      const subject = input.subject.trim()
      const reason = input.reason.trim()
      if (dept.length === 0 || subject.length === 0 || reason.length === 0) {
        return yield* new ValidationError({ message: "dept, subject and reason are required" })
      }
      yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const tenantId = ctx.tenant.id
            const nowMs = yield* Clock.currentTimeMillis
            const docNo = `BK${mmdd(nowMs)}${threeDigits()}`
            const occurredLabel = input.occurredLabel?.trim() || ymd(nowMs)
            const proof = input.proof ?? ""
            const owner = input.owner?.trim() || ctx.actor.name
            yield* sql`
              INSERT INTO merchant_offline_records (
                id, tenant_id, doc_no, dept, subject, occurred_label, reason, proof, owner,
                status, created_at_ms, updated_at_ms
              ) VALUES (
                ${randomUUID()}, ${tenantId}, ${docNo}, ${dept}, ${subject}, ${occurredLabel},
                ${reason}, ${proof}, ${owner}, '待补录', ${nowMs}, ${nowMs}
              )
            `
          })
        )
      )
      return yield* loadOffline(ctx)
    })

    const submitOfflineRecord: CoreService["submitOfflineRecord"] = Effect.fn(
      "MerchantOpsCore.submitOfflineRecord"
    )(function*(ctx, id: string, input: SubmitOfflineInput) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.offline.write", {
        action: "merchant.offline.submit_record",
        objectType: "offline_record",
        objectId: id
      })
      yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const tenantId = ctx.tenant.id
            const rows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT status FROM merchant_offline_records WHERE tenant_id = $1 AND id = $2`,
              [tenantId, id]
            )
            const row = rows[0]
            if (row === undefined) {
              return yield* new NotFoundError({ resource: "offline_record", id })
            }
            const status = str(row["status"])
            if (status !== "待补录" && status !== "已驳回") {
              return yield* new PolicyRejectedError({
                code: "offline_not_submittable",
                message: "record cannot be submitted"
              })
            }
            const proof = input.proof.trim()
            if (proof.length === 0) {
              return yield* new ValidationError({ message: "proof is required" })
            }
            const nowMs = yield* Clock.currentTimeMillis
            yield* sql`
              UPDATE merchant_offline_records
              SET proof = ${proof}, status = '待复核', updated_at_ms = ${nowMs}
              WHERE tenant_id = ${tenantId} AND id = ${id}
            `
          })
        )
      )
      return yield* loadOffline(ctx)
    })

    const reviewOfflineRecord: CoreService["reviewOfflineRecord"] = Effect.fn(
      "MerchantOpsCore.reviewOfflineRecord"
    )(function*(ctx, id: string, input: ReviewOfflineInput) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.offline.write", {
        action: "merchant.offline.review_record",
        objectType: "offline_record",
        objectId: id
      })
      yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const tenantId = ctx.tenant.id
            const rows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT status FROM merchant_offline_records WHERE tenant_id = $1 AND id = $2`,
              [tenantId, id]
            )
            const row = rows[0]
            if (row === undefined) {
              return yield* new NotFoundError({ resource: "offline_record", id })
            }
            if (str(row["status"]) !== "待复核") {
              return yield* new PolicyRejectedError({
                code: "offline_not_reviewable",
                message: "record is not awaiting review"
              })
            }
            const nextStatus = input.decision === "approve" ? "已通过" : "已驳回"
            const nowMs = yield* Clock.currentTimeMillis
            yield* sql`
              UPDATE merchant_offline_records
              SET status = ${nextStatus}, updated_at_ms = ${nowMs}
              WHERE tenant_id = ${tenantId} AND id = ${id}
            `
          })
        )
      )
      return yield* loadOffline(ctx)
    })

    const loadSubaccounts = (ctx: RequestContext): Effect.Effect<SubaccountsResponse, AppError> =>
      tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          sql
            .unsafe<Record<string, unknown>>(
              `SELECT id, user_id, name, username, role, status,
                      created_at_ms::double precision AS created_at_ms
               FROM merchant_subaccounts
               WHERE tenant_id = $1
               ORDER BY created_at_ms ASC`,
              [ctx.tenant.id]
            )
            .pipe(
              Effect.map(
                (rows): SubaccountsResponse => ({
                  subaccounts: rows.map(decodeSubaccount),
                  roleOptions: ROLE_OPTIONS
                })
              )
            )
        )
      )

    const getSubaccounts: CoreService["getSubaccounts"] = Effect.fn("MerchantOpsCore.getSubaccounts")(
      function*(ctx) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "merchant.subaccount.read", {
          action: "merchant.subaccount.list",
          objectType: "subaccount",
          objectId: ctx.tenant.id
        })
        return yield* loadSubaccounts(ctx)
      }
    )

    const createSubaccount: CoreService["createSubaccount"] = Effect.fn("MerchantOpsCore.createSubaccount")(
      function*(ctx, input: CreateSubaccountInput) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "merchant.subaccount.write", {
          action: "merchant.subaccount.create",
          objectType: "subaccount",
          objectId: ctx.tenant.id
        })
        const name = input.name.trim()
        const username = input.username.trim().toLowerCase()
        if (name.length === 0 || username.length === 0) {
          return yield* new ValidationError({ message: "name and username are required" })
        }
        if (!ROLE_OPTIONS.some((option) => option.role === input.role)) {
          return yield* new ValidationError({ message: "role not allowed" })
        }
        const password = input.password?.trim() || "Abcd1234"
        yield* tenantTx.run(
          ctx.tenant.id,
          withSql((sql) =>
            Effect.gen(function*() {
              const tenantId = ctx.tenant.id
              const existingIdp = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT id FROM mock_idp_identities WHERE username = $1`,
                [username]
              )
              if (existingIdp.length > 0) {
                return yield* new ConflictError({ message: "username already exists" })
              }
              const existingSub = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT id FROM merchant_subaccounts WHERE tenant_id = $1 AND username = $2`,
                [tenantId, username]
              )
              if (existingSub.length > 0) {
                return yield* new ConflictError({ message: "username already exists" })
              }
              const nowMs = yield* Clock.currentTimeMillis
              const subId = randomUUID()
              const userId = randomUUID()
              const subject = `sub_${userId}`
              const email = `${username}@foxmall.test`
              const passwordHash = hashPassword(password)
              const rolesJson = JSON.stringify([input.role])
              yield* mapUniqueViolation(
                sql`
                  INSERT INTO users (id, tenant_id, subject, email, name, roles, created_at_ms)
                  VALUES (${userId}, ${tenantId}, ${subject}, ${email}, ${name}, ${rolesJson}::jsonb, ${nowMs})
                `.pipe(Effect.asVoid),
                "username already exists"
              )
              yield* mapUniqueViolation(
                sql`
                  INSERT INTO mock_idp_identities (
                    id, tenant_id, username, password_hash, subject, email, name, roles,
                    created_at_ms, disabled
                  ) VALUES (
                    ${randomUUID()}, ${tenantId}, ${username}, ${passwordHash}, ${subject},
                    ${email}, ${name}, ${rolesJson}::jsonb, ${nowMs}, false
                  )
                `.pipe(Effect.asVoid),
                "username already exists"
              )
              yield* mapUniqueViolation(
                sql`
                  INSERT INTO merchant_subaccounts (
                    id, tenant_id, user_id, name, username, role, status, created_at_ms, updated_at_ms
                  ) VALUES (
                    ${subId}, ${tenantId}, ${userId}, ${name}, ${username}, ${input.role},
                    'active', ${nowMs}, ${nowMs}
                  )
                `.pipe(Effect.asVoid),
                "username already exists"
              )
            })
          )
        )
        return yield* loadSubaccounts(ctx)
      }
    )

    const toggleSubaccount: CoreService["toggleSubaccount"] = Effect.fn("MerchantOpsCore.toggleSubaccount")(
      function*(ctx, id: string) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "merchant.subaccount.write", {
          action: "merchant.subaccount.toggle",
          objectType: "subaccount",
          objectId: id
        })
        yield* tenantTx.run(
          ctx.tenant.id,
          withSql((sql) =>
            Effect.gen(function*() {
              const tenantId = ctx.tenant.id
              const rows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT id, username, role, status FROM merchant_subaccounts
                 WHERE tenant_id = $1 AND id = $2`,
                [tenantId, id]
              )
              const row = rows[0]
              if (row === undefined) {
                return yield* new NotFoundError({ resource: "subaccount", id })
              }
              const role = str(row["role"])
              if (role === "merchant_admin") {
                return yield* new PolicyRejectedError({
                  code: "primary_admin_immutable",
                  message: "primary admin cannot be disabled"
                })
              }
              const nextStatus = str(row["status"]) === "active" ? "disabled" : "active"
              const username = str(row["username"])
              const nowMs = yield* Clock.currentTimeMillis
              yield* sql`
                UPDATE merchant_subaccounts
                SET status = ${nextStatus}, updated_at_ms = ${nowMs}
                WHERE tenant_id = ${tenantId} AND id = ${id}
              `
              yield* sql`
                UPDATE mock_idp_identities
                SET disabled = ${nextStatus === "disabled"}
                WHERE username = ${username} AND tenant_id = ${tenantId}
              `
            })
          )
        )
        return yield* loadSubaccounts(ctx)
      }
    )

    const resetSubaccountPassword: CoreService["resetSubaccountPassword"] = Effect.fn(
      "MerchantOpsCore.resetSubaccountPassword"
    )(function*(ctx, id: string) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "merchant.subaccount.write", {
        action: "merchant.subaccount.reset_password",
        objectType: "subaccount",
        objectId: id
      })
      yield* tenantTx.run(
        ctx.tenant.id,
        withSql((sql) =>
          Effect.gen(function*() {
            const tenantId = ctx.tenant.id
            const rows = yield* sql.unsafe<Record<string, unknown>>(
              `SELECT id, username, role FROM merchant_subaccounts WHERE tenant_id = $1 AND id = $2`,
              [tenantId, id]
            )
            const row = rows[0]
            if (row === undefined) {
              return yield* new NotFoundError({ resource: "subaccount", id })
            }
            if (str(row["role"]) === "merchant_admin") {
              return yield* new PolicyRejectedError({
                code: "primary_admin_immutable",
                message: "primary admin cannot be disabled"
              })
            }
            const username = str(row["username"])
            const nowMs = yield* Clock.currentTimeMillis
            yield* sql`
              UPDATE mock_idp_identities
              SET password_hash = ${hashPassword("Abcd1234")}
              WHERE username = ${username} AND tenant_id = ${tenantId}
            `
            yield* sql`
              UPDATE merchant_subaccounts
              SET updated_at_ms = ${nowMs}
              WHERE tenant_id = ${tenantId} AND id = ${id}
            `
          })
        )
      )
      return yield* loadSubaccounts(ctx)
    })

    const loadUserNames = (ids: ReadonlyArray<string>): Effect.Effect<Map<string, string>, AppError> =>
      Effect.gen(function*() {
        const unique = [...new Set(ids)]
        if (unique.length === 0) return new Map<string, string>()
        const rows = yield* platformDb.sql
          .unsafe<Record<string, unknown>>(
            `SELECT id, name FROM users WHERE id = ANY($1::text[])`,
            [unique]
          )
          .pipe(Effect.mapError(asAppError))
        return new Map<string, string>(
          rows.map((row) => [str(row["id"]), str(row["name"])] as [string, string])
        )
      })

    const exportCsv: CoreService["exportCsv"] = Effect.fn("MerchantOpsCore.exportCsv")(function*(ctx, kind) {
      yield* assertMerchantEndpoint(ctx)
      yield* authorize(audit, ctx, "export.run", {
        action: "export.run",
        objectType: "export",
        objectId: kind
      })
      const tenantId = ctx.tenant.id
      const nowMs = yield* Clock.currentTimeMillis
      const table = yield* tenantTx.run(
        tenantId,
        withSql((sql) =>
          Effect.gen(function*() {
            if (kind === "dashboard") {
              const view = yield* queryDashboard(sql, tenantId, nowMs)
              return {
                header: ["指标", "数值", "说明"],
                rows: view.metrics.map((metric) => [metric.label, metric.value, metric.desc])
              }
            }
            if (kind === "products") {
              const productRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT p.title, COALESCE(c.name, '—') AS category_name, p.status,
                        p.updated_at_ms::double precision AS updated_at_ms,
                        (SELECT MIN(s.price_cents) FROM skus s
                         WHERE s.tenant_id = p.tenant_id AND s.product_id = p.id AND s.status = 'active') AS min_price_cents,
                        (SELECT COALESCE(SUM(i.on_hand), 0)::double precision
                         FROM skus s
                         JOIN inventory i ON i.tenant_id = s.tenant_id AND i.sku_id = s.id
                         WHERE s.tenant_id = p.tenant_id AND s.product_id = p.id AND s.status = 'active') AS total_stock
                 FROM products p
                 LEFT JOIN categories c ON c.id = p.category_id
                 WHERE p.tenant_id = $1
                 ORDER BY p.created_at_ms DESC, p.id ASC`,
                [tenantId]
              )
              return {
                header: ["商品名称", "类目", "售价", "库存", "状态", "更新时间"],
                rows: productRows.map((row) => {
                  const minPrice = nullableNum(row["min_price_cents"])
                  return [
                    str(row["title"]),
                    str(row["category_name"]),
                    minPrice === null ? "-" : (minPrice / 100).toFixed(2),
                    String(num(row["total_stock"])),
                    str(row["status"]),
                    formatDateTime(num(row["updated_at_ms"]))
                  ]
                })
              }
            }
            if (kind === "orders") {
              const orderRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT order_no, customer_id, payable_cents, status,
                        created_at_ms::double precision AS created_at_ms
                 FROM orders
                 WHERE tenant_id = $1
                 ORDER BY created_at_ms DESC, id ASC`,
                [tenantId]
              )
              const names = yield* loadUserNames(orderRows.map((row) => str(row["customer_id"])))
              return {
                header: ["订单号", "买家", "金额", "状态", "下单时间"],
                rows: orderRows.map((row) => [
                  str(row["order_no"]),
                  names.get(str(row["customer_id"])) ?? "—",
                  (num(row["payable_cents"]) / 100).toFixed(2),
                  str(row["status"]),
                  formatDateTime(num(row["created_at_ms"]))
                ])
              }
            }
            if (kind === "refunds") {
              const refundRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT id, order_id, reason, amount_cents, status
                 FROM refund_requests
                 WHERE tenant_id = $1
                 ORDER BY created_at_ms DESC, id ASC`,
                [tenantId]
              )
              return {
                header: ["售后单号", "订单号", "类型", "原因", "金额", "状态", "下一环节", "责任人"],
                rows: refundRows.map((row) => {
                  const reason = str(row["reason"])
                  const separatorIndex = reason.indexOf(" · ")
                  const type = separatorIndex >= 0 ? reason.slice(0, separatorIndex) : "—"
                  const detail = separatorIndex >= 0 ? reason.slice(separatorIndex + 3) : reason
                  return [
                    str(row["id"]),
                    str(row["order_id"]),
                    type,
                    detail,
                    (num(row["amount_cents"]) / 100).toFixed(2),
                    str(row["status"]),
                    "—",
                    "—"
                  ]
                })
              }
            }
            if (kind === "crm") {
              const crmRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT cp.customer_id, cp.phone, cp.level, cp.points, cp.tag,
                        COALESCE(o.total_spend, 0)::double precision AS total_spend,
                        COALESCE(o.order_count, 0)::int AS order_count
                 FROM merchant_crm_profiles cp
                 LEFT JOIN (
                   SELECT customer_id, SUM(payable_cents) AS total_spend, COUNT(*) AS order_count
                   FROM orders
                   WHERE tenant_id = $1 AND status NOT IN ('created', 'pending_payment', 'cancelled')
                   GROUP BY customer_id
                 ) o ON o.customer_id = cp.customer_id
                 WHERE cp.tenant_id = $1
                 ORDER BY cp.created_at_ms ASC, cp.id ASC`,
                [tenantId]
              )
              const names = yield* loadUserNames(crmRows.map((row) => str(row["customer_id"])))
              return {
                header: ["客户", "手机号", "等级", "积分", "累计消费", "下单数", "标签"],
                rows: crmRows.map((row) => [
                  names.get(str(row["customer_id"])) ?? "—",
                  str(row["phone"]),
                  str(row["level"]),
                  String(num(row["points"])),
                  (num(row["total_spend"]) / 100).toFixed(2),
                  String(num(row["order_count"])),
                  str(row["tag"])
                ])
              }
            }
            if (kind === "reviews") {
              const replyRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT review_id FROM merchant_review_replies WHERE tenant_id = $1`,
                [tenantId]
              )
              const repliedIds = new Set(replyRows.map((row) => str(row["review_id"])))
              const reviewRows = yield* platformDb.sql
                .unsafe<Record<string, unknown>>(
                  `SELECT r.id, r.customer_id, r.rating, r.content, r.product_id,
                          p.title AS product_title
                   FROM customer_reviews r
                   LEFT JOIN products p ON p.id = r.product_id AND p.tenant_id = r.merchant_tenant_id
                   WHERE r.merchant_tenant_id = $1
                   ORDER BY r.created_at_ms DESC, r.id ASC`,
                  [tenantId]
                )
                .pipe(Effect.mapError(asAppError))
              const names = yield* loadUserNames(reviewRows.map((row) => str(row["customer_id"])))
              return {
                header: ["客户", "评分", "内容", "商品", "状态"],
                rows: reviewRows.map((row) => [
                  names.get(str(row["customer_id"])) ?? "—",
                  String(num(row["rating"])),
                  str(row["content"]),
                  str(row["product_title"]),
                  repliedIds.has(str(row["id"])) ? "已回复" : "待回复"
                ])
              }
            }
            if (kind === "campaigns") {
              const campaignRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT name, type, start_at_ms::double precision AS start_at_ms,
                        end_at_ms::double precision AS end_at_ms, participants, gmv_cents, status
                 FROM merchant_campaigns
                 WHERE tenant_id = $1
                 ORDER BY sort ASC, created_at_ms DESC`,
                [tenantId]
              )
              return {
                header: ["活动名称", "类型", "时间", "参与人数", "带动成交", "状态"],
                rows: campaignRows.map((row) => {
                  const type = str(row["type"])
                  const status = str(row["status"])
                  return [
                    str(row["name"]),
                    CAMPAIGN_TYPE_LABELS[type] ?? type,
                    `${formatDateTime(num(row["start_at_ms"]))} - ${formatDateTime(num(row["end_at_ms"]))}`,
                    String(num(row["participants"])),
                    (num(row["gmv_cents"]) / 100).toFixed(2),
                    CAMPAIGN_STATUS_LABELS[status] ?? status
                  ]
                })
              }
            }
            if (kind === "purchases") {
              const purchaseRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT purchase_no, material, quantity_label, supplier_name, status, contract_no
                 FROM merchant_purchases
                 WHERE tenant_id = $1
                 ORDER BY sort ASC, created_at_ms DESC`,
                [tenantId]
              )
              return {
                header: ["单号", "物料", "数量", "供应商", "状态", "关联合同"],
                rows: purchaseRows.map((row) => [
                  str(row["purchase_no"]),
                  str(row["material"]),
                  str(row["quantity_label"]),
                  str(row["supplier_name"]),
                  str(row["status"]),
                  nullableStr(row["contract_no"]) ?? "—"
                ])
              }
            }
            if (kind === "contracts") {
              const contractRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT contract_no, counterparty, contract_type, amount_cents, sign_method, status
                 FROM merchant_contracts
                 WHERE tenant_id = $1
                 ORDER BY sort ASC, created_at_ms DESC`,
                [tenantId]
              )
              return {
                header: ["合同编号", "相对方", "类型", "金额", "签署方式", "状态"],
                rows: contractRows.map((row) => [
                  str(row["contract_no"]),
                  str(row["counterparty"]),
                  str(row["contract_type"]),
                  (num(row["amount_cents"]) / 100).toFixed(2),
                  str(row["sign_method"]),
                  str(row["status"])
                ])
              }
            }
            if (kind === "ledger") {
              const docRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT doc_no, account_type, dept, summary, status, amount_cents
                 FROM merchant_ledger_docs
                 WHERE tenant_id = $1
                 ORDER BY updated_at_ms DESC, id ASC`,
                [tenantId]
              )
              return {
                header: ["单据号", "台账类型", "部门", "摘要", "状态", "金额"],
                rows: docRows.map((row) => [
                  str(row["doc_no"]),
                  str(row["account_type"]),
                  str(row["dept"]),
                  str(row["summary"]),
                  str(row["status"]),
                  (num(row["amount_cents"]) / 100).toFixed(2)
                ])
              }
            }
            if (kind.startsWith("ledger-book:")) {
              const bookKey = kind.slice("ledger-book:".length)
              const docRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT doc_no, account_type, dept, summary, status, amount_cents
                 FROM merchant_ledger_docs
                 WHERE tenant_id = $1 AND book_key = $2
                 ORDER BY updated_at_ms DESC, id ASC`,
                [tenantId, bookKey]
              )
              return {
                header: ["单据号", "台账类型", "部门", "摘要", "状态", "金额"],
                rows: docRows.map((row) => [
                  str(row["doc_no"]),
                  str(row["account_type"]),
                  str(row["dept"]),
                  str(row["summary"]),
                  str(row["status"]),
                  (num(row["amount_cents"]) / 100).toFixed(2)
                ])
              }
            }
            if (kind.startsWith("ledger-account:")) {
              const accountId = kind.slice("ledger-account:".length)
              const docRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT doc_no, account_type, dept, summary, status, amount_cents
                 FROM merchant_ledger_docs
                 WHERE tenant_id = $1 AND account_id = $2
                 ORDER BY updated_at_ms DESC, id ASC`,
                [tenantId, accountId]
              )
              return {
                header: ["单据号", "台账类型", "部门", "摘要", "状态", "金额"],
                rows: docRows.map((row) => [
                  str(row["doc_no"]),
                  str(row["account_type"]),
                  str(row["dept"]),
                  str(row["summary"]),
                  str(row["status"]),
                  (num(row["amount_cents"]) / 100).toFixed(2)
                ])
              }
            }
            if (kind === "templates") {
              const templateRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT name, category, applies_to, fields, enabled, version
                 FROM merchant_doc_templates
                 WHERE tenant_id = $1
                 ORDER BY sort ASC`,
                [tenantId]
              )
              return {
                header: ["模板名称", "分类", "适用范围", "字段", "启用", "版本"],
                rows: templateRows.map((row) => {
                  const fields = parseDocFields(row["fields"])
                  return [
                    str(row["name"]),
                    str(row["category"]),
                    str(row["applies_to"]),
                    fields.length === 0 ? "—" : fields.map((field) => field.label).join("、"),
                    bool(row["enabled"]) ? "启用" : "停用",
                    String(num(row["version"]))
                  ]
                })
              }
            }
            if (kind === "collab") {
              const collabRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT doc_no, type, chain, current_node, next_node, owner, stay_label, status
                 FROM merchant_collab_items
                 WHERE tenant_id = $1
                 ORDER BY sort ASC, created_at_ms ASC`,
                [tenantId]
              )
              return {
                header: ["单据号", "类型", "协作链路", "当前节点", "下一节点", "责任人", "停留", "状态"],
                rows: collabRows.map((row) => [
                  str(row["doc_no"]),
                  str(row["type"]),
                  str(row["chain"]),
                  str(row["current_node"]),
                  str(row["next_node"]),
                  str(row["owner"]),
                  str(row["stay_label"]),
                  str(row["status"])
                ])
              }
            }
            if (kind === "offline") {
              const offlineRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT doc_no, dept, subject, occurred_label, reason, proof, owner, status
                 FROM merchant_offline_records
                 WHERE tenant_id = $1
                 ORDER BY created_at_ms DESC, id DESC`,
                [tenantId]
              )
              return {
                header: ["单据号", "部门", "事项", "发生时间", "原因", "凭证", "责任人", "状态"],
                rows: offlineRows.map((row) => [
                  str(row["doc_no"]),
                  str(row["dept"]),
                  str(row["subject"]),
                  str(row["occurred_label"]),
                  str(row["reason"]),
                  str(row["proof"]),
                  str(row["owner"]),
                  str(row["status"])
                ])
              }
            }
            if (kind === "subaccounts") {
              const subRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT name, username, role, status
                 FROM merchant_subaccounts
                 WHERE tenant_id = $1
                 ORDER BY created_at_ms ASC`,
                [tenantId]
              )
              return {
                header: ["姓名", "账号", "角色", "状态"],
                rows: subRows.map((row) => {
                  const role = str(row["role"])
                  return [
                    str(row["name"]),
                    str(row["username"]),
                    ROLE_LABELS[role] ?? role,
                    str(row["status"]) === "active" ? "启用" : "停用"
                  ]
                })
              }
            }
            if (kind === "finance") {
              const statementRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT business_date, amount_cents, status
                 FROM settlement_statements
                 WHERE tenant_id = $1
                 ORDER BY business_date DESC, id ASC`,
                [tenantId]
              )
              return {
                header: ["账期", "订单笔数", "成交额", "退款", "佣金", "应结金额", "状态"],
                rows: statementRows.map((row) => {
                  const amount = (num(row["amount_cents"]) / 100).toFixed(2)
                  const status = str(row["status"])
                  return [
                    str(row["business_date"]),
                    "—",
                    amount,
                    "—",
                    "—",
                    amount,
                    status === "pending" ? "待结算" : status === "confirmed" ? "已结算" : status
                  ]
                })
              }
            }
            return yield* new ValidationError({ message: `unsupported export kind: ${kind}` })
          })
        )
      )
      const response: ExportCsvResponse = {
        kind,
        filename: `${exportFilenameBase(kind)}_${compactDate(nowMs)}.csv`,
        content: buildCsv(table.header, table.rows)
      }
      return response
    })

    const importProducts: CoreService["importProducts"] = Effect.fn("MerchantOpsCore.importProducts")(
      function*(ctx, input: ImportProductsInput) {
        yield* assertMerchantEndpoint(ctx)
        yield* authorize(audit, ctx, "catalog.manage", {
          action: "catalog.import_products",
          objectType: "product",
          objectId: ctx.tenant.id
        })
        const raw = input.csv.replace(/^\uFEFF/, "")
        if (raw.trim().length === 0) {
          return yield* new ValidationError({ message: "csv is required" })
        }
        const lines = raw.split(/\r?\n/)
        while (lines.length > 0 && (lines[lines.length - 1] ?? "").trim().length === 0) {
          lines.pop()
        }
        const headerCells = lines.length > 0 ? parseCsvLine(lines[0] ?? "").map((cell) => cell.trim()) : []
        const headerValid =
          headerCells[0] === "商品名称" &&
          headerCells.includes("类目") &&
          headerCells.includes("售价") &&
          headerCells.includes("库存")
        if (!headerValid || lines.length < 2) {
          const result: ImportProductsResult = {
            createdCount: 0,
            errors: [{ row: 1, message: "CSV 表头需为：商品名称,类目,售价,库存,商品卖点" }]
          }
          return result
        }
        return yield* tenantTx.run(
          ctx.tenant.id,
          withSql((sql) =>
            Effect.gen(function*() {
              const tenantId = ctx.tenant.id
              const nowMs = yield* Clock.currentTimeMillis
              const categoryRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT id, name FROM categories WHERE active = true`,
                []
              )
              const categoryMap = new Map<string, string>()
              for (const row of categoryRows) {
                const name = str(row["name"]).trim()
                if (!categoryMap.has(name)) categoryMap.set(name, str(row["id"]))
              }
              const warehouseRows = yield* sql.unsafe<Record<string, unknown>>(
                `SELECT id FROM warehouses WHERE tenant_id = $1 AND code = 'WH-DEFAULT'`,
                [tenantId]
              )
              let warehouseId = warehouseRows[0] === undefined ? "" : str(warehouseRows[0]["id"])
              if (warehouseId.length === 0) {
                warehouseId = randomUUID()
                yield* sql`
                  INSERT INTO warehouses (id, tenant_id, code, name, created_at_ms)
                  VALUES (${warehouseId}, ${tenantId}, 'WH-DEFAULT', '默认仓', ${nowMs})
                `
              }
              let createdCount = 0
              const errors: ImportProductError[] = []
              for (let index = 1; index < lines.length; index += 1) {
                const rowNumber = index + 1
                const cells = parseCsvLine(lines[index] ?? "")
                const name = (cells[0] ?? "").trim()
                const categoryName = (cells[1] ?? "").trim()
                const priceText = (cells[2] ?? "").trim()
                const stockText = (cells[3] ?? "").trim()
                const sellPoint = (cells[4] ?? "").trim()
                if (name.length === 0) {
                  errors.push({ row: rowNumber, message: "商品名称不能为空" })
                  continue
                }
                const categoryId = categoryMap.get(categoryName)
                if (categoryId === undefined) {
                  errors.push({ row: rowNumber, message: `类目不存在：${categoryName}` })
                  continue
                }
                const price = Number(priceText)
                if (!Number.isFinite(price) || price <= 0) {
                  errors.push({ row: rowNumber, message: "售价格式不正确" })
                  continue
                }
                const stock = Number(stockText)
                if (!Number.isInteger(stock) || stock < 0) {
                  errors.push({ row: rowNumber, message: "库存格式不正确" })
                  continue
                }
                const priceCents = Math.round(price * 100)
                const productId = randomUUID()
                const skuId = randomUUID()
                yield* sql`
                  INSERT INTO products (
                    id, tenant_id, title, description, status, review_note, category_id,
                    idempotency_key, created_at_ms, updated_at_ms
                  ) VALUES (
                    ${productId}, ${tenantId}, ${name}, ${sellPoint}, 'draft', NULL,
                    ${categoryId}, ${`import:${productId}`}, ${nowMs}, ${nowMs}
                  )
                `
                yield* sql`
                  INSERT INTO skus (
                    id, tenant_id, product_id, code, name, price_cents, currency, status,
                    created_at_ms, updated_at_ms
                  ) VALUES (
                    ${skuId}, ${tenantId}, ${productId}, ${`SKU-${productId.slice(0, 8)}`},
                    '默认规格', ${priceCents}, 'CNY', 'active', ${nowMs}, ${nowMs}
                  )
                `
                yield* sql`
                  INSERT INTO inventory (tenant_id, sku_id, warehouse_id, on_hand, reserved, available)
                  VALUES (${tenantId}, ${skuId}, ${warehouseId}, ${stock}, 0, ${stock})
                `
                createdCount += 1
              }
              const result: ImportProductsResult = { createdCount, errors }
              return result
            })
          )
        )
      }
    )

    const service: CoreService = {
      getDashboard,
      toggleTodo,
      getMyCenter,
      updateMyProfile,
      createMyRequest,
      withdrawMyRequest,
      createMyExpense,
      getCompleteness,
      remindCompleteness,
      getLedger,
      createLedgerDoc,
      updateLedgerDocStatus,
      createLedgerPeriod,
      advanceLedgerPeriod,
      getTemplates,
      createTemplate,
      updateTemplate,
      toggleTemplate,
      duplicateTemplate,
      getTemplateVersions,
      getCollab,
      createCollabItem,
      advanceCollabItem,
      getChatConversations,
      createChatConversation,
      getChatMessages,
      sendChatMessage,
      getOffline,
      createOfflineRecord,
      submitOfflineRecord,
      reviewOfflineRecord,
      getSubaccounts,
      createSubaccount,
      toggleSubaccount,
      resetSubaccountPassword,
      exportCsv,
      importProducts
    }
    return MerchantOpsCoreService.of(service)
  })
)
