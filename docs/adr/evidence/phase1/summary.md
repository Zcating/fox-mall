# Acceptance Summary

Generated: 2026-12-24T15:29:34.005Z

All passed: yes

| Script | Exit | Result | Key metrics |
| --- | ---: | --- | --- |
| inventory-concurrency.ts | 0 | PASS | scenario=100 concurrent checkouts for last unit via HTTP, concurrency=100, successes=1, rejected=99, negativeStock=false, ordersCreated=1, movementsCount=2, invariantOk=true |
| cross-tenant-isolation.ts | 0 | PASS | scenario=cross-tenant access/write/list/aggregate isolation between two merchant tenants via HTTP, casesTotal=22, rejectedCount=22, allRejected=true, cases=[22], crossTenantAllowed=false, leakChecks=30, leaks=[0] |
| payment-callback.ts | 0 | PASS | scenario=100 concurrent duplicate/out-of-order/signed callback deliveries for one payment via HTTP, callbackDeliveries=100, badSignatureRejected=true, missingSignatureRejected=true, badSignatureStatus=422, missingSignatureStatus=422, allAccepted=true, appliedEvents=3, ledgerPostings=1, ledgerBalanced=true, amountCents=10000, commissionCents=500, receivableCents=9500, shipmentCount=1, channelPaymentTxns=1, orderStatus=fulfilling, paymentStatus=captured |
| ledger-property.ts | 0 | PASS | randomOps=120000, simulatedOrders=17689, simulatedPayments=17689, simulatedRefunds=102311, conservationChecks=4972027, violations=0 |
| refund-consistency.ts | 0 | PASS | ordersTested=3, stockTimeline=[7], ledgerBalanced=true, channelNetZeroForRefundedOrders=true, inventoryRestored=true, totalRefundedCents=15000, violations=0 |
| config-behavior.ts | 0 | PASS | violations=0 |
| closed-loop.ts | 0 | PASS | merchants=2, orders=3, paidOrders=3, shippedOrders=1, completedOrders=1, reviewCount=1, refundRequests=2, refundRequestsApproved=1, refundRequestsRejected=1, refundRequestsPending=0, settlementsConfirmed=1, withdrawalsPaid=1, withdrawalsRejected=1, ledgerChecked=true, allPassed=true, violations=0 |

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
      "path": "/merchant/orders/3a5f4faa-ff72-48b0-ad9d-9a1513a71b65",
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
      "path": "/merchant/products/81875fce-5dea-4f8e-87ba-d9bd4e7aac47",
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
      "path": "/merchant/products/81875fce-5dea-4f8e-87ba-d9bd4e7aac47/submit",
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
      "path": "/merchant/products/81875fce-5dea-4f8e-87ba-d9bd4e7aac47/skus",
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
      "path": "/merchant/reconciliation/runs/93efe0f2-1376-440f-9c29-2110bf1b8600",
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
      "path": "/merchant/export?from=0&to=1798126119858",
      "status": 403,
      "rejected": true
    },
    {
      "case": "refund_cross_tenant_order",
      "method": "POST",
      "path": "/merchant/orders/3a5f4faa-ff72-48b0-ad9d-9a1513a71b65/refund",
      "status": 404,
      "rejected": true
    },
    {
      "case": "deliver_cross_tenant_order",
      "method": "POST",
      "path": "/merchant/orders/3a5f4faa-ff72-48b0-ad9d-9a1513a71b65/deliver",
      "status": 404,
      "rejected": true
    },
    {
      "case": "customer_read_cross_tenant_order_merchant_route",
      "method": "GET",
      "path": "/merchant/orders/3a5f4faa-ff72-48b0-ad9d-9a1513a71b65",
      "status": 404,
      "rejected": true
    },
    {
      "case": "customer_read_cross_tenant_order_customer_route",
      "method": "GET",
      "path": "/orders/3a5f4faa-ff72-48b0-ad9d-9a1513a71b65",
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
    "aTenantId": "a6f51239-5456-4632-a638-50dc49666fab",
    "bTenantId": "cc8173f4-e58a-4d0e-84c2-4eb928ad741a",
    "orderAId": "4a01ad71-8774-402b-97b4-89a5a457f14b",
    "orderBId": "3a5f4faa-ff72-48b0-ad9d-9a1513a71b65",
    "runAId": "71f65773-f437-4356-b32e-e3dc037651bd",
    "runBId": "93efe0f2-1376-440f-9c29-2110bf1b8600",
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
    "orderId": "f1d2f8ec-5deb-468d-9e47-0f754182327e",
    "refundId": "703162a2-9adb-4b62-a565-ddc1c4e71e1e",
    "amountCents": 5000,
    "commissionReversalCents": 250,
    "receivableReversalCents": 4750,
    "orderStatus": "refunded",
    "restocked": true,
    "channelNetCents": 0,
    "ledgerNetCents": 0
  },
  "partialRefunds": {
    "orderId": "b9eaed68-3817-4cac-ba5a-5b6de27bff69",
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
    "orderId": "4686a4af-685f-4783-9050-2daf61c54671",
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
      "id": "703deeaf-4fc4-4a92-88b7-f019f82d177b",
      "subtotalCents": 8000,
      "discountCents": 500,
      "payableCents": 7500,
      "commissionCents": 375,
      "receivableCents": 7125
    },
    "orderB": {
      "id": "a0fa80e2-6fd1-48de-b253-9f0bc99ff7fd",
      "subtotalCents": 3000,
      "discountCents": 0,
      "payableCents": 3000,
      "commissionCents": 150,
      "refundedCents": 3000,
      "refundId": "88ff57e2-f0ab-43d0-9279-5759aab6fa0e"
    },
    "orderB2": {
      "id": "9f7f0e6f-1443-46a2-b458-e31391078197",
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
      "id": "0fb9616d-d5f8-4788-b442-adc916fca1f0",
      "status": "matched",
      "exceptionCount": 0,
      "netCents": 7500
    },
    "runB": {
      "id": "c21e99bc-e078-436f-af47-cc168eedcf18",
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
    "paymentTransactionId": "3c47327b-38ac-4823-9b4c-a907b13bb395",
    "settlementTransactionId": "39df94dd-c96e-4f75-a701-4480368843d6",
    "withdrawalTransactionId": "010dc18d-13ed-41fa-8c0f-d504086115c5",
    "invariantsHold": true
  },
  "rbac": {
    "supportSettlementConfirmStatus": 403,
    "supportWithdrawalApproveStatus": 403,
    "supportBannerCreateStatus": 403
  },
  "content": {
    "bannerId": "b3d6e3c4-6f5b-4100-abef-0bc4e866e697",
    "recommendationSlotKey": "home-my1pw4w0lmsn",
    "activityId": "6e95a60d-a5a9-40c4-a56d-6778a7e5f974"
  }
}
```

