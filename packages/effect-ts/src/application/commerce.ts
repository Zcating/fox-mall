import { Context, type Effect } from "effect"
import type { AppError } from "../domain/errors.ts"
import type { RequestContext } from "../domain/identity.ts"
import type {
  ActivitySectionView,
  Banner,
  Category,
  CreateActivitySectionInput,
  CreateBannerInput,
  CreateCategoryInput,
  CreateRecommendationSlotInput,
  RecommendationSlotView,
  ShopProfile,
  UpdateActivitySectionInput,
  UpdateBannerInput,
  UpdateCategoryInput,
  UpdateRecommendationSlotInput,
  UpdateShopProfileInput
} from "../domain/commerce.ts"

export class StorefrontAdminService extends Context.Service<
  StorefrontAdminService,
  {
    listCategories(ctx: RequestContext): Effect.Effect<ReadonlyArray<Category>, AppError>
    createCategory(ctx: RequestContext, input: CreateCategoryInput): Effect.Effect<Category, AppError>
    updateCategory(ctx: RequestContext, id: string, input: UpdateCategoryInput): Effect.Effect<Category, AppError>
    deleteCategory(ctx: RequestContext, id: string): Effect.Effect<void, AppError>

    listBanners(ctx: RequestContext): Effect.Effect<ReadonlyArray<Banner>, AppError>
    createBanner(ctx: RequestContext, input: CreateBannerInput): Effect.Effect<Banner, AppError>
    updateBanner(ctx: RequestContext, id: string, input: UpdateBannerInput): Effect.Effect<Banner, AppError>
    deleteBanner(ctx: RequestContext, id: string): Effect.Effect<void, AppError>

    listRecommendationSlots(ctx: RequestContext): Effect.Effect<ReadonlyArray<RecommendationSlotView>, AppError>
    createRecommendationSlot(
      ctx: RequestContext,
      input: CreateRecommendationSlotInput
    ): Effect.Effect<RecommendationSlotView, AppError>
    updateRecommendationSlot(
      ctx: RequestContext,
      id: string,
      input: UpdateRecommendationSlotInput
    ): Effect.Effect<RecommendationSlotView, AppError>
    deleteRecommendationSlot(ctx: RequestContext, id: string): Effect.Effect<void, AppError>

    listActivitySections(ctx: RequestContext): Effect.Effect<ReadonlyArray<ActivitySectionView>, AppError>
    createActivitySection(
      ctx: RequestContext,
      input: CreateActivitySectionInput
    ): Effect.Effect<ActivitySectionView, AppError>
    updateActivitySection(
      ctx: RequestContext,
      id: string,
      input: UpdateActivitySectionInput
    ): Effect.Effect<ActivitySectionView, AppError>
    deleteActivitySection(ctx: RequestContext, id: string): Effect.Effect<void, AppError>
  }
>()("effect-ts/application/StorefrontAdminService") {}

export class ShopProfileService extends Context.Service<
  ShopProfileService,
  {
    getMerchantProfile(ctx: RequestContext): Effect.Effect<ShopProfile, AppError>
    updateMerchantProfile(ctx: RequestContext, input: UpdateShopProfileInput): Effect.Effect<ShopProfile, AppError>
  }
>()("effect-ts/application/ShopProfileService") {}
