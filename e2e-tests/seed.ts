import type { ExecArgs, MedusaContainer } from "@medusajs/framework/types"
import { approveSellerWorkflow } from "@fox-mall/core/workflows"
import seedDemoData from "../apps/api/src/scripts/seed"
import { createAdminUser } from "./helpers/create-admin-user"
import { createSellerUser } from "./helpers/create-seller-user"

export const E2E_ADMIN = { email: "admin@medusa.js", password: "somepassword" }
export const E2E_SELLER = {
  email: "seller@medusa.js",
  password: "somepassword",
  name: "E2E Seller",
}

export async function seed(container: MedusaContainer): Promise<void> {
  await createAdminUser(null, { headers: {} }, container, {
    email: E2E_ADMIN.email,
  })

  await seedDemoData({ container, args: [] } as ExecArgs)

  const { seller } = await createSellerUser(container, {
    email: E2E_SELLER.email,
    name: E2E_SELLER.name,
  })
  await approveSellerWorkflow(container).run({
    input: { seller_id: seller.id },
  })
}
