import { defineLink } from "@medusajs/framework/utils"
import PayoutModule from "@fox-mall/core/modules/payout"

import StripeConnectorModule from "../modules/stripe-connector"

export default defineLink(
  { linkable: StripeConnectorModule.linkable.settlementLine, field: "payout_reversal_id" },
  PayoutModule.linkable.payoutReversal,
  { readOnly: true }
)
