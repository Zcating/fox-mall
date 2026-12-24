import { Context, type Effect } from "effect"
import type { AppError } from "../domain/errors.ts"
import type { RequestContext } from "../domain/identity.ts"
import type {
  ApplicationStatus,
  ApplyMerchantInput,
  MerchantApplication,
  MerchantQualification,
  MerchantSummary,
  ReviewApplicationInput,
  ReviewApplicationResult,
  UpdateQualificationInput
} from "../domain/onboarding.ts"

export class OnboardingService extends Context.Service<
  OnboardingService,
  {
    apply(input: ApplyMerchantInput): Effect.Effect<MerchantApplication, AppError>
    getApplication(ctx: RequestContext, id: string): Effect.Effect<MerchantApplication, AppError>
    listApplications(
      ctx: RequestContext,
      status: ApplicationStatus | undefined
    ): Effect.Effect<ReadonlyArray<MerchantApplication>, AppError>
    approveApplication(
      ctx: RequestContext,
      id: string,
      input: ReviewApplicationInput
    ): Effect.Effect<ReviewApplicationResult, AppError>
    rejectApplication(
      ctx: RequestContext,
      id: string,
      input: ReviewApplicationInput
    ): Effect.Effect<ReviewApplicationResult, AppError>
    listMerchants(ctx: RequestContext): Effect.Effect<ReadonlyArray<MerchantSummary>, AppError>
    updateQualification(
      ctx: RequestContext,
      tenantId: string,
      input: UpdateQualificationInput
    ): Effect.Effect<MerchantQualification, AppError>
  }
>()("effect-ts/application/OnboardingService") {}
