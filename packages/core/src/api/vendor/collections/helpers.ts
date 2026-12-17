import { AuthenticatedMedusaRequest, MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ProductCollectionDTO } from "@medusajs/types"
import { getSellerMyProductIds } from "../products/helpers"

export const refetchCollection = async (
  id: string,
  scope: MedusaContainer,
  fields: string[]
) => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const {
    data: [collection],
  } = await query.graph({
    entity: "product_collection",
    fields,
    filters: { id },
  })

  return collection
}


export const wrapCollectionsWithProducts = async (collections: ProductCollectionDTO[], req: AuthenticatedMedusaRequest) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const visibleProductIds = await getSellerMyProductIds(
    req.scope,
    req.seller_context!.seller_id
  )
  const sellerProducts = visibleProductIds.length
    ? (
        await query.graph({
          entity: "product",
          filters: { id: visibleProductIds },
          fields: ["*"],
        })
      ).data
    : []

  collections.forEach((collection) => {
    ;(collection as ProductCollectionDTO & { products?: unknown[] }).products =
      sellerProducts.filter(
        (product) =>
          (product as { collection_id?: string | null }).collection_id ===
          collection.id
      )
  })
}
