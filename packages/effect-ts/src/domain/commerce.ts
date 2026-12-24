import { Schema } from "effect"
import { Order, OrderItem, OrderView, Refund, Shipment } from "./orders.ts"

export const DEFAULT_LEAF_CATEGORY_ID = "cat-general-default"

export const Category = Schema.Struct({
  id: Schema.String,
  parentId: Schema.NullOr(Schema.String),
  slug: Schema.String,
  name: Schema.String,
  sort: Schema.Int,
  active: Schema.Boolean,
  createdAtMs: Schema.Number,
  updatedAtMs: Schema.Number
})
export type Category = typeof Category.Type

export const CategoryRef = Schema.Struct({
  id: Schema.String,
  slug: Schema.String,
  name: Schema.String
})
export type CategoryRef = typeof CategoryRef.Type

export const CategoryTreeNode = Schema.Struct({
  id: Schema.String,
  slug: Schema.String,
  name: Schema.String,
  sort: Schema.Int,
  active: Schema.Boolean,
  children: Schema.Array(Category)
})
export type CategoryTreeNode = typeof CategoryTreeNode.Type

export const CreateCategoryInput = Schema.Struct({
  parentId: Schema.NullOr(Schema.String),
  slug: Schema.String,
  name: Schema.String,
  sort: Schema.Int,
  active: Schema.Boolean
})
export type CreateCategoryInput = typeof CreateCategoryInput.Type

export const UpdateCategoryInput = Schema.Struct({
  slug: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
  sort: Schema.optional(Schema.Int),
  active: Schema.optional(Schema.Boolean)
})
export type UpdateCategoryInput = typeof UpdateCategoryInput.Type

export const CategoriesResponse = Schema.Struct({ categories: Schema.Array(Category) })
export type CategoriesResponse = typeof CategoriesResponse.Type

export const CategoryTreeResponse = Schema.Struct({ categories: Schema.Array(CategoryTreeNode) })
export type CategoryTreeResponse = typeof CategoryTreeResponse.Type

export const BannerLinkType = Schema.Literals(["none", "category", "product", "shop", "search"])
export type BannerLinkType = typeof BannerLinkType.Type

export const Banner = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  imageUrl: Schema.String,
  linkType: BannerLinkType,
  linkTarget: Schema.NullOr(Schema.String),
  sort: Schema.Int,
  active: Schema.Boolean,
  startAtMs: Schema.NullOr(Schema.Number),
  endAtMs: Schema.NullOr(Schema.Number),
  createdAtMs: Schema.Number,
  updatedAtMs: Schema.Number
})
export type Banner = typeof Banner.Type

export const CreateBannerInput = Schema.Struct({
  title: Schema.String,
  imageUrl: Schema.String,
  linkType: BannerLinkType,
  linkTarget: Schema.NullOr(Schema.String),
  sort: Schema.Int,
  active: Schema.Boolean,
  startAtMs: Schema.NullOr(Schema.Number),
  endAtMs: Schema.NullOr(Schema.Number)
})
export type CreateBannerInput = typeof CreateBannerInput.Type

export const UpdateBannerInput = Schema.Struct({
  title: Schema.optional(Schema.String),
  imageUrl: Schema.optional(Schema.String),
  linkType: Schema.optional(BannerLinkType),
  linkTarget: Schema.optional(Schema.NullOr(Schema.String)),
  sort: Schema.optional(Schema.Int),
  active: Schema.optional(Schema.Boolean),
  startAtMs: Schema.optional(Schema.NullOr(Schema.Number)),
  endAtMs: Schema.optional(Schema.NullOr(Schema.Number))
})
export type UpdateBannerInput = typeof UpdateBannerInput.Type

export const BannersResponse = Schema.Struct({ banners: Schema.Array(Banner) })
export type BannersResponse = typeof BannersResponse.Type

export const RecommendationItem = Schema.Struct({
  slotId: Schema.String,
  productId: Schema.String,
  sort: Schema.Int,
  createdAtMs: Schema.Number
})
export type RecommendationItem = typeof RecommendationItem.Type

export const RecommendationSlot = Schema.Struct({
  id: Schema.String,
  key: Schema.String,
  title: Schema.String,
  sort: Schema.Int,
  active: Schema.Boolean,
  createdAtMs: Schema.Number,
  updatedAtMs: Schema.Number
})
export type RecommendationSlot = typeof RecommendationSlot.Type

export const RecommendationSlotView = Schema.Struct({
  slot: RecommendationSlot,
  items: Schema.Array(RecommendationItem)
})
export type RecommendationSlotView = typeof RecommendationSlotView.Type

export const CreateRecommendationSlotInput = Schema.Struct({
  key: Schema.String,
  title: Schema.String,
  sort: Schema.Int,
  active: Schema.Boolean,
  productIds: Schema.Array(Schema.String)
})
export type CreateRecommendationSlotInput = typeof CreateRecommendationSlotInput.Type

export const UpdateRecommendationSlotInput = Schema.Struct({
  key: Schema.optional(Schema.String),
  title: Schema.optional(Schema.String),
  sort: Schema.optional(Schema.Int),
  active: Schema.optional(Schema.Boolean),
  productIds: Schema.optional(Schema.Array(Schema.String))
})
export type UpdateRecommendationSlotInput = typeof UpdateRecommendationSlotInput.Type

export const RecommendationSlotsResponse = Schema.Struct({
  slots: Schema.Array(RecommendationSlotView)
})
export type RecommendationSlotsResponse = typeof RecommendationSlotsResponse.Type

export const ActivitySection = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  tag: Schema.String,
  description: Schema.String,
  sort: Schema.Int,
  active: Schema.Boolean,
  startAtMs: Schema.NullOr(Schema.Number),
  endAtMs: Schema.NullOr(Schema.Number),
  createdAtMs: Schema.Number,
  updatedAtMs: Schema.Number
})
export type ActivitySection = typeof ActivitySection.Type

export const ActivitySectionProduct = Schema.Struct({
  sectionId: Schema.String,
  productId: Schema.String,
  sort: Schema.Int,
  createdAtMs: Schema.Number
})
export type ActivitySectionProduct = typeof ActivitySectionProduct.Type

export const ActivitySectionView = Schema.Struct({
  section: ActivitySection,
  items: Schema.Array(ActivitySectionProduct)
})
export type ActivitySectionView = typeof ActivitySectionView.Type

export const CreateActivitySectionInput = Schema.Struct({
  title: Schema.String,
  tag: Schema.String,
  description: Schema.String,
  sort: Schema.Int,
  active: Schema.Boolean,
  startAtMs: Schema.NullOr(Schema.Number),
  endAtMs: Schema.NullOr(Schema.Number),
  productIds: Schema.Array(Schema.String)
})
export type CreateActivitySectionInput = typeof CreateActivitySectionInput.Type

export const UpdateActivitySectionInput = Schema.Struct({
  title: Schema.optional(Schema.String),
  tag: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  sort: Schema.optional(Schema.Int),
  active: Schema.optional(Schema.Boolean),
  startAtMs: Schema.optional(Schema.NullOr(Schema.Number)),
  endAtMs: Schema.optional(Schema.NullOr(Schema.Number)),
  productIds: Schema.optional(Schema.Array(Schema.String))
})
export type UpdateActivitySectionInput = typeof UpdateActivitySectionInput.Type

export const ActivitySectionsResponse = Schema.Struct({
  sections: Schema.Array(ActivitySectionView)
})
export type ActivitySectionsResponse = typeof ActivitySectionsResponse.Type

export const ShopProfile = Schema.Struct({
  tenantId: Schema.String,
  displayName: Schema.String,
  logoUrl: Schema.NullOr(Schema.String),
  announcement: Schema.NullOr(Schema.String),
  updatedBy: Schema.String,
  updatedAtMs: Schema.Number
})
export type ShopProfile = typeof ShopProfile.Type

export const UpdateShopProfileInput = Schema.Struct({
  displayName: Schema.String,
  logoUrl: Schema.NullOr(Schema.String),
  announcement: Schema.NullOr(Schema.String)
})
export type UpdateShopProfileInput = typeof UpdateShopProfileInput.Type

export const PublicShop = Schema.Struct({
  tenantId: Schema.String,
  slug: Schema.String,
  name: Schema.String,
  displayName: Schema.String,
  logoUrl: Schema.NullOr(Schema.String),
  announcement: Schema.NullOr(Schema.String)
})
export type PublicShop = typeof PublicShop.Type

export const PublicSku = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  priceCents: Schema.Int,
  currency: Schema.String,
  available: Schema.Int
})
export type PublicSku = typeof PublicSku.Type

export const ProductRating = Schema.Struct({
  average: Schema.NullOr(Schema.Number),
  count: Schema.Int
})
export type ProductRating = typeof ProductRating.Type

export const StorefrontProductSummary = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  title: Schema.String,
  description: Schema.String,
  categoryId: Schema.NullOr(Schema.String),
  category: Schema.NullOr(CategoryRef),
  priceMinCents: Schema.Int,
  priceMaxCents: Schema.Int,
  currency: Schema.String,
  totalAvailable: Schema.Int,
  inStock: Schema.Boolean,
  salesCount: Schema.Int,
  rating: ProductRating,
  shop: PublicShop,
  createdAtMs: Schema.Number,
  updatedAtMs: Schema.Number
})
export type StorefrontProductSummary = typeof StorefrontProductSummary.Type

export const PublicReview = Schema.Struct({
  id: Schema.String,
  authorName: Schema.String,
  rating: Schema.Int,
  content: Schema.String,
  createdAtMs: Schema.Number
})
export type PublicReview = typeof PublicReview.Type

export const StorefrontProductDetail = Schema.Struct({
  ...StorefrontProductSummary.fields,
  skus: Schema.Array(PublicSku),
  categoryPath: Schema.Array(CategoryRef),
  reviews: Schema.Struct({
    items: Schema.Array(PublicReview),
    total: Schema.Int,
    page: Schema.Int,
    pageSize: Schema.Int
  })
})
export type StorefrontProductDetail = typeof StorefrontProductDetail.Type

export const ProductSort = Schema.Literals(["price_asc", "price_desc", "sales", "newest"])
export type ProductSort = typeof ProductSort.Type

export const ProductListQuery = Schema.Struct({
  category: Schema.optional(Schema.String),
  q: Schema.optional(Schema.String),
  sort: Schema.optional(ProductSort),
  minPrice: Schema.optional(Schema.Int),
  maxPrice: Schema.optional(Schema.Int),
  page: Schema.optional(Schema.Int),
  pageSize: Schema.optional(Schema.Int)
})
export type ProductListQuery = typeof ProductListQuery.Type

export const StorefrontProductList = Schema.Struct({
  items: Schema.Array(StorefrontProductSummary),
  total: Schema.Int,
  page: Schema.Int,
  pageSize: Schema.Int
})
export type StorefrontProductList = typeof StorefrontProductList.Type

export const StorefrontShopSummary = Schema.Struct({
  ...PublicShop.fields,
  productCount: Schema.Int
})
export type StorefrontShopSummary = typeof StorefrontShopSummary.Type

export const StorefrontShopList = Schema.Struct({
  shops: Schema.Array(StorefrontShopSummary)
})
export type StorefrontShopList = typeof StorefrontShopList.Type

export const StorefrontShopDetail = Schema.Struct({
  shop: StorefrontShopSummary,
  products: Schema.Array(StorefrontProductSummary)
})
export type StorefrontShopDetail = typeof StorefrontShopDetail.Type

export const ActivitySectionSummary = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  tag: Schema.String,
  description: Schema.String,
  sort: Schema.Int,
  startAtMs: Schema.NullOr(Schema.Number),
  endAtMs: Schema.NullOr(Schema.Number)
})
export type ActivitySectionSummary = typeof ActivitySectionSummary.Type

export const StorefrontActivityList = Schema.Struct({
  sections: Schema.Array(ActivitySectionSummary)
})
export type StorefrontActivityList = typeof StorefrontActivityList.Type

export const StorefrontActivityDetail = Schema.Struct({
  section: ActivitySectionSummary,
  products: Schema.Array(StorefrontProductSummary)
})
export type StorefrontActivityDetail = typeof StorefrontActivityDetail.Type

export const StorefrontRecommendationSlot = Schema.Struct({
  key: Schema.String,
  title: Schema.String,
  sort: Schema.Int,
  products: Schema.Array(StorefrontProductSummary)
})
export type StorefrontRecommendationSlot = typeof StorefrontRecommendationSlot.Type

export const StorefrontHome = Schema.Struct({
  banners: Schema.Array(Banner),
  categories: Schema.Array(CategoryTreeNode),
  recommendations: Schema.Array(StorefrontRecommendationSlot),
  activities: Schema.Array(ActivitySectionSummary)
})
export type StorefrontHome = typeof StorefrontHome.Type

export const CustomerAddress = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  customerId: Schema.String,
  recipientName: Schema.String,
  phone: Schema.String,
  province: Schema.String,
  city: Schema.String,
  district: Schema.String,
  detail: Schema.String,
  isDefault: Schema.Boolean,
  createdAtMs: Schema.Number,
  updatedAtMs: Schema.Number
})
export type CustomerAddress = typeof CustomerAddress.Type

export const CustomerAddressInput = Schema.Struct({
  recipientName: Schema.String,
  phone: Schema.String,
  province: Schema.String,
  city: Schema.String,
  district: Schema.String,
  detail: Schema.String,
  isDefault: Schema.Boolean
})
export type CustomerAddressInput = typeof CustomerAddressInput.Type

export const CustomerAddressesResponse = Schema.Struct({
  addresses: Schema.Array(CustomerAddress)
})
export type CustomerAddressesResponse = typeof CustomerAddressesResponse.Type

export const CustomerFavorite = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  customerId: Schema.String,
  productId: Schema.String,
  createdAtMs: Schema.Number
})
export type CustomerFavorite = typeof CustomerFavorite.Type

export const FavoritesResponse = Schema.Struct({
  favorites: Schema.Array(StorefrontProductSummary)
})
export type FavoritesResponse = typeof FavoritesResponse.Type

export const AddFavoriteInput = Schema.Struct({
  productId: Schema.String
})
export type AddFavoriteInput = typeof AddFavoriteInput.Type

export const CustomerReview = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  customerId: Schema.String,
  orderId: Schema.String,
  orderItemId: Schema.String,
  productId: Schema.String,
  merchantTenantId: Schema.String,
  rating: Schema.Int,
  content: Schema.String,
  createdAtMs: Schema.Number
})
export type CustomerReview = typeof CustomerReview.Type

export const CreateReviewInput = Schema.Struct({
  rating: Schema.Int,
  content: Schema.String
})
export type CreateReviewInput = typeof CreateReviewInput.Type

export const MerchantCouponView = Schema.Struct({
  code: Schema.String,
  minSubtotalCents: Schema.Int,
  discountCents: Schema.Int,
  validUntilMs: Schema.Number,
  eligible: Schema.Boolean,
  applicableDiscountCents: Schema.Int,
  reason: Schema.NullOr(Schema.String)
})
export type MerchantCouponView = typeof MerchantCouponView.Type

export const StorefrontCartLine = Schema.Struct({
  tenantId: Schema.String,
  skuId: Schema.String,
  productId: Schema.String,
  productTitle: Schema.String,
  skuName: Schema.String,
  unitPriceCents: Schema.Int,
  qty: Schema.Int,
  lineTotalCents: Schema.Int,
  available: Schema.Int,
  inStock: Schema.Boolean
})
export type StorefrontCartLine = typeof StorefrontCartLine.Type

export const StorefrontCartGroup = Schema.Struct({
  tenantId: Schema.String,
  shop: PublicShop,
  items: Schema.Array(StorefrontCartLine),
  subtotalCents: Schema.Int,
  couponsEnabled: Schema.Boolean,
  coupons: Schema.Array(MerchantCouponView)
})
export type StorefrontCartGroup = typeof StorefrontCartGroup.Type

export const StorefrontCart = Schema.Struct({
  cartId: Schema.String,
  groups: Schema.Array(StorefrontCartGroup),
  totalSubtotalCents: Schema.Int,
  totalItems: Schema.Int
})
export type StorefrontCart = typeof StorefrontCart.Type

export const StorefrontAddCartItemInput = Schema.Struct({
  skuId: Schema.String,
  qty: Schema.Int
})
export type StorefrontAddCartItemInput = typeof StorefrontAddCartItemInput.Type

export const StorefrontUpdateCartItemInput = Schema.Struct({
  qty: Schema.Int
})
export type StorefrontUpdateCartItemInput = typeof StorefrontUpdateCartItemInput.Type

export const CouponSelection = Schema.Struct({
  tenantId: Schema.String,
  code: Schema.String
})
export type CouponSelection = typeof CouponSelection.Type

export const StorefrontCheckoutInput = Schema.Struct({
  idempotencyKey: Schema.String,
  addressId: Schema.String,
  coupons: Schema.Array(CouponSelection)
})
export type StorefrontCheckoutInput = typeof StorefrontCheckoutInput.Type

export const StorefrontCheckoutResult = Schema.Struct({
  orders: Schema.Array(OrderView)
})
export type StorefrontCheckoutResult = typeof StorefrontCheckoutResult.Type

export const RefundRequestStatus = Schema.Literals(["pending", "approved", "rejected"])
export type RefundRequestStatus = typeof RefundRequestStatus.Type

export const RefundRequest = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  orderId: Schema.String,
  customerId: Schema.String,
  amountCents: Schema.Int,
  reason: Schema.String,
  status: RefundRequestStatus,
  decisionNote: Schema.NullOr(Schema.String),
  decidedBy: Schema.NullOr(Schema.String),
  decidedAtMs: Schema.NullOr(Schema.Number),
  refundId: Schema.NullOr(Schema.String),
  idempotencyKey: Schema.String,
  createdAtMs: Schema.Number,
  updatedAtMs: Schema.Number
})
export type RefundRequest = typeof RefundRequest.Type

export const StorefrontOrderView = Schema.Struct({
  ...OrderView.fields,
  refundRequests: Schema.Array(RefundRequest),
  reviews: Schema.Array(CustomerReview),
  reviewableItemIds: Schema.Array(Schema.String)
})
export type StorefrontOrderView = typeof StorefrontOrderView.Type

export const StorefrontOrdersResponse = Schema.Struct({
  orders: Schema.Array(StorefrontOrderView)
})
export type StorefrontOrdersResponse = typeof StorefrontOrdersResponse.Type

export const RefundRequestsResponse = Schema.Struct({
  refundRequests: Schema.Array(RefundRequest)
})
export type RefundRequestsResponse = typeof RefundRequestsResponse.Type

export const CreateRefundRequestInput = Schema.Struct({
  amountCents: Schema.Int,
  reason: Schema.String,
  idempotencyKey: Schema.String
})
export type CreateRefundRequestInput = typeof CreateRefundRequestInput.Type

export const ApproveRefundRequestInput = Schema.Struct({
  note: Schema.NullOr(Schema.String)
})
export type ApproveRefundRequestInput = typeof ApproveRefundRequestInput.Type

export const RejectRefundRequestInput = Schema.Struct({
  note: Schema.String
})
export type RejectRefundRequestInput = typeof RejectRefundRequestInput.Type

export const DeliverOrderInput = Schema.Struct({
  carrier: Schema.String,
  trackingNo: Schema.String
})
export type DeliverOrderInput = typeof DeliverOrderInput.Type

export type { Order, OrderItem, Refund, Shipment }
