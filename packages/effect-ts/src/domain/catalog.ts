import { Schema } from "effect"
import { CategoryRef } from "./commerce.ts"

export const ProductStatus = Schema.Literals(["draft", "pending_review", "approved", "rejected"])
export type ProductStatus = typeof ProductStatus.Type

export const Warehouse = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  code: Schema.String,
  name: Schema.String,
  createdAtMs: Schema.Number
})
export type Warehouse = typeof Warehouse.Type

export const Product = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  title: Schema.String,
  description: Schema.String,
  status: ProductStatus,
  reviewNote: Schema.NullOr(Schema.String),
  categoryId: Schema.NullOr(Schema.String),
  category: Schema.NullOr(CategoryRef),
  idempotencyKey: Schema.String,
  createdAtMs: Schema.Number,
  updatedAtMs: Schema.Number
})
export type Product = typeof Product.Type

export const Sku = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  productId: Schema.String,
  code: Schema.String,
  name: Schema.String,
  priceCents: Schema.Int,
  currency: Schema.String,
  status: Schema.Literals(["active", "inactive"]),
  createdAtMs: Schema.Number,
  updatedAtMs: Schema.Number
})
export type Sku = typeof Sku.Type

export const ProductWithSkus = Schema.Struct({
  ...Product.fields,
  skus: Schema.Array(Sku)
})
export type ProductWithSkus = typeof ProductWithSkus.Type

export const ProductReview = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  productId: Schema.String,
  decision: Schema.Literals(["approved", "rejected"]),
  note: Schema.String,
  reviewerId: Schema.String,
  createdAtMs: Schema.Number
})
export type ProductReview = typeof ProductReview.Type

export const InventoryLevel = Schema.Struct({
  tenantId: Schema.String,
  skuId: Schema.String,
  warehouseId: Schema.String,
  onHand: Schema.Int,
  reserved: Schema.Int,
  available: Schema.Int
})
export type InventoryLevel = typeof InventoryLevel.Type

export const InventoryMovementType = Schema.Literals([
  "reserve",
  "confirm",
  "release",
  "restock",
  "receive"
])
export type InventoryMovementType = typeof InventoryMovementType.Type

export const InventoryMovement = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  skuId: Schema.String,
  warehouseId: Schema.String,
  orderId: Schema.NullOr(Schema.String),
  type: InventoryMovementType,
  qty: Schema.Int,
  onHandAfter: Schema.Int,
  reservedAfter: Schema.Int,
  availableAfter: Schema.Int,
  idempotencyKey: Schema.NullOr(Schema.String),
  createdAtMs: Schema.Number
})
export type InventoryMovement = typeof InventoryMovement.Type

export const InventoryReservation = Schema.Struct({
  id: Schema.String,
  tenantId: Schema.String,
  orderId: Schema.String,
  skuId: Schema.String,
  warehouseId: Schema.String,
  qty: Schema.Int,
  status: Schema.Literals(["active", "confirmed", "released"]),
  createdAtMs: Schema.Number,
  updatedAtMs: Schema.Number
})
export type InventoryReservation = typeof InventoryReservation.Type

export const CreateWarehouseInput = Schema.Struct({
  code: Schema.String,
  name: Schema.String
})
export type CreateWarehouseInput = typeof CreateWarehouseInput.Type

export const CreateProductInput = Schema.Struct({
  title: Schema.String,
  description: Schema.String,
  categoryId: Schema.optional(Schema.String),
  idempotencyKey: Schema.String
})
export type CreateProductInput = typeof CreateProductInput.Type

export const UpdateProductInput = Schema.Struct({
  title: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  categoryId: Schema.optional(Schema.String)
})
export type UpdateProductInput = typeof UpdateProductInput.Type

export const AddSkuInput = Schema.Struct({
  code: Schema.String,
  name: Schema.String,
  priceCents: Schema.Int,
  currency: Schema.optional(Schema.String)
})
export type AddSkuInput = typeof AddSkuInput.Type

export const ReviewProductInput = Schema.Struct({
  decision: Schema.Literals(["approved", "rejected"]),
  note: Schema.String
})
export type ReviewProductInput = typeof ReviewProductInput.Type

export const ReceiveStockInput = Schema.Struct({
  skuId: Schema.String,
  warehouseId: Schema.String,
  quantity: Schema.Int,
  idempotencyKey: Schema.String
})
export type ReceiveStockInput = typeof ReceiveStockInput.Type

export interface ReservedLine {
  readonly skuId: string
  readonly warehouseId: string
  readonly qty: number
}
