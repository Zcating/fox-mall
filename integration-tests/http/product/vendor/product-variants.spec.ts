import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"

import { createSellerUser } from "../../../helpers/create-seller-user"
import {
  assignProductsToSeller,
  createVendorProduct,
} from "../../../helpers/create-product"

jest.setTimeout(60000)

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Vendor - product variant list scoping", () => {
      let appContainer: MedusaContainer
      let sellerA: any
      let headersA: any
      let headersB: any

      beforeAll(() => {
        appContainer = getContainer()
      })

      beforeEach(async () => {
        const a = await createSellerUser(appContainer, {
          email: "variants-a@test.com",
          name: "Variants A Store",
        })
        sellerA = a.seller
        headersA = a.headers
        const b = await createSellerUser(appContainer, {
          email: "variants-b@test.com",
          name: "Variants B Store",
        })
        headersB = b.headers
      })

      const variantIds = async (headers: any) => {
        const response = await api.get(
          "/vendor/product-variants?limit=100",
          headers
        )
        expect(response.status).toEqual(200)
        return response.data.variants.map((v: { id: string }) => v.id)
      }

      it("only lists variants of the seller's own products", async () => {
        const proposedByA = await createVendorProduct(api, headersA, {
          title: "A Proposed",
          status: "proposed",
          sku: "A-PROPOSED",
        })
        const publishedByB = await createVendorProduct(api, headersB, {
          title: "B Published",
          status: "published",
          sku: "B-PUBLISHED",
        })

        const idsA = await variantIds(headersA)
        expect(idsA).toContain(proposedByA.variants[0].id)
        expect(idsA).not.toContain(publishedByB.variants[0].id)

        const idsB = await variantIds(headersB)
        expect(idsB).toContain(publishedByB.variants[0].id)
        expect(idsB).not.toContain(proposedByA.variants[0].id)
      })

      it("lists variants of a product assigned to the seller and hides them from others", async () => {
        const assignedToB = await createVendorProduct(api, headersB, {
          title: "Assigned To B",
          status: "published",
          sku: "ASSIGNED-B",
        })
        const assignedToA = await createVendorProduct(api, headersB, {
          title: "Granted To A",
          status: "published",
          sku: "GRANTED-A",
        })
        await assignProductsToSeller(appContainer, sellerA.id, [assignedToA.id])

        const idsA = await variantIds(headersA)
        expect(idsA).not.toContain(assignedToB.variants[0].id)
        expect(idsA).toContain(assignedToA.variants[0].id)

        const idsB = await variantIds(headersB)
        expect(idsB).toContain(assignedToB.variants[0].id)
        expect(idsB).toContain(assignedToA.variants[0].id)
      })
    })
  },
})
