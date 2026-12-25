import { Schema } from "effect"

export const MerchantMetric = Schema.Struct({
  label: Schema.String,
  value: Schema.String,
  desc: Schema.String
})
export type MerchantMetric = typeof MerchantMetric.Type

export const DashboardTodo = Schema.Struct({
  id: Schema.String,
  icon: Schema.String,
  title: Schema.String,
  detail: Schema.String,
  timeLabel: Schema.String,
  done: Schema.Boolean
})
export type DashboardTodo = typeof DashboardTodo.Type

export const DashboardHotProduct = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  skuLabel: Schema.String,
  category: Schema.String,
  todaySales: Schema.String,
  stockLabel: Schema.String,
  status: Schema.String
})
export type DashboardHotProduct = typeof DashboardHotProduct.Type

export const DashboardTrendPoint = Schema.Struct({
  dateLabel: Schema.String,
  amountCents: Schema.Int
})
export type DashboardTrendPoint = typeof DashboardTrendPoint.Type

export const DashboardView = Schema.Struct({
  dateLabel: Schema.String,
  storeStatus: Schema.String,
  metrics: Schema.Array(MerchantMetric),
  trend: Schema.Array(DashboardTrendPoint),
  todos: Schema.Array(DashboardTodo),
  hotProducts: Schema.Array(DashboardHotProduct)
})
export type DashboardView = typeof DashboardView.Type

export const ToggleTodoInput = Schema.Struct({
  done: Schema.Boolean
})
export type ToggleTodoInput = typeof ToggleTodoInput.Type

export const MyProfile = Schema.Struct({
  name: Schema.String,
  employeeNo: Schema.String,
  dept: Schema.String,
  position: Schema.String,
  joinedAt: Schema.String,
  employmentType: Schema.String,
  completenessPct: Schema.Int,
  phone: Schema.String,
  emergencyContact: Schema.String,
  bankCard: Schema.String,
  idDocs: Schema.String
})
export type MyProfile = typeof MyProfile.Type

export const MySummary = Schema.Struct({
  todoCount: Schema.Int,
  attendanceDays: Schema.Int,
  overtimeHours: Schema.Int,
  grossCents: Schema.Int,
  netCents: Schema.Int,
  pendingCount: Schema.Int
})
export type MySummary = typeof MySummary.Type

export const MyRequest = Schema.Struct({
  id: Schema.String,
  type: Schema.String,
  period: Schema.String,
  duration: Schema.String,
  status: Schema.String,
  createdAtMs: Schema.Number
})
export type MyRequest = typeof MyRequest.Type

export const MyExpense = Schema.Struct({
  id: Schema.String,
  docNo: Schema.String,
  reason: Schema.String,
  amountCents: Schema.Int,
  status: Schema.String,
  createdAtMs: Schema.Number
})
export type MyExpense = typeof MyExpense.Type

export const MyPayslip = Schema.Struct({
  id: Schema.String,
  month: Schema.String,
  baseCents: Schema.Int,
  pieceCents: Schema.Int,
  overtimeCents: Schema.Int,
  allowanceCents: Schema.Int,
  deductionCents: Schema.Int,
  grossCents: Schema.Int,
  netCents: Schema.Int
})
export type MyPayslip = typeof MyPayslip.Type

export const MyContract = Schema.Struct({
  title: Schema.String,
  term: Schema.String,
  status: Schema.String,
  note: Schema.String
})
export type MyContract = typeof MyContract.Type

export const MyCenterView = Schema.Struct({
  profile: MyProfile,
  summary: MySummary,
  requests: Schema.Array(MyRequest),
  expenses: Schema.Array(MyExpense),
  payslips: Schema.Array(MyPayslip),
  contract: MyContract
})
export type MyCenterView = typeof MyCenterView.Type

export const UpdateMyProfileInput = Schema.Struct({
  name: Schema.String,
  phone: Schema.String,
  emergencyContact: Schema.String,
  bankCard: Schema.String,
  idDocs: Schema.String
})
export type UpdateMyProfileInput = typeof UpdateMyProfileInput.Type

export const CreateMyRequestInput = Schema.Struct({
  type: Schema.String,
  period: Schema.String,
  duration: Schema.optional(Schema.String)
})
export type CreateMyRequestInput = typeof CreateMyRequestInput.Type

export const CreateMyExpenseInput = Schema.Struct({
  reason: Schema.String,
  amountCents: Schema.Int
})
export type CreateMyExpenseInput = typeof CreateMyExpenseInput.Type

export const CompletenessDept = Schema.Struct({
  id: Schema.String,
  dept: Schema.String,
  pendingCount: Schema.Int,
  metricPct: Schema.Int,
  totalCount: Schema.Int,
  owner: Schema.String,
  items: Schema.Array(Schema.String)
})
export type CompletenessDept = typeof CompletenessDept.Type

export const CompletenessItem = Schema.Struct({
  id: Schema.String,
  dept: Schema.String,
  item: Schema.String,
  owner: Schema.String,
  status: Schema.String,
  lastRemindedAtMs: Schema.NullOr(Schema.Number)
})
export type CompletenessItem = typeof CompletenessItem.Type

export const CompletenessView = Schema.Struct({
  kpis: Schema.Array(MerchantMetric),
  depts: Schema.Array(CompletenessDept),
  items: Schema.Array(CompletenessItem),
  note: Schema.String
})
export type CompletenessView = typeof CompletenessView.Type

export const LedgerBookAccount = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  recordCount: Schema.Int,
  columns: Schema.Array(Schema.String)
})
export type LedgerBookAccount = typeof LedgerBookAccount.Type

export const LedgerBook = Schema.Struct({
  id: Schema.String,
  bookKey: Schema.String,
  bookName: Schema.String,
  note: Schema.String,
  accounts: Schema.Array(LedgerBookAccount)
})
export type LedgerBook = typeof LedgerBook.Type

export const LedgerDoc = Schema.Struct({
  id: Schema.String,
  docNo: Schema.String,
  accountType: Schema.String,
  bookName: Schema.String,
  bookKey: Schema.String,
  dept: Schema.String,
  summary: Schema.String,
  status: Schema.String,
  period: Schema.String,
  amountCents: Schema.Int,
  rowData: Schema.Array(Schema.String),
  createdAtMs: Schema.Number,
  updatedAtMs: Schema.Number
})
export type LedgerDoc = typeof LedgerDoc.Type

export const LedgerPeriod = Schema.Struct({
  id: Schema.String,
  period: Schema.String,
  status: Schema.String,
  note: Schema.String
})
export type LedgerPeriod = typeof LedgerPeriod.Type

export const LedgerRule = Schema.Struct({
  mark: Schema.String,
  title: Schema.String,
  detail: Schema.String
})
export type LedgerRule = typeof LedgerRule.Type

export const LedgerView = Schema.Struct({
  kpis: Schema.Array(MerchantMetric),
  books: Schema.Array(LedgerBook),
  docs: Schema.Array(LedgerDoc),
  periods: Schema.Array(LedgerPeriod),
  rules: Schema.Array(LedgerRule)
})
export type LedgerView = typeof LedgerView.Type

export const CreateLedgerDocInput = Schema.Struct({
  bookKey: Schema.String,
  accountType: Schema.String,
  summary: Schema.String,
  amountCents: Schema.Int
})
export type CreateLedgerDocInput = typeof CreateLedgerDocInput.Type

export const UpdateLedgerDocStatusInput = Schema.Struct({
  status: Schema.String
})
export type UpdateLedgerDocStatusInput = typeof UpdateLedgerDocStatusInput.Type

export const CreateLedgerPeriodInput = Schema.Struct({
  period: Schema.String
})
export type CreateLedgerPeriodInput = typeof CreateLedgerPeriodInput.Type

export const DocTemplateField = Schema.Struct({
  label: Schema.String,
  type: Schema.String
})
export type DocTemplateField = typeof DocTemplateField.Type

export const DocTemplate = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  category: Schema.String,
  appliesTo: Schema.String,
  fields: Schema.Array(DocTemplateField),
  enabled: Schema.Boolean,
  editLock: Schema.Boolean,
  versionLog: Schema.Boolean,
  autoArchive: Schema.Boolean,
  allowExport: Schema.Boolean,
  version: Schema.Int,
  updatedAtMs: Schema.Number
})
export type DocTemplate = typeof DocTemplate.Type

export const DocTemplatesResponse = Schema.Struct({
  templates: Schema.Array(DocTemplate)
})
export type DocTemplatesResponse = typeof DocTemplatesResponse.Type

export const CreateDocTemplateInput = Schema.Struct({
  name: Schema.String,
  category: Schema.String,
  appliesTo: Schema.String,
  fields: Schema.Array(DocTemplateField),
  editLock: Schema.optional(Schema.Boolean),
  versionLog: Schema.optional(Schema.Boolean),
  autoArchive: Schema.optional(Schema.Boolean),
  allowExport: Schema.optional(Schema.Boolean)
})
export type CreateDocTemplateInput = typeof CreateDocTemplateInput.Type

export const UpdateDocTemplateInput = Schema.Struct({
  name: Schema.optional(Schema.String),
  category: Schema.optional(Schema.String),
  appliesTo: Schema.optional(Schema.String),
  fields: Schema.optional(Schema.Array(DocTemplateField)),
  enabled: Schema.optional(Schema.Boolean),
  editLock: Schema.optional(Schema.Boolean),
  versionLog: Schema.optional(Schema.Boolean),
  autoArchive: Schema.optional(Schema.Boolean),
  allowExport: Schema.optional(Schema.Boolean)
})
export type UpdateDocTemplateInput = typeof UpdateDocTemplateInput.Type

export const DocTemplateVersion = Schema.Struct({
  id: Schema.String,
  templateId: Schema.String,
  version: Schema.Int,
  note: Schema.String,
  changedBy: Schema.String,
  createdAtMs: Schema.Number
})
export type DocTemplateVersion = typeof DocTemplateVersion.Type

export const DocTemplateVersionsResponse = Schema.Struct({
  versions: Schema.Array(DocTemplateVersion)
})
export type DocTemplateVersionsResponse = typeof DocTemplateVersionsResponse.Type

export const CollabItem = Schema.Struct({
  id: Schema.String,
  docNo: Schema.String,
  type: Schema.String,
  chain: Schema.String,
  currentNode: Schema.String,
  nextNode: Schema.String,
  owner: Schema.String,
  stayLabel: Schema.String,
  status: Schema.String,
  overdue: Schema.Boolean
})
export type CollabItem = typeof CollabItem.Type

export const CollabView = Schema.Struct({
  kpis: Schema.Array(MerchantMetric),
  items: Schema.Array(CollabItem)
})
export type CollabView = typeof CollabView.Type

export const CreateCollabItemInput = Schema.Struct({
  docNo: Schema.String,
  type: Schema.String,
  chain: Schema.String,
  currentNode: Schema.String,
  nextNode: Schema.String,
  owner: Schema.String
})
export type CreateCollabItemInput = typeof CreateCollabItemInput.Type

export const AdvanceCollabInput = Schema.Struct({
  nextNode: Schema.String,
  owner: Schema.String,
  complete: Schema.optional(Schema.Boolean)
})
export type AdvanceCollabInput = typeof AdvanceCollabInput.Type

export const ChatConversation = Schema.Struct({
  id: Schema.String,
  kind: Schema.String,
  title: Schema.String,
  preview: Schema.String,
  timeLabel: Schema.String,
  unread: Schema.Int,
  memberCount: Schema.Int,
  meta: Schema.String
})
export type ChatConversation = typeof ChatConversation.Type

export const ChatMessage = Schema.Struct({
  id: Schema.String,
  conversationId: Schema.String,
  senderName: Schema.String,
  senderRole: Schema.String,
  content: Schema.String,
  timeLabel: Schema.String,
  mine: Schema.Boolean
})
export type ChatMessage = typeof ChatMessage.Type

export const ChatConversationsResponse = Schema.Struct({
  conversations: Schema.Array(ChatConversation)
})
export type ChatConversationsResponse = typeof ChatConversationsResponse.Type

export const ChatMessagesResponse = Schema.Struct({
  conversation: ChatConversation,
  messages: Schema.Array(ChatMessage)
})
export type ChatMessagesResponse = typeof ChatMessagesResponse.Type

export const CreateConversationInput = Schema.Struct({
  kind: Schema.String,
  title: Schema.String
})
export type CreateConversationInput = typeof CreateConversationInput.Type

export const SendChatMessageInput = Schema.Struct({
  content: Schema.String
})
export type SendChatMessageInput = typeof SendChatMessageInput.Type

export const OfflineDevice = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  detail: Schema.String,
  status: Schema.String
})
export type OfflineDevice = typeof OfflineDevice.Type

export const OfflineRule = Schema.Struct({
  id: Schema.String,
  dept: Schema.String,
  deptLabel: Schema.String,
  manualAction: Schema.String,
  entry: Schema.String,
  reviewer: Schema.String,
  requiredProof: Schema.String
})
export type OfflineRule = typeof OfflineRule.Type

export const OfflineRecord = Schema.Struct({
  id: Schema.String,
  docNo: Schema.String,
  dept: Schema.String,
  subject: Schema.String,
  occurredLabel: Schema.String,
  reason: Schema.String,
  proof: Schema.String,
  owner: Schema.String,
  status: Schema.String,
  createdAtMs: Schema.Number
})
export type OfflineRecord = typeof OfflineRecord.Type

export const OfflineView = Schema.Struct({
  kpis: Schema.Array(MerchantMetric),
  devices: Schema.Array(OfflineDevice),
  rules: Schema.Array(OfflineRule),
  records: Schema.Array(OfflineRecord)
})
export type OfflineView = typeof OfflineView.Type

export const CreateOfflineRecordInput = Schema.Struct({
  dept: Schema.String,
  subject: Schema.String,
  occurredLabel: Schema.optional(Schema.String),
  reason: Schema.String,
  proof: Schema.optional(Schema.String),
  owner: Schema.optional(Schema.String)
})
export type CreateOfflineRecordInput = typeof CreateOfflineRecordInput.Type

export const SubmitOfflineInput = Schema.Struct({
  proof: Schema.String
})
export type SubmitOfflineInput = typeof SubmitOfflineInput.Type

export const ReviewOfflineInput = Schema.Struct({
  decision: Schema.Literals(["approve", "reject"])
})
export type ReviewOfflineInput = typeof ReviewOfflineInput.Type

export const Subaccount = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  name: Schema.String,
  username: Schema.String,
  role: Schema.String,
  roleLabel: Schema.String,
  status: Schema.Literals(["active", "disabled"]),
  createdAtMs: Schema.Number
})
export type Subaccount = typeof Subaccount.Type

export const SubaccountRoleOption = Schema.Struct({
  role: Schema.String,
  label: Schema.String
})
export type SubaccountRoleOption = typeof SubaccountRoleOption.Type

export const SubaccountsResponse = Schema.Struct({
  subaccounts: Schema.Array(Subaccount),
  roleOptions: Schema.Array(SubaccountRoleOption)
})
export type SubaccountsResponse = typeof SubaccountsResponse.Type

export const CreateSubaccountInput = Schema.Struct({
  name: Schema.String,
  username: Schema.String,
  role: Schema.String,
  password: Schema.optional(Schema.String)
})
export type CreateSubaccountInput = typeof CreateSubaccountInput.Type

export const CrmMember = Schema.Struct({
  customerId: Schema.String,
  name: Schema.String,
  phoneMasked: Schema.String,
  level: Schema.String,
  points: Schema.Int,
  totalSpendCents: Schema.Int,
  lastOrderLabel: Schema.String,
  tag: Schema.String,
  orderCount: Schema.Int
})
export type CrmMember = typeof CrmMember.Type

export const CrmLevelRule = Schema.Struct({
  name: Schema.String,
  threshold: Schema.String,
  perk: Schema.String
})
export type CrmLevelRule = typeof CrmLevelRule.Type

export const CrmFollowup = Schema.Struct({
  id: Schema.String,
  customerId: Schema.String,
  kind: Schema.String,
  content: Schema.String,
  createdBy: Schema.String,
  createdAtMs: Schema.Number
})
export type CrmFollowup = typeof CrmFollowup.Type

export const CrmView = Schema.Struct({
  kpis: Schema.Array(MerchantMetric),
  members: Schema.Array(CrmMember),
  levels: Schema.Array(CrmLevelRule),
  followups: Schema.Array(CrmFollowup)
})
export type CrmView = typeof CrmView.Type

export const CreateCrmFollowupInput = Schema.Struct({
  content: Schema.String
})
export type CreateCrmFollowupInput = typeof CreateCrmFollowupInput.Type

export const SendMemberCouponInput = Schema.Struct({
  campaignId: Schema.optional(Schema.String)
})
export type SendMemberCouponInput = typeof SendMemberCouponInput.Type

export const CrmCouponGrant = Schema.Struct({
  id: Schema.String,
  customerId: Schema.String,
  campaignId: Schema.String,
  campaignName: Schema.String,
  createdAtMs: Schema.Number
})
export type CrmCouponGrant = typeof CrmCouponGrant.Type

export const ReviewItemView = Schema.Struct({
  id: Schema.String,
  customerName: Schema.String,
  rating: Schema.Int,
  content: Schema.String,
  productName: Schema.String,
  timeLabel: Schema.String,
  createdAtMs: Schema.Number,
  status: Schema.Literals(["replied", "pending"]),
  reply: Schema.NullOr(Schema.String),
  repliedAtMs: Schema.NullOr(Schema.Number)
})
export type ReviewItemView = typeof ReviewItemView.Type

export const ReviewSettings = Schema.Struct({
  autoReply: Schema.Boolean,
  autoReplyTemplate: Schema.String,
  updatedAtMs: Schema.Number
})
export type ReviewSettings = typeof ReviewSettings.Type

export const ReviewReasonStat = Schema.Struct({
  label: Schema.String,
  pct: Schema.Int,
  count: Schema.Int
})
export type ReviewReasonStat = typeof ReviewReasonStat.Type

export const ReviewsView = Schema.Struct({
  kpis: Schema.Array(MerchantMetric),
  reviews: Schema.Array(ReviewItemView),
  ratingDistribution: Schema.Array(ReviewReasonStat),
  negativeReasons: Schema.Array(ReviewReasonStat),
  settings: ReviewSettings
})
export type ReviewsView = typeof ReviewsView.Type

export const ReplyReviewInput = Schema.Struct({
  content: Schema.String
})
export type ReplyReviewInput = typeof ReplyReviewInput.Type

export const UpdateReviewSettingsInput = Schema.Struct({
  autoReply: Schema.Boolean,
  autoReplyTemplate: Schema.String
})
export type UpdateReviewSettingsInput = typeof UpdateReviewSettingsInput.Type

export const CampaignType = Schema.Literals(["coupon", "seckill", "groupbuy", "fullreduce"])
export type CampaignType = typeof CampaignType.Type

export const CampaignStatus = Schema.Literals(["draft", "scheduled", "active", "ended"])
export type CampaignStatus = typeof CampaignStatus.Type

export const CampaignTier = Schema.Struct({
  thresholdCents: Schema.Int,
  discountCents: Schema.Int
})
export type CampaignTier = typeof CampaignTier.Type

export const CampaignRule = Schema.Struct({
  thresholdCents: Schema.optional(Schema.Int),
  discountCents: Schema.optional(Schema.Int),
  discountBps: Schema.optional(Schema.Int),
  priceCents: Schema.optional(Schema.Int),
  productId: Schema.optional(Schema.String),
  productName: Schema.optional(Schema.String),
  skuId: Schema.optional(Schema.String),
  groupSize: Schema.optional(Schema.Int),
  limitPerUser: Schema.optional(Schema.Int),
  maxUses: Schema.optional(Schema.Int),
  tiers: Schema.optional(Schema.Array(CampaignTier))
})
export type CampaignRule = typeof CampaignRule.Type

export const Campaign = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  type: CampaignType,
  typeLabel: Schema.String,
  status: CampaignStatus,
  statusLabel: Schema.String,
  description: Schema.String,
  startAtMs: Schema.Number,
  endAtMs: Schema.Number,
  timeLabel: Schema.String,
  rule: CampaignRule,
  participants: Schema.Int,
  gmvCents: Schema.Int
})
export type Campaign = typeof Campaign.Type

export const CampaignTemplate = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  type: CampaignType,
  typeLabel: Schema.String,
  description: Schema.String,
  rule: CampaignRule
})
export type CampaignTemplate = typeof CampaignTemplate.Type

export const CampaignsView = Schema.Struct({
  summaryGmvCents: Schema.Int,
  summarySharePct: Schema.Int,
  activeCounts: Schema.Struct({
    coupon: Schema.Int,
    seckill: Schema.Int,
    groupbuy: Schema.Int,
    fullreduce: Schema.Int
  }),
  campaigns: Schema.Array(Campaign),
  templates: Schema.Array(CampaignTemplate)
})
export type CampaignsView = typeof CampaignsView.Type

export const CreateCampaignInput = Schema.Struct({
  name: Schema.String,
  type: CampaignType,
  description: Schema.optional(Schema.String),
  startAtMs: Schema.Number,
  endAtMs: Schema.Number,
  rule: CampaignRule,
  activate: Schema.optional(Schema.Boolean)
})
export type CreateCampaignInput = typeof CreateCampaignInput.Type

export const UpdateCampaignInput = Schema.Struct({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  startAtMs: Schema.optional(Schema.Number),
  endAtMs: Schema.optional(Schema.Number),
  rule: Schema.optional(CampaignRule)
})
export type UpdateCampaignInput = typeof UpdateCampaignInput.Type

export const UpdateCampaignStatusInput = Schema.Struct({
  status: CampaignStatus
})
export type UpdateCampaignStatusInput = typeof UpdateCampaignStatusInput.Type

export const Supplier = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  category: Schema.String,
  terms: Schema.String,
  rating: Schema.String,
  status: Schema.String,
  contractSigned: Schema.Boolean
})
export type Supplier = typeof Supplier.Type

export const Purchase = Schema.Struct({
  id: Schema.String,
  purchaseNo: Schema.String,
  material: Schema.String,
  quantityLabel: Schema.String,
  supplierId: Schema.String,
  supplierName: Schema.String,
  status: Schema.String,
  tracking: Schema.String,
  inboundNote: Schema.String,
  amountCents: Schema.Int,
  contractNo: Schema.NullOr(Schema.String),
  createdAtMs: Schema.Number
})
export type Purchase = typeof Purchase.Type

export const PurchasesView = Schema.Struct({
  kpis: Schema.Array(MerchantMetric),
  purchases: Schema.Array(Purchase),
  suppliers: Schema.Array(Supplier)
})
export type PurchasesView = typeof PurchasesView.Type

export const CreatePurchaseInput = Schema.Struct({
  material: Schema.String,
  quantityLabel: Schema.String,
  supplierId: Schema.String,
  amountCents: Schema.Int
})
export type CreatePurchaseInput = typeof CreatePurchaseInput.Type

export const UpdatePurchaseStatusInput = Schema.Struct({
  status: Schema.String,
  tracking: Schema.optional(Schema.String)
})
export type UpdatePurchaseStatusInput = typeof UpdatePurchaseStatusInput.Type

export const CreateSupplierInput = Schema.Struct({
  name: Schema.String,
  category: Schema.String,
  terms: Schema.String,
  rating: Schema.optional(Schema.String)
})
export type CreateSupplierInput = typeof CreateSupplierInput.Type

export const ContractStatus = Schema.Literals([
  "draft",
  "dept_review",
  "finance_review",
  "boss_review",
  "pending_sign",
  "active",
  "rejected",
  "expired"
])
export type ContractStatus = typeof ContractStatus.Type

export const ContractEvent = Schema.Struct({
  id: Schema.String,
  action: Schema.String,
  detail: Schema.String,
  actorName: Schema.String,
  createdAtMs: Schema.Number
})
export type ContractEvent = typeof ContractEvent.Type

export const Contract = Schema.Struct({
  id: Schema.String,
  contractNo: Schema.String,
  counterparty: Schema.String,
  contractType: Schema.String,
  amountCents: Schema.Int,
  signMethod: Schema.String,
  status: ContractStatus,
  statusLabel: Schema.String,
  quotaReserved: Schema.Boolean,
  effectiveAtMs: Schema.NullOr(Schema.Number),
  expiresAtMs: Schema.NullOr(Schema.Number),
  signedAtMs: Schema.NullOr(Schema.Number),
  updatedAtMs: Schema.Number,
  events: Schema.Array(ContractEvent)
})
export type Contract = typeof Contract.Type

export const ContractTemplate = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  contractType: Schema.String,
  description: Schema.String
})
export type ContractTemplate = typeof ContractTemplate.Type

export const ContractQuota = Schema.Struct({
  total: Schema.Int,
  used: Schema.Int,
  remaining: Schema.Int
})
export type ContractQuota = typeof ContractQuota.Type

export const ContractStats = Schema.Struct({
  activeCount: Schema.Int,
  pendingSignCount: Schema.Int,
  expiringSoonCount: Schema.Int,
  monthSignedCount: Schema.Int,
  savedAmountCents: Schema.Int,
  avgHoursLabel: Schema.String
})
export type ContractStats = typeof ContractStats.Type

export const ContractsView = Schema.Struct({
  quota: ContractQuota,
  stats: ContractStats,
  contracts: Schema.Array(Contract),
  templates: Schema.Array(ContractTemplate)
})
export type ContractsView = typeof ContractsView.Type

export const CreateContractInput = Schema.Struct({
  counterparty: Schema.String,
  contractType: Schema.String,
  amountCents: Schema.Int,
  signMethod: Schema.Literals(["电子签", "纸质"]),
  expiresInDays: Schema.optional(Schema.Int)
})
export type CreateContractInput = typeof CreateContractInput.Type

export const ContractActionInput = Schema.Struct({
  action: Schema.Literals([
    "submit",
    "dept_approve",
    "finance_approve",
    "boss_approve",
    "sign",
    "reject",
    "remind"
  ])
})
export type ContractActionInput = typeof ContractActionInput.Type

export const ShopSettingsProfile = Schema.Struct({
  displayName: Schema.String,
  announcement: Schema.String,
  mainCategory: Schema.String,
  intro: Schema.String,
  businessStatus: Schema.String,
  deliveryScope: Schema.String,
  theme: Schema.String,
  carouselCount: Schema.Int,
  carouselNote: Schema.String,
  categories: Schema.Array(Schema.String)
})
export type ShopSettingsProfile = typeof ShopSettingsProfile.Type

export const NotificationSettings = Schema.Struct({
  newOrder: Schema.Boolean,
  afterSale: Schema.Boolean,
  contractExpiry: Schema.Boolean
})
export type NotificationSettings = typeof NotificationSettings.Type

export const QualificationItem = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  statusLabel: Schema.String,
  note: Schema.String,
  tone: Schema.Literals(["ok", "warn"])
})
export type QualificationItem = typeof QualificationItem.Type

export const SettingsView = Schema.Struct({
  profile: ShopSettingsProfile,
  notifications: NotificationSettings,
  qualifications: Schema.Array(QualificationItem),
  qualificationStatusLabel: Schema.String,
  completenessPct: Schema.Int
})
export type SettingsView = typeof SettingsView.Type

export const UpdateSettingsProfileInput = Schema.Struct({
  displayName: Schema.String,
  announcement: Schema.String,
  mainCategory: Schema.String,
  intro: Schema.String,
  businessStatus: Schema.String,
  deliveryScope: Schema.String,
  theme: Schema.String
})
export type UpdateSettingsProfileInput = typeof UpdateSettingsProfileInput.Type

export const UpdateNotificationSettingsInput = Schema.Struct({
  newOrder: Schema.Boolean,
  afterSale: Schema.Boolean,
  contractExpiry: Schema.Boolean
})
export type UpdateNotificationSettingsInput = typeof UpdateNotificationSettingsInput.Type

export const StorefrontActivityBadge = Schema.Struct({
  campaignId: Schema.String,
  campaignType: CampaignType,
  label: Schema.String,
  priceCents: Schema.NullOr(Schema.Int)
})
export type StorefrontActivityBadge = typeof StorefrontActivityBadge.Type

export const StorefrontCouponOffer = Schema.Struct({
  campaignId: Schema.String,
  name: Schema.String,
  description: Schema.String,
  type: CampaignType,
  rule: CampaignRule,
  endAtMs: Schema.Number,
  claimed: Schema.Boolean
})
export type StorefrontCouponOffer = typeof StorefrontCouponOffer.Type

export const StorefrontGroupBuyOffer = Schema.Struct({
  campaignId: Schema.String,
  groupBuyId: Schema.String,
  name: Schema.String,
  productId: Schema.String,
  priceCents: Schema.Int,
  groupSize: Schema.Int,
  memberCount: Schema.Int,
  status: Schema.String
})
export type StorefrontGroupBuyOffer = typeof StorefrontGroupBuyOffer.Type

export const StorefrontActivityView = Schema.Struct({
  coupons: Schema.Array(StorefrontCouponOffer),
  groupBuys: Schema.Array(StorefrontGroupBuyOffer)
})
export type StorefrontActivityView = typeof StorefrontActivityView.Type

export const ClaimCouponInput = Schema.Struct({
  campaignId: Schema.String
})
export type ClaimCouponInput = typeof ClaimCouponInput.Type

export const CouponGrantView = Schema.Struct({
  id: Schema.String,
  campaignId: Schema.String,
  campaignName: Schema.String,
  code: Schema.String,
  status: Schema.String
})
export type CouponGrantView = typeof CouponGrantView.Type

export const JoinGroupBuyInput = Schema.Struct({
  groupBuyId: Schema.String
})
export type JoinGroupBuyInput = typeof JoinGroupBuyInput.Type

export const GroupBuyJoinResult = Schema.Struct({
  groupBuyId: Schema.String,
  campaignId: Schema.String,
  memberCount: Schema.Int,
  requiredCount: Schema.Int,
  status: Schema.String
})
export type GroupBuyJoinResult = typeof GroupBuyJoinResult.Type

export const StorefrontPromoView = Schema.Struct({
  badges: Schema.Array(StorefrontActivityBadge),
  coupons: Schema.Array(StorefrontCouponOffer),
  groupBuys: Schema.Array(StorefrontGroupBuyOffer)
})
export type StorefrontPromoView = typeof StorefrontPromoView.Type

export const ExportCsvResponse = Schema.Struct({
  kind: Schema.String,
  filename: Schema.String,
  content: Schema.String
})
export type ExportCsvResponse = typeof ExportCsvResponse.Type

export const ImportProductsInput = Schema.Struct({
  csv: Schema.String
})
export type ImportProductsInput = typeof ImportProductsInput.Type

export const ImportProductError = Schema.Struct({
  row: Schema.Int,
  message: Schema.String
})
export type ImportProductError = typeof ImportProductError.Type

export const ImportProductsResult = Schema.Struct({
  createdCount: Schema.Int,
  errors: Schema.Array(ImportProductError)
})
export type ImportProductsResult = typeof ImportProductsResult.Type
