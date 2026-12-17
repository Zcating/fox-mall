process.env.MEDUSA_FF_PRODUCT_REQUEST = "true"

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import {
  createProductAttributesWorkflow,
  createProductsWorkflow,
} from "@fox-mall/core/workflows"
import { AttributeType, ProductStatus } from "@fox-mall/types"

import { createSellerUser } from "../../../helpers/create-seller-user"

jest.setTimeout(60_000)

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Vendor product edits by a seller that does not own the product", () => {
      let container: MedusaContainer
      let sellerId: string
      let sellerHeaders: { headers: Record<string, string> }

      beforeAll(() => {
        container = getContainer()
      })

      beforeEach(async () => {
        const seller = await createSellerUser(container, {
          email: "non-owner-seller@test.com",
          name: "Non Owner Seller",
        })
        sellerId = seller.seller.id
        sellerHeaders = seller.headers
      })

      const createGlobalProduct = async (title: string) => {
        const { result } = await createProductsWorkflow(container).run({
          input: {
            products: [{ title, status: ProductStatus.PUBLISHED }],
            created_by: "other-actor",
          },
        })
        return (result as { id: string }[])[0].id
      }

      it("rejects an edit request without staging a change", async () => {
        const productId = await createGlobalProduct("Shared Catalog Item")

        const res = await api
          .post(
            `/vendor/products/${productId}`,
            { title: "Proposed Title" },
            sellerHeaders
          )
          .catch((e) => e.response)
        expect(res.status).toBe(404)

        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: changes } = await query.graph({
          entity: "product_change",
          fields: ["id"],
          filters: { product_id: productId, created_by: sellerId },
        })
        expect(changes).toHaveLength(0)
      })

      it("rejects an attribute batch without staging a change", async () => {
        const productId = await createGlobalProduct("Shared Attributes")
        const { result } = await createProductAttributesWorkflow(container).run({
          input: {
            attributes: [
              { name: "Material", type: AttributeType.TEXT, values: [] },
            ],
          },
        })

        const res = await api
          .post(
            `/vendor/products/${productId}/attributes/batch`,
            { add: [{ id: result[0].id, value: "Cotton" }] },
            sellerHeaders
          )
          .catch((e) => e.response)
        expect(res.status).toBe(404)

        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: changes } = await query.graph({
          entity: "product_change",
          fields: ["id"],
          filters: { product_id: productId, created_by: sellerId },
        })
        expect(changes).toHaveLength(0)
      })

      it("rejects a delete request", async () => {
        const productId = await createGlobalProduct("Shared Keep")

        const res = await api
          .delete(`/vendor/products/${productId}`, sellerHeaders)
          .catch((e) => e.response)
        expect(res.status).toBe(404)

        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: changes } = await query.graph({
          entity: "product_change",
          fields: ["id"],
          filters: { product_id: productId, created_by: sellerId },
        })
        expect(changes).toHaveLength(0)
      })
    })
  },
})
