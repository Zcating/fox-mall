import {
  ContainerRegistrationKeys,
  MedusaError,
  promiseAll,
} from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ProductChangeActionType } from "@fox-mall/types"

import type { ProductVisibility } from "../../utils/list-products"

const EMPTY_PRODUCT_ID = "__none__"

const uniqueIds = (ids: (string | null | undefined)[]) =>
  Array.from(new Set(ids.filter((id): id is string => !!id)))

export const getSellerOwnedProductIds = async (
  scope: MedusaContainer,
  sellerId: string,
  productIds?: string[]
): Promise<string[]> => {
  if (productIds && !productIds.length) {
    return []
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: actions } = await query.graph({
    entity: "product_change_action",
    fields: ["product_id"],
    filters: {
      action: ProductChangeActionType.PRODUCT_ADD,
      product_change: { created_by: sellerId },
      ...(productIds ? { product_id: productIds } : {}),
    },
  })

  return uniqueIds(actions.map((action) => action.product_id))
}

export const getSellerAssignedProductIds = async (
  scope: MedusaContainer,
  sellerId: string,
  productIds?: string[]
): Promise<string[]> => {
  if (productIds && !productIds.length) {
    return []
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: links } = await query.graph({
    entity: "product_seller",
    fields: ["product_id"],
    filters: {
      seller_id: sellerId,
      ...(productIds ? { product_id: productIds } : {}),
    },
  })

  return uniqueIds(
    links.map((link: { product_id: string | null }) => link.product_id)
  )
}

export const getSellerOfferedProductIds = async (
  scope: MedusaContainer,
  sellerId: string,
  productIds?: string[]
): Promise<string[]> => {
  if (productIds && !productIds.length) {
    return []
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: offers } = await query.graph({
    entity: "offer",
    fields: ["product_id"],
    filters: {
      seller_id: sellerId,
      ...(productIds ? { product_id: productIds } : {}),
    },
  })

  return uniqueIds(
    offers.map((offer: { product_id: string | null }) => offer.product_id)
  )
}

export const getSellerMyProductIds = async (
  scope: MedusaContainer,
  sellerId: string,
  productIds?: string[]
): Promise<string[]> => {
  if (productIds && !productIds.length) {
    return []
  }

  const [ownedIds, assignedIds, offeredIds] = await promiseAll([
    getSellerOwnedProductIds(scope, sellerId, productIds),
    getSellerAssignedProductIds(scope, sellerId, productIds),
    getSellerOfferedProductIds(scope, sellerId, productIds),
  ])

  return uniqueIds([...ownedIds, ...assignedIds, ...offeredIds])
}

export const getProductIdsRestrictedFromSeller = async (
  scope: MedusaContainer,
  sellerId: string,
  productIds?: string[]
): Promise<string[]> => {
  if (productIds && !productIds.length) {
    return []
  }

  const visible = new Set(await getSellerMyProductIds(scope, sellerId, productIds))
  if (productIds) {
    return productIds.filter((id) => !visible.has(id))
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: products } = await query.graph({
    entity: "product",
    fields: ["id"],
  })

  return products
    .map((product: { id: string }) => product.id)
    .filter((id) => !visible.has(id))
}

export const getSellerProductVisibility = async (
  scope: MedusaContainer,
  sellerId: string
): Promise<ProductVisibility> => {
  const visibleProductIds = await getSellerMyProductIds(scope, sellerId)
  const productIds = visibleProductIds.length
    ? visibleProductIds
    : [EMPTY_PRODUCT_ID]

  return {
    index: {
      id: { $in: productIds },
    },
    graph: async () => ({
      id: { $in: productIds },
    }),
  }
}

export const isProductVisibleToSeller = async (
  scope: MedusaContainer,
  sellerId: string,
  productId: string
): Promise<boolean> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const [visibleProductIds, { data: [product] }] = await promiseAll([
    getSellerMyProductIds(scope, sellerId, [productId]),
    query.graph({
      entity: "product",
      fields: ["id"],
      filters: { id: productId },
    }),
  ])

  return !!product && visibleProductIds.includes(productId)
}

export const sellerOwnsProduct = async (
  scope: MedusaContainer,
  sellerId: string,
  productId: string
): Promise<boolean> =>
  (await getSellerMyProductIds(scope, sellerId, [productId])).includes(productId)

export const ensureSellerOwnsProduct = async (
  scope: MedusaContainer,
  sellerId: string,
  productIds: string[]
): Promise<void> => {
  if (!productIds.length) {
    return
  }

  const ownedProductIds = new Set(
    await getSellerMyProductIds(scope, sellerId, productIds)
  )
  const missingProductId = productIds.find((id) => !ownedProductIds.has(id))

  if (missingProductId) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Product with id ${missingProductId} was not found`
    )
  }
}

type ChangeRequestCandidate = {
  id: string
  product_id: string
  message: string | null
  requested_at: string | Date
}

/**
 * Attaches the operator's open change request to each product. A request
 * stays open while it is the most recent change on the product: the next
 * change, whoever writes it, closes it.
 */
export const enrichProductChangeRequests = async (
  scope: MedusaContainer,
  products: Array<{ id: string; change_request?: unknown }>
): Promise<void> => {
  for (const product of products) {
    product.change_request = null
  }
  if (!products.length) {
    return
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const productIds = products.map((product) => product.id)

  const { data: requestActions } = await query.graph({
    entity: "product_change_action",
    fields: [
      "product_id",
      "product_change.id",
      "product_change.external_note",
      "product_change.created_at",
    ],
    filters: {
      action: ProductChangeActionType.CHANGE_REQUESTED,
      product_id: productIds,
    },
  })

  const candidates = new Map<string, ChangeRequestCandidate>()
  for (const action of requestActions as Array<{
    product_id: string
    product_change?: {
      id: string
      external_note: string | null
      created_at: string | Date
    } | null
  }>) {
    const change = action.product_change
    if (!change) {
      continue
    }
    const current = candidates.get(action.product_id)
    if (
      !current ||
      new Date(change.created_at) > new Date(current.requested_at)
    ) {
      candidates.set(action.product_id, {
        id: change.id,
        product_id: action.product_id,
        message: change.external_note,
        requested_at: change.created_at,
      })
    }
  }

  if (!candidates.size) {
    return
  }

  const earliest = Array.from(candidates.values()).reduce(
    (min, c) => (new Date(c.requested_at) < min ? new Date(c.requested_at) : min),
    new Date(8640000000000000)
  )

  const { data: laterChanges } = await query.graph({
    entity: "product_change",
    fields: ["product_id", "created_at"],
    filters: {
      product_id: Array.from(candidates.keys()),
      created_at: { $gt: earliest },
    },
  })

  for (const change of laterChanges as Array<{
    product_id: string
    created_at: string | Date
  }>) {
    const candidate = candidates.get(change.product_id)
    if (
      candidate &&
      new Date(change.created_at) > new Date(candidate.requested_at)
    ) {
      candidates.delete(change.product_id)
    }
  }

  for (const product of products) {
    const candidate = candidates.get(product.id)
    if (candidate) {
      product.change_request = {
        id: candidate.id,
        message: candidate.message,
        requested_at: candidate.requested_at,
      }
    }
  }
}
