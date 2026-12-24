# Acceptance Summary

Generated: 2026-12-24T16:58:49.728Z

All passed: yes

| Script | Exit | Result | Key metrics |
| --- | ---: | --- | --- |
| seed-accounts.ts | 0 | PASS | adminLogin=200, adminRoles=[1], supportLogin=200, supportOldPasswordRejected=401, oldAdminRejected=[2], customerLogin=200, customerUserId=test-customer-user, customerTenant=platform, customerEndpoints=[4], merchantLogin=200, merchantUserId=test-merchant-admin-user, merchantTenant=tenant-test-merchant, merchantTenantSlug=test-merchant, merchantEndpoints=[4], qualificationStatus=verified, qualificationLicenseMatches=true, shopProfileDisplayNameMatches=true, merchantTenantNameMatches=true, seedRerunExitCode=0, seedRerunLog=[00:57:11.014] INFO (#2): seed: platform tenant + test merchant tenant + 4 accounts + qualification + shop profile + 4 settings ready (migrations applied: 0), tenantsAfterReseed=2 |
| inventory-concurrency.ts | 0 | PASS | scenario=100 concurrent checkouts for last unit via HTTP, concurrency=100, successes=1, rejected=99, negativeStock=false, ordersCreated=1, movementsCount=2, invariantOk=true |
| cross-tenant-isolation.ts | 0 | PASS | scenario=cross-tenant access/write/list/aggregate isolation between two merchant tenants via HTTP, casesTotal=22, rejectedCount=22, allRejected=true, cases=[22], crossTenantAllowed=false, leakChecks=30, leaks=[0] |
| payment-callback.ts | 0 | PASS | scenario=100 concurrent duplicate/out-of-order/signed callback deliveries for one payment via HTTP, callbackDeliveries=100, badSignatureRejected=true, missingSignatureRejected=true, badSignatureStatus=422, missingSignatureStatus=422, allAccepted=true, appliedEvents=3, ledgerPostings=1, ledgerBalanced=true, amountCents=10000, commissionCents=500, receivableCents=9500, shipmentCount=1, channelPaymentTxns=1, orderStatus=fulfilling, paymentStatus=captured |
| ledger-property.ts | 0 | PASS | randomOps=120000, simulatedOrders=17689, simulatedPayments=17689, simulatedRefunds=102311, conservationChecks=4972027, violations=0 |
| refund-consistency.ts | 0 | PASS | ordersTested=3, stockTimeline=[7], ledgerBalanced=true, channelNetZeroForRefundedOrders=true, inventoryRestored=true, totalRefundedCents=15000, violations=0 |
| config-behavior.ts | 0 | PASS | violations=0 |
| closed-loop.ts | 0 | PASS | merchants=2, orders=3, paidOrders=3, shippedOrders=1, completedOrders=1, reviewCount=1, refundRequests=2, refundRequestsApproved=1, refundRequestsRejected=1, refundRequestsPending=0, settlementsConfirmed=1, withdrawalsPaid=1, withdrawalsRejected=1, ledgerChecked=true, allPassed=true, violations=0 |

## seed-accounts

```json
{
  "adminLogin": 200,
  "adminRoles": [
    "platform_admin"
  ],
  "supportLogin": 200,
  "supportOldPasswordRejected": 401,
  "oldAdminRejected": [
    401,
    401
  ],
  "customerLogin": 200,
  "customerUserId": "test-customer-user",
  "customerTenant": "platform",
  "customerEndpoints": [
    "/storefront/addresses",
    "/storefront/cart",
    "/storefront/orders",
    "/storefront/favorites"
  ],
  "merchantLogin": 200,
  "merchantUserId": "test-merchant-admin-user",
  "merchantTenant": "tenant-test-merchant",
  "merchantTenantSlug": "test-merchant",
  "merchantEndpoints": [
    "/merchant/products",
    "/merchant/orders",
    "/merchant/shop-profile",
    "/merchant/finance/balance"
  ],
  "qualificationStatus": "verified",
  "qualificationLicenseMatches": true,
  "shopProfileDisplayNameMatches": true,
  "merchantTenantNameMatches": true,
  "seedRerunExitCode": 0,
  "seedRerunLog": "[00:57:11.014] INFO (#2): seed: platform tenant + test merchant tenant + 4 accounts + qualification + shop profile + 4 settings ready (migrations applied: 0)",
  "tenantsAfterReseed": 2
}
```

## inventory-concurrency

```json
{
  "scenario": "100 concurrent checkouts for last unit via HTTP",
  "concurrency": 100,
  "successes": 1,
  "rejected": 99,
  "statusCounts": {
    "200": 1,
    "422": 99
  },
  "stockBefore": {
    "onHand": 1,
    "reserved": 0,
    "available": 1
  },
  "stockAfter": {
    "onHand": 1,
    "reserved": 1,
    "available": 0
  },
  "negativeStock": false,
  "ordersCreated": 1,
  "movementsCount": 2,
  "invariantOk": true
}
```

## cross-tenant-isolation

```json
{
  "scenario": "cross-tenant access/write/list/aggregate isolation between two merchant tenants via HTTP",
  "casesTotal": 22,
  "rejectedCount": 22,
  "allRejected": true,
  "cases": [
    {
      "case": "read_cross_tenant_order_by_id",
      "method": "GET",
      "path": "/merchant/orders/b2460677-5515-4a65-be85-9e2acb56ef34",
      "status": 404,
      "rejected": true
    },
    {
      "case": "list_cross_tenant_orders_via_header",
      "method": "GET",
      "path": "/merchant/orders",
      "status": 403,
      "rejected": true
    },
    {
      "case": "read_cross_tenant_product_by_id",
      "method": "GET",
      "path": "/merchant/products/bb6ad946-9cff-4a30-9e8f-8bc32f2d227a",
      "status": 404,
      "rejected": true
    },
    {
      "case": "list_cross_tenant_products_via_header",
      "method": "GET",
      "path": "/merchant/products",
      "status": 403,
      "rejected": true
    },
    {
      "case": "submit_cross_tenant_product",
      "method": "POST",
      "path": "/merchant/products/bb6ad946-9cff-4a30-9e8f-8bc32f2d227a/submit",
      "status": 404,
      "rejected": true
    },
    {
      "case": "create_product_in_tenant_b_via_header",
      "method": "POST",
      "path": "/merchant/products",
      "status": 403,
      "rejected": true
    },
    {
      "case": "add_sku_to_cross_tenant_product",
      "method": "POST",
      "path": "/merchant/products/bb6ad946-9cff-4a30-9e8f-8bc32f2d227a/skus",
      "status": 404,
      "rejected": true
    },
    {
      "case": "receive_stock_into_cross_tenant_inventory",
      "method": "POST",
      "path": "/merchant/inventory/receive",
      "status": 404,
      "rejected": true
    },
    {
      "case": "list_cross_tenant_inventory_via_header",
      "method": "GET",
      "path": "/merchant/inventory",
      "status": 403,
      "rejected": true
    },
    {
      "case": "list_cross_tenant_reconciliation_runs_via_header",
      "method": "GET",
      "path": "/merchant/reconciliation/runs",
      "status": 403,
      "rejected": true
    },
    {
      "case": "read_cross_tenant_reconciliation_run_by_id",
      "method": "GET",
      "path": "/merchant/reconciliation/runs/ee47e9ae-7062-454f-9fd6-9e23ce5f666a",
      "status": 404,
      "rejected": true
    },
    {
      "case": "list_cross_tenant_outbox_via_header",
      "method": "GET",
      "path": "/merchant/outbox",
      "status": 403,
      "rejected": true
    },
    {
      "case": "read_cross_tenant_config_via_header",
      "method": "GET",
      "path": "/merchant/config",
      "status": 403,
      "rejected": true
    },
    {
      "case": "write_cross_tenant_config_via_header",
      "method": "PUT",
      "path": "/merchant/config/commission_bps",
      "status": 403,
      "rejected": true
    },
    {
      "case": "export_cross_tenant_bundle_via_header",
      "method": "GET",
      "path": "/merchant/export?from=0&to=1798131509297",
      "status": 403,
      "rejected": true
    },
    {
      "case": "refund_cross_tenant_order",
      "method": "POST",
      "path": "/merchant/orders/b2460677-5515-4a65-be85-9e2acb56ef34/refund",
      "status": 404,
      "rejected": true
    },
    {
      "case": "deliver_cross_tenant_order",
      "method": "POST",
      "path": "/merchant/orders/b2460677-5515-4a65-be85-9e2acb56ef34/deliver",
      "status": 404,
      "rejected": true
    },
    {
      "case": "customer_read_cross_tenant_order_merchant_route",
      "method": "GET",
      "path": "/merchant/orders/b2460677-5515-4a65-be85-9e2acb56ef34",
      "status": 404,
      "rejected": true
    },
    {
      "case": "customer_read_cross_tenant_order_customer_route",
      "method": "GET",
      "path": "/orders/b2460677-5515-4a65-be85-9e2acb56ef34",
      "status": 404,
      "rejected": true
    },
    {
      "case": "merchant_admin_read_platform_audit_logs",
      "method": "GET",
      "path": "/platform/audit-logs?limit=10",
      "status": 403,
      "rejected": true
    },
    {
      "case": "support_run_platform_reconciliation_rbac_denied",
      "method": "POST",
      "path": "/platform/reconciliation/run",
      "status": 403,
      "rejected": true
    },
    {
      "case": "support_provision_tenant_rbac_denied",
      "method": "POST",
      "path": "/platform/tenants",
      "status": 403,
      "rejected": true
    }
  ],
  "crossTenantAllowed": false,
  "leakChecks": 30,
  "leaks": [],
  "setup": {
    "aTenantId": "8dcba421-626d-4a49-ae24-c4bc183e7d98",
    "bTenantId": "159ccd55-1e3b-439b-9e72-20f7ba5f6c75",
    "orderAId": "51108f45-97ca-43bd-92cd-ee1d339a1184",
    "orderBId": "b2460677-5515-4a65-be85-9e2acb56ef34",
    "runAId": "f275adaa-817f-41d3-ab00-f038b1399b72",
    "runBId": "ee47e9ae-7062-454f-9fd6-9e23ce5f666a",
    "businessDate": "2026-12-24"
  }
}
```

## payment-callback

```json
{
  "scenario": "100 concurrent duplicate/out-of-order/signed callback deliveries for one payment via HTTP",
  "callbackDeliveries": 100,
  "badSignatureRejected": true,
  "missingSignatureRejected": true,
  "badSignatureStatus": 422,
  "missingSignatureStatus": 422,
  "allAccepted": true,
  "deliveryStatusCounts": {
    "200": 100
  },
  "outcomes": {
    "applied": 3,
    "duplicate": 97
  },
  "appliedEvents": 3,
  "ledgerPostings": 1,
  "ledgerBalanced": true,
  "amountCents": 10000,
  "commissionCents": 500,
  "receivableCents": 9500,
  "shipmentCount": 1,
  "channelPaymentTxns": 1,
  "orderStatus": "fulfilling",
  "paymentStatus": "captured"
}
```

## ledger-property

```json
{
  "randomOps": 120000,
  "simulatedOrders": 17689,
  "simulatedPayments": 17689,
  "simulatedRefunds": 102311,
  "conservationChecks": 4972027,
  "violations": 0,
  "reconciliation": {
    "status": "matched",
    "exceptions": 0,
    "channelNetCents": 9000,
    "ledgerNetCents": 9000,
    "ordersNetCents": 9000,
    "settlement": {
      "settlementCycle": "T+1",
      "businessDate": "2026-12-24",
      "nextSettlementDate": "2026-12-25",
      "merchantNetCents": 8550,
      "commissionCents": 450,
      "refundCents": 6000
    }
  }
}
```

## refund-consistency

```json
{
  "ordersTested": 3,
  "fullRefund": {
    "orderId": "2901a880-22c9-49e3-98d7-37c416802a2a",
    "refundId": "2394c224-d4f1-41c9-8115-2744a0a14b20",
    "amountCents": 5000,
    "commissionReversalCents": 250,
    "receivableReversalCents": 4750,
    "orderStatus": "refunded",
    "restocked": true,
    "channelNetCents": 0,
    "ledgerNetCents": 0
  },
  "partialRefunds": {
    "orderId": "5e714cd9-34f2-4ef4-862b-ba1cdfa0b8bc",
    "count": 2,
    "amountsCents": [
      1000,
      1000
    ],
    "commissionReversalsCents": [
      50,
      50
    ],
    "receivableReversalsCents": [
      950,
      950
    ],
    "cumulativeRefundedCents": 2000,
    "cumulativeCommissionCents": 100,
    "cumulativeReceivableCents": 1900,
    "noRestockOnPartial": true,
    "finalFullRefundAmountCents": 3000,
    "finalOrderStatus": "refunded"
  },
  "timeoutRefund": {
    "orderId": "d5cdc11e-e5a3-4710-b878-f3e912b2ff4b",
    "blockedBeforeDeadline": true,
    "blockedStatus": 422,
    "succeededAfterDeadline": true,
    "refundAmountCents": 5000,
    "orderStatus": "refunded"
  },
  "stockTimeline": [
    {
      "step": "after 3 captured orders",
      "onHand": 7,
      "reserved": 0,
      "available": 7
    },
    {
      "step": "after C timeout rejected",
      "onHand": 7,
      "reserved": 0,
      "available": 7
    },
    {
      "step": "after A full refund",
      "onHand": 8,
      "reserved": 0,
      "available": 8
    },
    {
      "step": "after B partial refund 1",
      "onHand": 8,
      "reserved": 0,
      "available": 8
    },
    {
      "step": "after B partial refund 2",
      "onHand": 8,
      "reserved": 0,
      "available": 8
    },
    {
      "step": "after B full refund",
      "onHand": 9,
      "reserved": 0,
      "available": 9
    },
    {
      "step": "after C timeout refund",
      "onHand": 10,
      "reserved": 0,
      "available": 10
    }
  ],
  "ledgerBalanced": true,
  "channelNetZeroForRefundedOrders": true,
  "inventoryRestored": true,
  "accountTotals": {
    "platformCommissionNet": 0,
    "merchantReceivableNet": 0,
    "userPaymentNet": 15000,
    "refundBalanceSigned": -15000,
    "refundCredits": 15000,
    "totalDebit": 30000,
    "totalCredit": 30000
  },
  "totalRefundedCents": 15000,
  "violations": 0
}
```

## config-behavior

```json
{
  "commission": {
    "defaultBps": 500,
    "platformChangedBps": 800,
    "merchantOverrideBps": 1200,
    "clearedBps": 800,
    "orderCommissions": [
      800,
      1200,
      800
    ],
    "ledgerCommissionCredits": [
      800,
      1200,
      800
    ],
    "ledgerReceivableCredits": [
      9200,
      8800,
      9200
    ],
    "invalidValueStatus": 400,
    "invalidValueRejected": true
  },
  "refundPolicy": {
    "partialAllowedBefore": true,
    "effectivePartialAllowedAfter": false,
    "effectiveRestockOnFullAfter": false,
    "partialRejectedAfter": true,
    "partialRejectedStatus": 422,
    "fullRefundSucceeded": true,
    "fullRefundAmountCents": 10000,
    "restockSkippedAfterDisable": true,
    "inventoryBefore": {
      "onHand": 17,
      "reserved": 0,
      "available": 17
    },
    "inventoryAfter": {
      "onHand": 17,
      "reserved": 0,
      "available": 17
    }
  },
  "settlement": {
    "default": {
      "cycle": "T+1",
      "businessDate": "2026-12-24",
      "nextSettlementDate": "2026-12-25",
      "merchantNetCents": 18000,
      "commissionCents": 2000,
      "refundCents": 10000
    },
    "afterT0": {
      "cycle": "T+0",
      "nextSettlementDate": "2026-12-24"
    },
    "afterWeekly": {
      "cycle": "weekly",
      "nextSettlementDate": "2026-12-28"
    },
    "afterClear": {
      "cycle": "T+1",
      "nextSettlementDate": "2026-12-25"
    }
  },
  "coupon": {
    "appliedDiscountCents": 1000,
    "payableCents": 9000,
    "subtotalCents": 10000,
    "couponCode": "SAVE1000",
    "disabledCheckoutStatus": 400,
    "disabledOrderCreated": false
  },
  "violations": 0
}
```

## closed-loop

```json
{
  "merchants": 2,
  "orders": 3,
  "paidOrders": 3,
  "shippedOrders": 1,
  "completedOrders": 1,
  "reviewCount": 1,
  "refundRequests": 2,
  "refundRequestsApproved": 1,
  "refundRequestsRejected": 1,
  "refundRequestsPending": 0,
  "settlementsConfirmed": 1,
  "withdrawalsPaid": 1,
  "withdrawalsRejected": 1,
  "ledgerChecked": true,
  "allPassed": true,
  "violations": 0,
  "amounts": {
    "orderA": {
      "id": "6d4ade32-5acb-469e-a4f0-4fc5d81166ad",
      "subtotalCents": 8000,
      "discountCents": 500,
      "payableCents": 7500,
      "commissionCents": 375,
      "receivableCents": 7125
    },
    "orderB": {
      "id": "6c126cee-96b9-4019-a326-2a9211db6195",
      "subtotalCents": 3000,
      "discountCents": 0,
      "payableCents": 3000,
      "commissionCents": 150,
      "refundedCents": 3000,
      "refundId": "fcc8e15d-7eeb-4a18-95aa-bcd79291cfdc"
    },
    "orderB2": {
      "id": "0c081ef2-7ca7-4a97-afa8-e67b0f7c2b26",
      "subtotalCents": 3000,
      "payableCents": 3000,
      "commissionCents": 150,
      "receivableCents": 2850
    },
    "settlementA": 7125,
    "settlementB": 2850,
    "withdrawalPaid": 3562,
    "withdrawalRejected": 1000
  },
  "reconciliation": {
    "businessDate": "2026-12-24",
    "runA": {
      "id": "c3a62cd6-5572-4465-983d-dda27aef72be",
      "status": "matched",
      "exceptionCount": 0,
      "netCents": 7500
    },
    "runB": {
      "id": "0017a9b9-e18d-4aa8-8b36-63e7dd8b7c0c",
      "status": "matched",
      "exceptionCount": 0,
      "netCents": 3000
    }
  },
  "balances": {
    "merchantABeforeSettlement": {
      "receivableCents": 7125,
      "balanceCents": 0,
      "pendingSettlementCents": 7125,
      "pendingWithdrawalCents": 0,
      "availableCents": 0
    },
    "merchantAAfterSettlement": {
      "receivableCents": 0,
      "balanceCents": 7125,
      "pendingSettlementCents": 0,
      "pendingWithdrawalCents": 0,
      "availableCents": 7125
    },
    "merchantAAfterWithdrawalPaid": {
      "receivableCents": 0,
      "balanceCents": 3563,
      "pendingSettlementCents": 0,
      "pendingWithdrawalCents": 0,
      "availableCents": 3563
    },
    "merchantAAfterWithdrawalRejected": {
      "receivableCents": 0,
      "balanceCents": 3563,
      "pendingSettlementCents": 0,
      "pendingWithdrawalCents": 0,
      "availableCents": 3563
    },
    "merchantB": {
      "receivableCents": 2850,
      "balanceCents": 0,
      "pendingSettlementCents": 2850,
      "pendingWithdrawalCents": 0,
      "availableCents": 0
    }
  },
  "ledger": {
    "paymentTransactionId": "e580ea86-e7b1-4aba-9d12-d58577117675",
    "settlementTransactionId": "23de635b-ad30-46d6-996a-435e00bbf058",
    "withdrawalTransactionId": "0901442d-bd5b-4576-890f-08113666e65b",
    "invariantsHold": true
  },
  "rbac": {
    "supportSettlementConfirmStatus": 403,
    "supportWithdrawalApproveStatus": 403,
    "supportBannerCreateStatus": 403
  },
  "content": {
    "bannerId": "0268526a-7419-4515-86f8-53ee2658c4a4",
    "recommendationSlotKey": "home-my1t2yewybtu",
    "activityId": "a4e23e1d-ce70-483d-9a9f-4d16e2f82743"
  }
}
```

