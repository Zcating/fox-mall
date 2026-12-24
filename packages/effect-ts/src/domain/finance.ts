import { Schema } from "effect"

export const SettlementStatus = Schema.Literals(["pending", "confirmed"])
export type SettlementStatus = typeof SettlementStatus.Type

export const SettlementStatement = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  reconciliationRunId: Schema.String,
  businessDate: Schema.String,
  amountCents: Schema.Int,
  status: SettlementStatus,
  confirmedBy: Schema.NullOr(Schema.String),
  confirmedAtMs: Schema.NullOr(Schema.Number),
  ledgerTransactionId: Schema.NullOr(Schema.String),
  createdAtMs: Schema.Number
})
export type SettlementStatement = typeof SettlementStatement.Type

export const SettlementsResponse = Schema.Struct({
  settlements: Schema.Array(SettlementStatement)
})
export type SettlementsResponse = typeof SettlementsResponse.Type

export const WithdrawalStatus = Schema.Literals(["requested", "paid", "rejected"])
export type WithdrawalStatus = typeof WithdrawalStatus.Type

export const Withdrawal = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  amountCents: Schema.Int,
  status: WithdrawalStatus,
  payoutRef: Schema.NullOr(Schema.String),
  decisionNote: Schema.NullOr(Schema.String),
  decidedBy: Schema.NullOr(Schema.String),
  decidedAtMs: Schema.NullOr(Schema.Number),
  ledgerTransactionId: Schema.NullOr(Schema.String),
  idempotencyKey: Schema.String,
  requestedBy: Schema.String,
  createdAtMs: Schema.Number,
  updatedAtMs: Schema.Number
})
export type Withdrawal = typeof Withdrawal.Type

export const WithdrawalsResponse = Schema.Struct({
  withdrawals: Schema.Array(Withdrawal)
})
export type WithdrawalsResponse = typeof WithdrawalsResponse.Type

export const CreateWithdrawalInput = Schema.Struct({
  amountCents: Schema.Int,
  idempotencyKey: Schema.String
})
export type CreateWithdrawalInput = typeof CreateWithdrawalInput.Type

export const ApproveWithdrawalInput = Schema.Struct({
  note: Schema.NullOr(Schema.String)
})
export type ApproveWithdrawalInput = typeof ApproveWithdrawalInput.Type

export const RejectWithdrawalInput = Schema.Struct({
  note: Schema.String
})
export type RejectWithdrawalInput = typeof RejectWithdrawalInput.Type

export const MerchantBalance = Schema.Struct({
  tenantId: Schema.String,
  receivableCents: Schema.Int,
  balanceCents: Schema.Int,
  pendingSettlementCents: Schema.Int,
  pendingWithdrawalCents: Schema.Int,
  availableCents: Schema.Int
})
export type MerchantBalance = typeof MerchantBalance.Type

export const SettlementFilterQuery = Schema.Struct({
  status: Schema.optional(Schema.String),
  tenantId: Schema.optional(Schema.String)
})
export type SettlementFilterQuery = typeof SettlementFilterQuery.Type

export const WithdrawalFilterQuery = Schema.Struct({
  status: Schema.optional(Schema.String),
  tenantId: Schema.optional(Schema.String)
})
export type WithdrawalFilterQuery = typeof WithdrawalFilterQuery.Type
