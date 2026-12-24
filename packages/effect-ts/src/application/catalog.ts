import { Context, type Effect } from "effect"
import type { AppError } from "../domain/errors.ts"
import type {
  AddSkuInput,
  CreateProductInput,
  CreateWarehouseInput,
  InventoryLevel,
  InventoryMovement,
  Product,
  ProductWithSkus,
  ReceiveStockInput,
  ReservedLine,
  ReviewProductInput,
  Sku,
  UpdateProductInput,
  Warehouse
} from "../domain/catalog.ts"
import type { ProductStatus } from "../domain/catalog.ts"
import type { RequestContext, TenantScope } from "../domain/identity.ts"

export class CatalogService extends Context.Service<
  CatalogService,
  {
    listPublicProducts(scope: TenantScope): Effect.Effect<ReadonlyArray<ProductWithSkus>, AppError>
    getPublicProduct(scope: TenantScope, productId: string): Effect.Effect<ProductWithSkus, AppError>
    listMerchantProducts(ctx: RequestContext): Effect.Effect<ReadonlyArray<ProductWithSkus>, AppError>
    listPlatformProducts(
      ctx: RequestContext,
      status: ProductStatus | undefined
    ): Effect.Effect<ReadonlyArray<ProductWithSkus>, AppError>
    getMerchantProduct(ctx: RequestContext, productId: string): Effect.Effect<ProductWithSkus, AppError>
    createProduct(ctx: RequestContext, input: CreateProductInput): Effect.Effect<ProductWithSkus, AppError>
    updateProduct(ctx: RequestContext, productId: string, input: UpdateProductInput): Effect.Effect<ProductWithSkus, AppError>
    addSku(ctx: RequestContext, productId: string, input: AddSkuInput): Effect.Effect<ProductWithSkus, AppError>
    submitProduct(ctx: RequestContext, productId: string): Effect.Effect<ProductWithSkus, AppError>
    reviewProduct(ctx: RequestContext, productId: string, input: ReviewProductInput): Effect.Effect<ProductWithSkus, AppError>
    createWarehouse(ctx: RequestContext, input: CreateWarehouseInput): Effect.Effect<Warehouse, AppError>
    listWarehouses(ctx: RequestContext): Effect.Effect<ReadonlyArray<Warehouse>, AppError>
  }
>()("effect-ts/application/CatalogService") {}

export class InventoryService extends Context.Service<
  InventoryService,
  {
    receiveStock(ctx: RequestContext, input: ReceiveStockInput): Effect.Effect<InventoryLevel, AppError>
    listLevels(ctx: RequestContext): Effect.Effect<ReadonlyArray<InventoryLevel>, AppError>
    listMovements(ctx: RequestContext, skuId: string | undefined): Effect.Effect<ReadonlyArray<InventoryMovement>, AppError>
    reserve(
      scope: TenantScope,
      orderId: string,
      items: ReadonlyArray<{ readonly skuId: string; readonly qty: number }>
    ): Effect.Effect<ReadonlyArray<ReservedLine>, AppError>
    confirm(scope: TenantScope, orderId: string): Effect.Effect<void, AppError>
    release(scope: TenantScope, orderId: string): Effect.Effect<void, AppError>
    restock(
      scope: TenantScope,
      orderId: string,
      items: ReadonlyArray<{ readonly skuId: string; readonly warehouseId: string; readonly qty: number }>
    ): Effect.Effect<void, AppError>
  }
>()("effect-ts/application/InventoryService") {}

export class CatalogQuery extends Context.Service<
  CatalogQuery,
  {
    findSellableSku(
      scope: TenantScope,
      skuId: string
    ): Effect.Effect<{ readonly sku: Sku; readonly product: Product } | undefined, AppError>
  }
>()("effect-ts/application/CatalogQuery") {}

export type { Warehouse }
