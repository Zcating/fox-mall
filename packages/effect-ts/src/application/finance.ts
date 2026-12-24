import { Context, type Effect } from "effect"
import type { AppError } from "../domain/errors.ts"
import type { RequestContext } from "../domain/identity.ts"
import type {
  ApproveRefundRequestInput,
  RejectRefundRequestInput,
  RefundRequest,
  RefundRequestStatus
} from "../domain/commerce.ts"
import type {
  ApproveWithdrawalInput,
  CreateWithdrawalInput,
  MerchantBalance,
  RejectWithdrawalInput,
  SettlementStatement,
  SettlementStatus,
  Withdrawal,
  WithdrawalStatus
} from "../domain/finance.ts"

export class RefundRequestService extends Context.Service<
  RefundRequestService,
  {
    listMerchant(
      ctx: RequestContext,
      filter: { readonly status: RefundRequestStatus | undefined; readonly limit: number }
    ): Effect.Effect<ReadonlyArray<RefundRequest>, AppError>
    getMerchant(ctx: RequestContext, id: string): Effect.Effect<RefundRequest, AppError>
    approve(ctx: RequestContext, id: string, input: ApproveRefundRequestInput): Effect.Effect<RefundRequest, AppError>
    reject(ctx: RequestContext, id: string, input: RejectRefundRequestInput): Effect.Effect<RefundRequest, AppError>
  }
>()("effect-ts/application/RefundRequestService") {}

export class FinanceService extends Context.Service<
  FinanceService,
  {
    merchantBalance(ctx: RequestContext): Effect.Effect<MerchantBalance, AppError>
    listMerchantSettlements(
      ctx: RequestContext,
      filter: { readonly status: SettlementStatus | undefined }
    ): Effect.Effect<ReadonlyArray<SettlementStatement>, AppError>
    listMerchantWithdrawals(
      ctx: RequestContext,
      filter: { readonly status: WithdrawalStatus | undefined }
    ): Effect.Effect<ReadonlyArray<Withdrawal>, AppError>
    requestWithdrawal(ctx: RequestContext, input: CreateWithdrawalInput): Effect.Effect<Withdrawal, AppError>
    listPlatformSettlements(
      ctx: RequestContext,
      filter: { readonly status: SettlementStatus | undefined; readonly tenantId: string | undefined }
    ): Effect.Effect<ReadonlyArray<SettlementStatement>, AppError>
    confirmSettlement(ctx: RequestContext, id: string): Effect.Effect<SettlementStatement, AppError>
    listPlatformWithdrawals(
      ctx: RequestContext,
      filter: { readonly status: WithdrawalStatus | undefined; readonly tenantId: string | undefined }
    ): Effect.Effect<ReadonlyArray<Withdrawal>, AppError>
    approveWithdrawal(ctx: RequestContext, id: string, input: ApproveWithdrawalInput): Effect.Effect<Withdrawal, AppError>
    rejectWithdrawal(ctx: RequestContext, id: string, input: RejectWithdrawalInput): Effect.Effect<Withdrawal, AppError>
    issueSettlementForRun(input: {
      readonly tenantId: string
      readonly runId: string
      readonly businessDate: string
      readonly nowMs: number
    }): Effect.Effect<SettlementStatement | undefined, AppError>
  }
>()("effect-ts/application/FinanceService") {}

export class CustomerRefundRequestService extends Context.Service<
  CustomerRefundRequestService,
  {
    listOwn(ctx: RequestContext): Effect.Effect<ReadonlyArray<RefundRequest>, AppError>
  }
>()("effect-ts/application/CustomerRefundRequestService") {}
