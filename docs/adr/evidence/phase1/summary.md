# Acceptance Summary

Generated: 2026-12-24T12:27:03.143Z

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
      "path": "/merchant/orders/d1e4875b-815f-44dc-9d41-5bda229414c3",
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
      "path": "/merchant/products/98654013-91da-425f-9e92-841e994e9c4c",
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
      "path": "/merchant/products/98654013-91da-425f-9e92-841e994e9c4c/submit",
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
      "path": "/merchant/products/98654013-91da-425f-9e92-841e994e9c4c/skus",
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
      "path": "/merchant/reconciliation/runs/25c0ea4d-aaf8-44d9-bf3a-42fd3e5c6118",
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
      "path": "/merchant/export?from=0&to=1798115199867",
      "status": 403,
      "rejected": true
    },
    {
      "case": "refund_cross_tenant_order",
      "method": "POST",
      "path": "/merchant/orders/d1e4875b-815f-44dc-9d41-5bda229414c3/refund",
      "status": 404,
      "rejected": true
    },
    {
      "case": "deliver_cross_tenant_order",
      "method": "POST",
      "path": "/merchant/orders/d1e4875b-815f-44dc-9d41-5bda229414c3/deliver",
      "status": 404,
      "rejected": true
    },
    {
      "case": "customer_read_cross_tenant_order_merchant_route",
      "method": "GET",
      "path": "/merchant/orders/d1e4875b-815f-44dc-9d41-5bda229414c3",
      "status": 404,
      "rejected": true
    },
    {
      "case": "customer_read_cross_tenant_order_customer_route",
      "method": "GET",
      "path": "/orders/d1e4875b-815f-44dc-9d41-5bda229414c3",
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
    "aTenantId": "b66d4895-86e2-47cf-879f-3dc5253b04a7",
    "bTenantId": "93052f1b-5033-4b74-a50f-7eb62d51f93e",
    "orderAId": "c94d6b21-a1cd-47e5-a311-25e8a748046e",
    "orderBId": "d1e4875b-815f-44dc-9d41-5bda229414c3",
    "runAId": "a4b3d733-b396-4f54-a1a7-89d15445680f",
    "runBId": "25c0ea4d-aaf8-44d9-bf3a-42fd3e5c6118",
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
    "orderId": "0170b4e6-4207-417c-908d-77d04a7ce473",
    "refundId": "8545c177-181c-4d2a-b86e-14022f89674b",
    "amountCents": 5000,
    "commissionReversalCents": 250,
    "receivableReversalCents": 4750,
    "orderStatus": "refunded",
    "restocked": true,
    "channelNetCents": 0,
    "ledgerNetCents": 0
  },
  "partialRefunds": {
    "orderId": "78a01279-155f-41b1-9f7a-00f8ee73d29a",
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
    "orderId": "4a2546f9-b980-4263-83d4-ac6cd15cb226",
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
      "id": "9d210f99-66f3-4108-9e70-02f49cb3b85f",
      "subtotalCents": 8000,
      "discountCents": 500,
      "payableCents": 7500,
      "commissionCents": 375,
      "receivableCents": 7125
    },
    "orderB": {
      "id": "d979b3f5-e010-4730-adc9-9d94eb53cce6",
      "subtotalCents": 3000,
      "discountCents": 0,
      "payableCents": 3000,
      "commissionCents": 150,
      "refundedCents": 3000,
      "refundId": "4a257652-3188-4a2f-b1e3-f5c280c8ce04"
    },
    "orderB2": {
      "id": "7365ae92-cc3c-41a2-b74f-938395e8ebf6",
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
      "id": "c9ebe75e-396b-4572-99b3-a5fbbfb3bc53",
      "status": "matched",
      "exceptionCount": 0,
      "netCents": 7500
    },
    "runB": {
      "id": "bdbb56fe-25cf-4ab0-b330-b24b2fcb3bbf",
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
    "paymentTransactionId": "c9db9661-95a0-46e7-9a89-5ff4ff070717",
    "settlementTransactionId": "6949dd86-c004-43e3-a372-f55cd228c2ab",
    "withdrawalTransactionId": "057f81a1-3b69-46d7-a8e2-9c126db07ba8",
    "invariantsHold": true
  },
  "rbac": {
    "supportSettlementConfirmStatus": 403,
    "supportWithdrawalApproveStatus": 403,
    "supportBannerCreateStatus": 403
  },
  "content": {
    "bannerId": "f480ebd8-14f1-4c6e-b47f-10380d002022",
    "recommendationSlotKey": "home-my1jdfx1ujpe",
    "activityId": "2f10ebe3-98f0-4b7f-aae3-6fef46e22de5"
  }
}
```

