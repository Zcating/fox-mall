import { Context, type Effect } from "effect"
import type { AppError } from "../domain/errors.ts"
import type { RequestContext } from "../domain/identity.ts"
import type {
  AdvanceCollabInput,
  Campaign,
  CampaignsView,
  ChatConversation,
  ChatConversationsResponse,
  ChatMessagesResponse,
  ClaimCouponInput,
  CollabItem,
  CollabView,
  CompletenessView,
  ContractActionInput,
  ContractsView,
  CouponGrantView,
  CreateCampaignInput,
  CreateCollabItemInput,
  CreateContractInput,
  CreateConversationInput,
  CreateCrmFollowupInput,
  CreateDocTemplateInput,
  CreateLedgerDocInput,
  CreateLedgerPeriodInput,
  CreateMyExpenseInput,
  CreateMyRequestInput,
  CreateOfflineRecordInput,
  CreatePurchaseInput,
  CreateSubaccountInput,
  CreateSupplierInput,
  CrmView,
  DashboardTodo,
  DashboardView,
  DocTemplate,
  DocTemplatesResponse,
  DocTemplateVersionsResponse,
  ExportCsvResponse,
  GroupBuyJoinResult,
  ImportProductsInput,
  ImportProductsResult,
  JoinGroupBuyInput,
  LedgerView,
  MyCenterView,
  OfflineView,
  PurchasesView,
  ReplyReviewInput,
  ReviewOfflineInput,
  ReviewsView,
  SendChatMessageInput,
  SendMemberCouponInput,
  SettingsView,
  StorefrontPromoView,
  SubaccountsResponse,
  SubmitOfflineInput,
  ToggleTodoInput,
  UpdateCampaignInput,
  UpdateCampaignStatusInput,
  UpdateDocTemplateInput,
  UpdateLedgerDocStatusInput,
  UpdateMyProfileInput,
  UpdateNotificationSettingsInput,
  UpdatePurchaseStatusInput,
  UpdateReviewSettingsInput,
  UpdateSettingsProfileInput
} from "../domain/merchantUi.ts"

export class MerchantOpsCoreService extends Context.Service<
  MerchantOpsCoreService,
  {
    getDashboard(ctx: RequestContext): Effect.Effect<DashboardView, AppError>
    toggleTodo(ctx: RequestContext, id: string, input: ToggleTodoInput): Effect.Effect<DashboardTodo, AppError>
    getMyCenter(ctx: RequestContext): Effect.Effect<MyCenterView, AppError>
    updateMyProfile(ctx: RequestContext, input: UpdateMyProfileInput): Effect.Effect<MyCenterView, AppError>
    createMyRequest(ctx: RequestContext, input: CreateMyRequestInput): Effect.Effect<MyCenterView, AppError>
    withdrawMyRequest(ctx: RequestContext, id: string): Effect.Effect<MyCenterView, AppError>
    createMyExpense(ctx: RequestContext, input: CreateMyExpenseInput): Effect.Effect<MyCenterView, AppError>
    getCompleteness(ctx: RequestContext): Effect.Effect<CompletenessView, AppError>
    remindCompleteness(ctx: RequestContext, id: string): Effect.Effect<CompletenessView, AppError>
    getLedger(ctx: RequestContext): Effect.Effect<LedgerView, AppError>
    createLedgerDoc(ctx: RequestContext, input: CreateLedgerDocInput): Effect.Effect<LedgerView, AppError>
    updateLedgerDocStatus(
      ctx: RequestContext,
      id: string,
      input: UpdateLedgerDocStatusInput
    ): Effect.Effect<LedgerView, AppError>
    createLedgerPeriod(ctx: RequestContext, input: CreateLedgerPeriodInput): Effect.Effect<LedgerView, AppError>
    advanceLedgerPeriod(ctx: RequestContext, id: string): Effect.Effect<LedgerView, AppError>
    getTemplates(ctx: RequestContext): Effect.Effect<DocTemplatesResponse, AppError>
    createTemplate(ctx: RequestContext, input: CreateDocTemplateInput): Effect.Effect<DocTemplate, AppError>
    updateTemplate(ctx: RequestContext, id: string, input: UpdateDocTemplateInput): Effect.Effect<DocTemplate, AppError>
    toggleTemplate(ctx: RequestContext, id: string): Effect.Effect<DocTemplate, AppError>
    duplicateTemplate(ctx: RequestContext, id: string): Effect.Effect<DocTemplate, AppError>
    getTemplateVersions(ctx: RequestContext, id: string): Effect.Effect<DocTemplateVersionsResponse, AppError>
    getCollab(ctx: RequestContext): Effect.Effect<CollabView, AppError>
    createCollabItem(ctx: RequestContext, input: CreateCollabItemInput): Effect.Effect<CollabItem, AppError>
    advanceCollabItem(ctx: RequestContext, id: string, input: AdvanceCollabInput): Effect.Effect<CollabItem, AppError>
    getChatConversations(ctx: RequestContext): Effect.Effect<ChatConversationsResponse, AppError>
    createChatConversation(ctx: RequestContext, input: CreateConversationInput): Effect.Effect<ChatConversation, AppError>
    getChatMessages(ctx: RequestContext, id: string): Effect.Effect<ChatMessagesResponse, AppError>
    sendChatMessage(
      ctx: RequestContext,
      id: string,
      input: SendChatMessageInput
    ): Effect.Effect<ChatMessagesResponse, AppError>
    getOffline(ctx: RequestContext): Effect.Effect<OfflineView, AppError>
    createOfflineRecord(ctx: RequestContext, input: CreateOfflineRecordInput): Effect.Effect<OfflineView, AppError>
    submitOfflineRecord(ctx: RequestContext, id: string, input: SubmitOfflineInput): Effect.Effect<OfflineView, AppError>
    reviewOfflineRecord(ctx: RequestContext, id: string, input: ReviewOfflineInput): Effect.Effect<OfflineView, AppError>
    getSubaccounts(ctx: RequestContext): Effect.Effect<SubaccountsResponse, AppError>
    createSubaccount(ctx: RequestContext, input: CreateSubaccountInput): Effect.Effect<SubaccountsResponse, AppError>
    toggleSubaccount(ctx: RequestContext, id: string): Effect.Effect<SubaccountsResponse, AppError>
    resetSubaccountPassword(ctx: RequestContext, id: string): Effect.Effect<SubaccountsResponse, AppError>
    exportCsv(ctx: RequestContext, kind: string): Effect.Effect<ExportCsvResponse, AppError>
    importProducts(ctx: RequestContext, input: ImportProductsInput): Effect.Effect<ImportProductsResult, AppError>
  }
>()("effect-ts/application/MerchantOpsCoreService") {}

export class MerchantOpsBizService extends Context.Service<
  MerchantOpsBizService,
  {
    getCrm(ctx: RequestContext): Effect.Effect<CrmView, AppError>
    createCrmFollowup(ctx: RequestContext, customerId: string, input: CreateCrmFollowupInput): Effect.Effect<CrmView, AppError>
    sendMemberCoupon(ctx: RequestContext, customerId: string, input: SendMemberCouponInput): Effect.Effect<CrmView, AppError>
    getReviews(ctx: RequestContext): Effect.Effect<ReviewsView, AppError>
    replyReview(ctx: RequestContext, id: string, input: ReplyReviewInput): Effect.Effect<ReviewsView, AppError>
    updateReviewSettings(ctx: RequestContext, input: UpdateReviewSettingsInput): Effect.Effect<ReviewsView, AppError>
    getCampaigns(ctx: RequestContext): Effect.Effect<CampaignsView, AppError>
    createCampaign(ctx: RequestContext, input: CreateCampaignInput): Effect.Effect<CampaignsView, AppError>
    updateCampaign(ctx: RequestContext, id: string, input: UpdateCampaignInput): Effect.Effect<CampaignsView, AppError>
    updateCampaignStatus(
      ctx: RequestContext,
      id: string,
      input: UpdateCampaignStatusInput
    ): Effect.Effect<CampaignsView, AppError>
    getPurchases(ctx: RequestContext): Effect.Effect<PurchasesView, AppError>
    createPurchase(ctx: RequestContext, input: CreatePurchaseInput): Effect.Effect<PurchasesView, AppError>
    updatePurchaseStatus(
      ctx: RequestContext,
      id: string,
      input: UpdatePurchaseStatusInput
    ): Effect.Effect<PurchasesView, AppError>
    createSupplier(ctx: RequestContext, input: CreateSupplierInput): Effect.Effect<PurchasesView, AppError>
    getContracts(ctx: RequestContext): Effect.Effect<ContractsView, AppError>
    createContract(ctx: RequestContext, input: CreateContractInput): Effect.Effect<ContractsView, AppError>
    contractAction(ctx: RequestContext, id: string, input: ContractActionInput): Effect.Effect<ContractsView, AppError>
    getSettings(ctx: RequestContext): Effect.Effect<SettingsView, AppError>
    updateSettingsProfile(ctx: RequestContext, input: UpdateSettingsProfileInput): Effect.Effect<SettingsView, AppError>
    updateNotificationSettings(
      ctx: RequestContext,
      input: UpdateNotificationSettingsInput
    ): Effect.Effect<SettingsView, AppError>
  }
>()("effect-ts/application/MerchantOpsBizService") {}

export class StorefrontPromoService extends Context.Service<
  StorefrontPromoService,
  {
    getPromos(customerId: string | undefined): Effect.Effect<StorefrontPromoView, AppError>
    claimCoupon(ctx: RequestContext, input: ClaimCouponInput): Effect.Effect<CouponGrantView, AppError>
    joinGroupBuy(ctx: RequestContext, input: JoinGroupBuyInput): Effect.Effect<GroupBuyJoinResult, AppError>
  }
>()("effect-ts/application/StorefrontPromoService") {}

export type { Campaign }
