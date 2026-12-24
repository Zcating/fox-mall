# Acceptance Summary

Generated: 2026-12-24T09:52:01.706Z

All passed: yes

| Script | Exit | Result | Key metrics |
| --- | ---: | --- | --- |
| inventory-concurrency.ts | 0 | PASS | scenario=100 concurrent checkouts for last unit via HTTP, concurrency=100, successes=1, rejected=99, negativeStock=false, ordersCreated=1, movementsCount=2, invariantOk=true |
| cross-tenant-isolation.ts | 0 | PASS | scenario=cross-tenant access/write/list/aggregate isolation between two merchant tenants via HTTP, casesTotal=22, rejectedCount=22, allRejected=true, cases=[22], crossTenantAllowed=false, leakChecks=30, leaks=[0] |
| payment-callback.ts | 0 | PASS | scenario=100 concurrent duplicate/out-of-order/signed callback deliveries for one payment via HTTP, callbackDeliveries=100, badSignatureRejected=true, missingSignatureRejected=true, badSignatureStatus=422, missingSignatureStatus=422, allAccepted=true, appliedEvents=3, ledgerPostings=1, ledgerBalanced=true, amountCents=10000, commissionCents=500, receivableCents=9500, shipmentCount=1, channelPaymentTxns=1, orderStatus=fulfilling, paymentStatus=captured |
| ledger-property.ts | 0 | PASS | randomOps=120000, simulatedOrders=17689, simulatedPayments=17689, simulatedRefunds=102311, conservationChecks=4972027, violations=0 |
| refund-consistency.ts | 0 | PASS | ordersTested=3, stockTimeline=[7], ledgerBalanced=true, channelNetZeroForRefundedOrders=true, inventoryRestored=true, totalRefundedCents=15000, violations=0 |
| config-behavior.ts | 0 | PASS | violations=0 |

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
      "path": "/merchant/orders/7be5d9e9-565b-44c4-be71-4cbbfbd8cd2c",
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
      "path": "/merchant/products/a60086ad-c35b-49e9-bebc-bbbbfe0e673b",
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
      "path": "/merchant/products/a60086ad-c35b-49e9-bebc-bbbbfe0e673b/submit",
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
      "path": "/merchant/products/a60086ad-c35b-49e9-bebc-bbbbfe0e673b/skus",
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
      "path": "/merchant/reconciliation/runs/af7a89dc-5885-451a-999c-c66d9480bbdc",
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
      "path": "/merchant/export?from=0&to=1798105915770",
      "status": 403,
      "rejected": true
    },
    {
      "case": "refund_cross_tenant_order",
      "method": "POST",
      "path": "/merchant/orders/7be5d9e9-565b-44c4-be71-4cbbfbd8cd2c/refund",
      "status": 404,
      "rejected": true
    },
    {
      "case": "deliver_cross_tenant_order",
      "method": "POST",
      "path": "/merchant/orders/7be5d9e9-565b-44c4-be71-4cbbfbd8cd2c/deliver",
      "status": 404,
      "rejected": true
    },
    {
      "case": "customer_read_cross_tenant_order_merchant_route",
      "method": "GET",
      "path": "/merchant/orders/7be5d9e9-565b-44c4-be71-4cbbfbd8cd2c",
      "status": 404,
      "rejected": true
    },
    {
      "case": "customer_read_cross_tenant_order_customer_route",
      "method": "GET",
      "path": "/orders/7be5d9e9-565b-44c4-be71-4cbbfbd8cd2c",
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
    "aTenantId": "90c853e0-ae6c-4a08-a69a-5b05213fedf7",
    "bTenantId": "ecbdc28f-4572-4ba2-ba47-7818ed6d444e",
    "orderAId": "f5f10ea9-300d-4e9d-8618-c581f9df00c1",
    "orderBId": "7be5d9e9-565b-44c4-be71-4cbbfbd8cd2c",
    "runAId": "a54e6ec9-f58f-47cc-8056-9fa3a34011dd",
    "runBId": "af7a89dc-5885-451a-999c-c66d9480bbdc",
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
    "orderId": "1e525600-c4a8-48cd-a8b9-f97d9bf695ef",
    "refundId": "3e380ac5-94b4-4578-b6ff-133f5759e178",
    "amountCents": 5000,
    "commissionReversalCents": 250,
    "receivableReversalCents": 4750,
    "orderStatus": "refunded",
    "restocked": true,
    "channelNetCents": 0,
    "ledgerNetCents": 0
  },
  "partialRefunds": {
    "orderId": "b20c2f79-0bfa-45e0-a0fc-01785072474e",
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
    "orderId": "1bf632a0-a588-4871-8e8b-fd2595ae578d",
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

