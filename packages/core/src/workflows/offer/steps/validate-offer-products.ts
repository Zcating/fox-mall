import { createStep } from "@medusajs/framework/workflows-sdk"
import { MedusaError, ProductStatus } from "@medusajs/framework/utils"

import { getSellerMyProductIds } from "../../../api/vendor/products/helpers"

export const validateOfferProductsStepId = "validate-offer-products"

export type ValidateOfferProductsStepInput = {
  offers: { seller_id: string; variant_id: string }[]
  variants: {
    id: string
    product?: { id: string; status?: string } | null
  }[]
}

export const validateOfferProductsStep = createStep(
  validateOfferProductsStepId,
  async ({ offers, variants }: ValidateOfferProductsStepInput, { container }) => {
    const productByVariant = new Map(
      variants.map((variant) => [variant.id, variant.product ?? null])
    )

    const productIdsBySeller = new Map<string, Set<string>>()
    for (const offer of offers) {
      const product = productByVariant.get(offer.variant_id)
      if (!product) {
        continue
      }
      if (!productIdsBySeller.has(offer.seller_id)) {
        productIdsBySeller.set(offer.seller_id, new Set())
      }
      productIdsBySeller.get(offer.seller_id)!.add(product.id)
    }

    const ownedIdsBySeller = new Map<string, Set<string>>()
    for (const [sellerId, productIds] of productIdsBySeller) {
      ownedIdsBySeller.set(
        sellerId,
        new Set(
          await getSellerMyProductIds(container, sellerId, Array.from(productIds))
        )
      )
    }

    for (const offer of offers) {
      const product = productByVariant.get(offer.variant_id)
      if (!product) {
        continue
      }
      if (product.status === ProductStatus.REJECTED) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Product ${product.id} was rejected and cannot be offered`
        )
      }
      if (!ownedIdsBySeller.get(offer.seller_id)?.has(product.id)) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `Product ${product.id} is not available to this seller`
        )
      }
    }
  }
)
