import { MedusaContainer } from "@medusajs/framework"
import { refetchEntity } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { getSellerMyProductIds } from "../products/helpers"

export const refetchSalesChannel = async (
  id: string,
  scope: MedusaContainer,
  fields: string[]
) => {
  return await refetchEntity({
    entity: "sales_channel",
    idOrFilter: id,
    scope,
    fields,
  })
}

export const ensureSellerOwnsProducts = async (
  scope: MedusaContainer,
  sellerId: string,
  productIds: string[]
) => {
  if (!productIds.length) {
    return
  }

  const ownedProductIds = new Set(
    await getSellerMyProductIds(scope, sellerId, productIds)
  )
  const unowned = productIds.filter((id) => !ownedProductIds.has(id))

  if (unowned.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Product with id: ${unowned.join(", ")} was not found`
    )
  }
}
