# Acceptance Summary

Generated: 2026-12-25T10:54:33.006Z

All passed: yes

| Script | Exit | Result | Key metrics |
| --- | ---: | --- | --- |
| seed-accounts.ts | 0 | PASS | adminLogin=200, adminRoles=[1], supportLogin=200, supportOldPasswordRejected=401, oldAdminRejected=[2], customerLogin=200, customerUserId=test-customer-user, customerTenant=platform, customerEndpoints=[4], merchantLogin=200, merchantUserId=test-merchant-admin-user, merchantTenant=tenant-test-merchant, merchantTenantSlug=test-merchant, merchantEndpoints=[4], qualificationStatus=verified, qualificationLicenseMatches=true, shopProfileDisplayNameMatches=true, merchantTenantNameMatches=true, seedRerunExitCode=0, seedRerunLog=[18:52:17.901] INFO (#2): seed: platform tenant + test merchant tenant + 4 accounts + qualification + shop profile + 4 settings ready (migrations applied: 0), tenantsAfterReseed=3 |
| inventory-concurrency.ts | 0 | PASS | scenario=100 concurrent checkouts for last unit via HTTP, concurrency=100, successes=1, rejected=99, negativeStock=false, ordersCreated=1, movementsCount=2, invariantOk=true |
| cross-tenant-isolation.ts | 0 | PASS | scenario=cross-tenant access/write/list/aggregate isolation between two merchant tenants via HTTP, casesTotal=22, rejectedCount=22, allRejected=true, cases=[22], crossTenantAllowed=false, leakChecks=30, leaks=[0] |
| payment-callback.ts | 0 | PASS | scenario=100 concurrent duplicate/out-of-order/signed callback deliveries for one payment via HTTP, callbackDeliveries=100, badSignatureRejected=true, missingSignatureRejected=true, badSignatureStatus=422, missingSignatureStatus=422, allAccepted=true, appliedEvents=3, ledgerPostings=1, ledgerBalanced=true, amountCents=10000, commissionCents=500, receivableCents=9500, shipmentCount=1, channelPaymentTxns=1, orderStatus=fulfilling, paymentStatus=captured |
| ledger-property.ts | 0 | PASS | randomOps=120000, simulatedOrders=17689, simulatedPayments=17689, simulatedRefunds=102311, conservationChecks=4972027, violations=0 |
| refund-consistency.ts | 0 | PASS | ordersTested=3, stockTimeline=[7], ledgerBalanced=true, channelNetZeroForRefundedOrders=true, inventoryRestored=true, totalRefundedCents=15000, violations=0 |
| config-behavior.ts | 0 | PASS | violations=0 |
| closed-loop.ts | 0 | PASS | merchants=2, orders=3, paidOrders=3, shippedOrders=1, completedOrders=1, reviewCount=1, refundRequests=2, refundRequestsApproved=1, refundRequestsRejected=1, refundRequestsPending=0, settlementsConfirmed=1, withdrawalsPaid=1, withdrawalsRejected=1, ledgerChecked=true, allPassed=true, violations=0 |
| merchant-ui.ts | 0 | PASS | demoAccountsLogin=5, disabledLoginStatus=401, adminDomainGets=14, dashboardMetrics=[4], dashboardTrend=7, dashboardTodos=4, dashboardHotProducts=3, todoToggled=true, myProfileUpdated=true, myRequestWithdrawn=true, myExpenseCreated=true, completenessReminded=true, crmFollowupCreated=true, crmCouponSent=true, reviewReplied=true, reviewSettingsUpdated=true, campaignSummaryGmvCents=3842000, campaignLifecycle=true, purchaseCreated=true, purchaseWithoutContractStatus=422, purchaseStatusFlow=true, contractRemindWorked=true, contractIllegalTransitionRejected=true, ledgerDocCreated=true, ledgerDocStatusUpdated=true, ledgerPeriodAdvanced=true, collabAdvanced=true, chatMessageSent=true, offlineApproved=true, offlineRejected=true, offlineIllegalReviewStatus=422, subaccountsSeeded=6, subaccountLifecycle=true, disabledSubaccountLoginStatus=401, primaryAdminImmutable=true, adminSubaccountCreateStatus=400, exportKinds=17, exportChecked=17, financeExportRows=2, importCreatedCount=2, importErrorCount=2, promoBadges=3, promoCoupons=3, promoGroupBuys=1, couponClaimed=true, couponDuplicateStatus=422, groupBuyFormed=true, groupBuyDuplicateStatus=422, checks=549 |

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
  "seedRerunLog": "[18:52:17.901] INFO (#2): seed: platform tenant + test merchant tenant + 4 accounts + qualification + shop profile + 4 settings ready (migrations applied: 0)",
  "tenantsAfterReseed": 3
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
      "path": "/merchant/orders/bcb777c8-2b8b-488c-a3f6-ef05a57e8005",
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
      "path": "/merchant/products/c248241e-4df2-48c1-8874-c09848afbad5",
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
      "path": "/merchant/products/c248241e-4df2-48c1-8874-c09848afbad5/submit",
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
      "path": "/merchant/products/c248241e-4df2-48c1-8874-c09848afbad5/skus",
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
      "path": "/merchant/reconciliation/runs/fa278d98-1683-4208-ab2f-7dfecf8882a5",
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
      "path": "/merchant/export?from=0&to=1798196020119",
      "status": 403,
      "rejected": true
    },
    {
      "case": "refund_cross_tenant_order",
      "method": "POST",
      "path": "/merchant/orders/bcb777c8-2b8b-488c-a3f6-ef05a57e8005/refund",
      "status": 404,
      "rejected": true
    },
    {
      "case": "deliver_cross_tenant_order",
      "method": "POST",
      "path": "/merchant/orders/bcb777c8-2b8b-488c-a3f6-ef05a57e8005/deliver",
      "status": 404,
      "rejected": true
    },
    {
      "case": "customer_read_cross_tenant_order_merchant_route",
      "method": "GET",
      "path": "/merchant/orders/bcb777c8-2b8b-488c-a3f6-ef05a57e8005",
      "status": 404,
      "rejected": true
    },
    {
      "case": "customer_read_cross_tenant_order_customer_route",
      "method": "GET",
      "path": "/orders/bcb777c8-2b8b-488c-a3f6-ef05a57e8005",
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
    "aTenantId": "ee14d5e1-ecb6-4cf6-a7da-a5b2665d6287",
    "bTenantId": "6b520452-ca55-4aaf-8e24-1c73f40808e1",
    "orderAId": "37a2cc35-a834-4799-bb7f-e52afe0b824e",
    "orderBId": "bcb777c8-2b8b-488c-a3f6-ef05a57e8005",
    "runAId": "b9eb1df5-0568-4d2e-a8fd-db91bd96fe97",
    "runBId": "fa278d98-1683-4208-ab2f-7dfecf8882a5",
    "businessDate": "2026-12-25"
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
      "businessDate": "2026-12-25",
      "nextSettlementDate": "2026-12-26",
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
    "orderId": "1e10522e-7aab-4c5c-a62d-9f3f1bfa404a",
    "refundId": "e46aa624-c2dc-4e8d-8d6f-2dc07b38f6bd",
    "amountCents": 5000,
    "commissionReversalCents": 250,
    "receivableReversalCents": 4750,
    "orderStatus": "refunded",
    "restocked": true,
    "channelNetCents": 0,
    "ledgerNetCents": 0
  },
  "partialRefunds": {
    "orderId": "feebe94a-09b0-43de-9aae-a6dc0f04c58c",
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
    "orderId": "c792dc1e-ddb3-4c10-85b1-e9584ac2ddab",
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
      "businessDate": "2026-12-25",
      "nextSettlementDate": "2026-12-26",
      "merchantNetCents": 18000,
      "commissionCents": 2000,
      "refundCents": 10000
    },
    "afterT0": {
      "cycle": "T+0",
      "nextSettlementDate": "2026-12-25"
    },
    "afterWeekly": {
      "cycle": "weekly",
      "nextSettlementDate": "2026-12-28"
    },
    "afterClear": {
      "cycle": "T+1",
      "nextSettlementDate": "2026-12-26"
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
      "id": "72b10894-bf4a-4114-8359-ce835b69433f",
      "subtotalCents": 8000,
      "discountCents": 500,
      "payableCents": 7500,
      "commissionCents": 375,
      "receivableCents": 7125
    },
    "orderB": {
      "id": "6dfebb1f-cad0-4e8a-bbc7-6d6a2db94138",
      "subtotalCents": 3000,
      "discountCents": 0,
      "payableCents": 3000,
      "commissionCents": 150,
      "refundedCents": 3000,
      "refundId": "c46da784-587f-4ec5-bfbb-dfa1e17cd889"
    },
    "orderB2": {
      "id": "fe176cb7-3469-4139-a499-0ff8935a2f4e",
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
    "businessDate": "2026-12-25",
    "runA": {
      "id": "9701c727-59ab-4b89-b2db-2e44d7fced56",
      "status": "matched",
      "exceptionCount": 0,
      "netCents": 7500
    },
    "runB": {
      "id": "50e14097-04e6-427d-a8e5-c8428eed8413",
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
    "paymentTransactionId": "874b324f-7583-4556-a5ad-7504ad9e9e76",
    "settlementTransactionId": "684f5887-66d4-4c33-adba-effb651fdca0",
    "withdrawalTransactionId": "ff53c489-a556-4676-bf53-a5acc9f7c895",
    "invariantsHold": true
  },
  "rbac": {
    "supportSettlementConfirmStatus": 403,
    "supportWithdrawalApproveStatus": 403,
    "supportBannerCreateStatus": 403
  },
  "content": {
    "bannerId": "27851ef3-e241-48ae-bc8e-ef4c9e53254c",
    "recommendationSlotKey": "home-my2vi0g3v740",
    "activityId": "ec8ffd08-a1ca-4449-a6d4-42bd4816c239"
  }
}
```

## merchant-ui

```json
{
  "demoAccountsLogin": 5,
  "disabledLoginStatus": 401,
  "legacyAccountsLogin": {
    "merchantAdmin": "merchant_admin",
    "customer": "customer",
    "platformAdmin": "platform_admin"
  },
  "rbacDenied": {
    "orderCreateSubaccount": 403,
    "goodsCreateContract": 403,
    "supportApproveRefund": 403,
    "financeCreateCampaign": 403
  },
  "adminDomainGets": 14,
  "dashboardMetrics": [
    {
      "label": "今日成交额",
      "value": "¥12,860"
    },
    {
      "label": "待发货订单",
      "value": "23"
    },
    {
      "label": "待处理售后",
      "value": "5"
    },
    {
      "label": "在售商品",
      "value": "68"
    }
  ],
  "dashboardTrend": 7,
  "dashboardTodos": 4,
  "dashboardHotProducts": 3,
  "todoToggled": true,
  "myProfileUpdated": true,
  "myRequestWithdrawn": true,
  "myExpenseCreated": true,
  "completenessReminded": true,
  "crmFollowupCreated": true,
  "crmCouponSent": true,
  "reviewReplied": true,
  "reviewSettingsUpdated": true,
  "campaignSummaryGmvCents": 3842000,
  "campaignActiveCounts": {
    "coupon": 3,
    "seckill": 1,
    "groupbuy": 1,
    "fullreduce": 1
  },
  "campaignLifecycle": true,
  "purchaseCreated": true,
  "purchaseWithoutContractStatus": 422,
  "purchaseStatusFlow": true,
  "contractQuotaInitial": {
    "total": 300,
    "used": 114,
    "remaining": 186
  },
  "contractQuotaReleased": {
    "total": 300,
    "used": 114,
    "remaining": 186
  },
  "contractQuotaActive": {
    "total": 300,
    "used": 115,
    "remaining": 185
  },
  "contractRemindWorked": true,
  "contractIllegalTransitionRejected": true,
  "ledgerDocCreated": true,
  "ledgerDocStatusUpdated": true,
  "ledgerPeriodAdvanced": true,
  "templateLifecycle": {
    "version": 2,
    "toggled": false,
    "duplicated": true,
    "versions": 2
  },
  "collabAdvanced": true,
  "chatMessageSent": true,
  "offlineApproved": true,
  "offlineRejected": true,
  "offlineIllegalReviewStatus": 422,
  "subaccountsSeeded": 6,
  "subaccountLifecycle": true,
  "disabledSubaccountLoginStatus": 401,
  "primaryAdminImmutable": true,
  "adminSubaccountCreateStatus": 400,
  "exportKinds": 17,
  "exportChecked": 17,
  "financeExportRows": 2,
  "importCreatedCount": 2,
  "importErrorCount": 2,
  "promoBadges": 3,
  "promoCoupons": 3,
  "promoGroupBuys": 1,
  "couponClaimed": true,
  "couponDuplicateStatus": 422,
  "groupBuyFormed": true,
  "groupBuyDuplicateStatus": 422,
  "seckillOrder": {
    "subtotalCents": 3980,
    "discountCents": 0,
    "payableCents": 3980,
    "unitPriceCents": 1990
  },
  "fullreduceOrder": {
    "subtotalCents": 25600,
    "discountCents": 3000,
    "payableCents": 22600
  },
  "couponOrder": {
    "subtotalCents": 9800,
    "discountCents": 500,
    "payableCents": 9300,
    "couponCode": "CP-8C0AC3BF"
  },
  "groupBuyOrder": {
    "subtotalCents": 8900,
    "discountCents": 0,
    "payableCents": 8900,
    "unitPriceCents": 8900
  },
  "checks": 549
}
```

