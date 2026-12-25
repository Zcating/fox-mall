import { useState, type FormEvent, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, Info, Loader2, Printer } from "lucide-react"
import {
  Alert,
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  expectData,
  formatCents,
  messageOfError,
  useToast,
  type Purchase
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { exportMerchantCsv } from "@/lib/download"
import { localizeTenantError } from "@/lib/error-text"
import { formatLocalDateTime, yuanToCents } from "@/lib/merchant-format"

const CONTRACT_REQUIRED_TEXT = "采购申请需关联有效合同；未签合同的申请会被系统拦截。"

const finiteNumber = (value: number | string | null | undefined): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined

const PURCHASE_STATUS_OPTIONS = ["待审核", "进行中", "已完成", "已取消"] as const

const parseYuan = (text: string): number | undefined => {
  const trimmed = text.trim()
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return undefined
  return yuanToCents(trimmed)
}

const purchaseStatusVariant = (status: string): "warning" | "info" | "success" | "secondary" => {
  if (status === "待审核") return "warning"
  if (status === "进行中") return "info"
  if (status === "已完成") return "success"
  return "secondary"
}

const DetailItem = ({ label, children }: { readonly label: string; readonly children: ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-1">
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="break-words text-sm text-foreground">{children}</dd>
  </div>
)

export const PurchasePage = () => {
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [exporting, setExporting] = useState(false)
  const [statusFilter, setStatusFilter] = useState<string>("")

  const [purchaseDialogOpen, setPurchaseDialogOpen] = useState(false)
  const [materialText, setMaterialText] = useState("")
  const [quantityText, setQuantityText] = useState("")
  const [supplierId, setSupplierId] = useState("")
  const [amountText, setAmountText] = useState("")
  const [purchaseError, setPurchaseError] = useState<string | undefined>(undefined)

  const [trackingTargetId, setTrackingTargetId] = useState<string | undefined>(undefined)
  const [trackingText, setTrackingText] = useState("")
  const [trackingError, setTrackingError] = useState<string | undefined>(undefined)

  const [inboundTargetId, setInboundTargetId] = useState<string | undefined>(undefined)

  const [supplierDialogOpen, setSupplierDialogOpen] = useState(false)
  const [supplierNameText, setSupplierNameText] = useState("")
  const [supplierCategoryText, setSupplierCategoryText] = useState("")
  const [supplierTermsText, setSupplierTermsText] = useState("")
  const [supplierRatingText, setSupplierRatingText] = useState("")
  const [supplierError, setSupplierError] = useState<string | undefined>(undefined)

  const purchasesQuery = useQuery({
    queryKey: ["merchant", "purchases"],
    queryFn: async () => expectData(await api.GET("/merchant/ops/purchases"))
  })

  const createPurchaseMutation = useMutation({
    mutationFn: async (input: {
      readonly material: string
      readonly quantityLabel: string
      readonly supplierId: string
      readonly amountCents: number
    }) =>
      expectData(
        await api.POST("/merchant/ops/purchases", {
          body: {
            material: input.material,
            quantityLabel: input.quantityLabel,
            supplierId: input.supplierId,
            amountCents: input.amountCents
          }
        })
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(["merchant", "purchases"], data)
      void queryClient.invalidateQueries({ queryKey: ["merchant", "purchases"] })
    }
  })

  const statusMutation = useMutation({
    mutationFn: async (input: { readonly id: string; readonly status: string; readonly tracking?: string }) =>
      expectData(
        await api.POST("/merchant/ops/purchases/{id}/status", {
          params: { path: { id: input.id } },
          body:
            input.tracking === undefined
              ? { status: input.status }
              : { status: input.status, tracking: input.tracking }
        })
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(["merchant", "purchases"], data)
      void queryClient.invalidateQueries({ queryKey: ["merchant", "purchases"] })
    }
  })

  const createSupplierMutation = useMutation({
    mutationFn: async (input: {
      readonly name: string
      readonly category: string
      readonly terms: string
      readonly rating: string | undefined
    }) =>
      expectData(
        await api.POST("/merchant/ops/purchases/suppliers", {
          body: {
            name: input.name,
            category: input.category,
            terms: input.terms,
            ...(input.rating === undefined ? {} : { rating: input.rating })
          }
        })
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(["merchant", "purchases"], data)
      void queryClient.invalidateQueries({ queryKey: ["merchant", "purchases"] })
    }
  })

  const view = purchasesQuery.data
  const purchases = view?.purchases ?? []
  const suppliers = view?.suppliers ?? []
  const filteredPurchases =
    statusFilter === "" ? purchases : purchases.filter((purchase) => purchase.status === statusFilter)

  const now = new Date()
  const monthStartMs = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  const nextMonthStartMs = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime()
  const monthAmountCents = purchases
    .filter((purchase) => {
      const createdAtMs = finiteNumber(purchase.createdAtMs)
      return createdAtMs !== undefined && createdAtMs >= monthStartMs && createdAtMs < nextMonthStartMs
    })
    .reduce((sum, purchase) => sum + purchase.amountCents, 0)
  const pendingApprovalCount = purchases.filter((purchase) => purchase.status === "待审核").length
  const inTransitCount = purchases.filter((purchase) => purchase.status === "进行中").length
  const signedSupplierCount = suppliers.filter((supplier) => supplier.contractSigned).length
  const headerDescription =
    view === undefined
      ? "采购申请、审批流转与供应商管理"
      : `待审批 ${pendingApprovalCount} · 待到货 ${inTransitCount} · 本月采购额 ${formatCents(monthAmountCents)}`

  const selectedSupplier = suppliers.find((supplier) => supplier.id === supplierId)
  const trackingTarget =
    trackingTargetId === undefined ? undefined : purchases.find((purchase) => purchase.id === trackingTargetId)
  const inboundTarget =
    inboundTargetId === undefined ? undefined : purchases.find((purchase) => purchase.id === inboundTargetId)
  const trackingBusy =
    statusMutation.isPending &&
    trackingTargetId !== undefined &&
    statusMutation.variables?.id === trackingTargetId
  const savingTracking = trackingBusy && statusMutation.variables?.status === "进行中"
  const completingInbound = trackingBusy && statusMutation.variables?.status === "已完成"

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const data = await exportMerchantCsv("purchases")
      toast({ title: "已导出采购数据", description: data.filename, tone: "success" })
    } catch (error) {
      toast({ title: "导出失败", description: localizeTenantError(error), tone: "error" })
    } finally {
      setExporting(false)
    }
  }

  const handleStatusFilterChange = (value: string) => {
    const matched = PURCHASE_STATUS_OPTIONS.find((status) => status === value)
    setStatusFilter(matched ?? "")
  }

  const openPurchaseDialog = () => {
    setMaterialText("")
    setQuantityText("")
    setSupplierId("")
    setAmountText("")
    setPurchaseError(undefined)
    createPurchaseMutation.reset()
    setPurchaseDialogOpen(true)
  }

  const closePurchaseDialog = () => {
    setPurchaseDialogOpen(false)
    setPurchaseError(undefined)
    createPurchaseMutation.reset()
  }

  const handlePurchaseSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (createPurchaseMutation.isPending) return
    setPurchaseError(undefined)
    const material = materialText.trim()
    if (material.length === 0) {
      setPurchaseError("请填写物料名称。")
      return
    }
    const quantityLabel = quantityText.trim()
    if (quantityLabel.length === 0) {
      setPurchaseError("请填写采购数量。")
      return
    }
    if (supplierId === "") {
      setPurchaseError("请选择供应商。")
      return
    }
    const amountCents = parseYuan(amountText)
    if (amountCents === undefined || amountCents <= 0) {
      setPurchaseError("请输入大于 0 的采购金额（元，最多两位小数）。")
      return
    }
    try {
      await createPurchaseMutation.mutateAsync({ material, quantityLabel, supplierId, amountCents })
      closePurchaseDialog()
      toast({
        title: "采购申请已创建",
        description: "采购单已进入待审核，提交审批后开始履约。",
        tone: "success"
      })
    } catch (error) {
      const raw = messageOfError(error)
      if (raw.includes("supplier_contract_required") || raw.includes("合同")) {
        setPurchaseError(CONTRACT_REQUIRED_TEXT)
        toast({ title: CONTRACT_REQUIRED_TEXT, tone: "error" })
        return
      }
      const text = localizeTenantError(error)
      setPurchaseError(text)
      toast({ title: "采购申请提交失败", description: text, tone: "error" })
    }
  }

  const handleSubmitApproval = (purchase: Purchase) => {
    if (statusMutation.isPending) return
    statusMutation.mutate(
      { id: purchase.id, status: "进行中" },
      {
        onSuccess: () => {
          toast({
            title: "已提交审批",
            description: `采购单 ${purchase.purchaseNo} 已进入进行中，等待供应商发货。`,
            tone: "success"
          })
        },
        onError: (error) => {
          toast({ title: "提交审批失败", description: localizeTenantError(error), tone: "error" })
        }
      }
    )
  }

  const openTracking = (purchase: Purchase) => {
    setTrackingText(purchase.tracking)
    setTrackingError(undefined)
    statusMutation.reset()
    setTrackingTargetId(purchase.id)
  }

  const closeTracking = () => {
    if (trackingBusy) return
    setTrackingTargetId(undefined)
    setTrackingText("")
    setTrackingError(undefined)
    statusMutation.reset()
  }

  const saveTracking = (purchase: Purchase) => {
    if (statusMutation.isPending) return
    setTrackingError(undefined)
    statusMutation.mutate(
      { id: purchase.id, status: "进行中", tracking: trackingText.trim() },
      {
        onSuccess: () => {
          setTrackingTargetId(undefined)
          setTrackingText("")
          toast({
            title: "跟踪信息已更新",
            description: `采购单 ${purchase.purchaseNo} 的物流跟踪已保存。`,
            tone: "success"
          })
        },
        onError: (error) => setTrackingError(localizeTenantError(error))
      }
    )
  }

  const completePurchase = (purchase: Purchase) => {
    if (statusMutation.isPending) return
    setTrackingError(undefined)
    statusMutation.mutate(
      { id: purchase.id, status: "已完成", tracking: trackingText.trim() },
      {
        onSuccess: () => {
          setTrackingTargetId(undefined)
          setTrackingText("")
          toast({
            title: "已确认入库",
            description: `采购单 ${purchase.purchaseNo} 已完成入库，入库记录已生成。`,
            tone: "success"
          })
        },
        onError: (error) => setTrackingError(localizeTenantError(error))
      }
    )
  }

  const openSupplierDialog = () => {
    setSupplierNameText("")
    setSupplierCategoryText("")
    setSupplierTermsText("")
    setSupplierRatingText("")
    setSupplierError(undefined)
    createSupplierMutation.reset()
    setSupplierDialogOpen(true)
  }

  const closeSupplierDialog = () => {
    setSupplierDialogOpen(false)
    setSupplierError(undefined)
    createSupplierMutation.reset()
  }

  const handleSupplierSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (createSupplierMutation.isPending) return
    setSupplierError(undefined)
    const name = supplierNameText.trim()
    if (name.length === 0) {
      setSupplierError("请填写供应商名称。")
      return
    }
    const category = supplierCategoryText.trim()
    if (category.length === 0) {
      setSupplierError("请填写供应类目。")
      return
    }
    const terms = supplierTermsText.trim()
    if (terms.length === 0) {
      setSupplierError("请填写结算账期。")
      return
    }
    const ratingText = supplierRatingText.trim()
    if (ratingText.length > 0) {
      const ratingValue = Number(ratingText)
      if (!/^[0-5](\.\d)?$/.test(ratingText) || !Number.isFinite(ratingValue)) {
        setSupplierError("评分需为 0~5 之间的数字（例如 4.8），可留空。")
        return
      }
    }
    try {
      await createSupplierMutation.mutateAsync({
        name,
        category,
        terms,
        rating: ratingText.length > 0 ? ratingText : undefined
      })
      closeSupplierDialog()
      toast({ title: "供应商已新增", description: `「${name}」已加入供应商库。`, tone: "success" })
    } catch (error) {
      const raw = messageOfError(error)
      if (raw.includes("already exists")) {
        setSupplierError("供应商名称已存在，请更换名称后重试。")
        return
      }
      setSupplierError(localizeTenantError(error))
    }
  }

  const handleSupplierAll = () => {
    toast({
      title: "供应商库",
      description: `当前共 ${suppliers.length} 家供应商，其中 ${signedSupplierCount} 家已签有效合同。`
    })
  }

  return (
    <div data-testid="page-purchase" className="flex flex-col gap-5">
      <PageHeader
        title="采购管理"
        description={headerDescription}
        actions={
          <>
            <Button type="button" variant="outline" data-testid="print-page" onClick={() => window.print()}>
              <Printer className="size-4" strokeWidth={1.7} />
              打印
            </Button>
            <Button
              type="button"
              variant="outline"
              data-testid="export-csv"
              disabled={exporting}
              onClick={() => void handleExport()}
            >
              {exporting ? (
                <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
              ) : (
                <Download className="size-4" strokeWidth={1.7} />
              )}
              导出
            </Button>
            <Button type="button" data-testid="purchase-create" onClick={openPurchaseDialog}>
              ＋ 采购申请
            </Button>
          </>
        }
      />

      {purchasesQuery.isPending ? (
        <LoadingState label="正在加载采购数据…" />
      ) : purchasesQuery.isError ? (
        <ErrorState
          message={localizeTenantError(purchasesQuery.error)}
          onRetry={() => void purchasesQuery.refetch()}
        />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <Card className="overflow-hidden">
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="min-w-0">
                <CardTitle>采购申请</CardTitle>
                <CardDescription className="mt-1">待审核申请可提交审批，进行中可跟踪物流并确认入库</CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground tabular-nums">共 {filteredPurchases.length} 单</span>
                <Select
                  aria-label="按状态筛选采购申请"
                  data-testid="purchase-status-filter"
                  value={statusFilter}
                  className="w-32"
                  onChange={(event) => handleStatusFilterChange(event.target.value)}
                >
                  <option value="">全部状态</option>
                  {PURCHASE_STATUS_OPTIONS.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </Select>
              </div>
            </CardHeader>
            {purchases.length === 0 ? (
              <EmptyState
                title="暂无采购申请"
                description="点击右上角「＋ 采购申请」创建第一张采购单。"
                className="m-4"
              />
            ) : filteredPurchases.length === 0 ? (
              <EmptyState
                title="该状态下暂无采购申请"
                description={`当前筛选：${statusFilter}`}
                className="m-4"
                action={
                  <Button type="button" variant="outline" size="sm" onClick={() => setStatusFilter("")}>
                    清除筛选
                  </Button>
                }
              />
            ) : (
              <Table className="min-w-[680px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>单号</TableHead>
                    <TableHead>物料</TableHead>
                    <TableHead>数量</TableHead>
                    <TableHead>供应商</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead>操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredPurchases.map((purchase) => {
                    const rowBusy = statusMutation.isPending && statusMutation.variables?.id === purchase.id
                    const approvePending = rowBusy && statusMutation.variables?.status === "进行中"
                    return (
                      <TableRow
                        key={purchase.id}
                        data-testid="purchase-row"
                        data-purchase-id={purchase.id}
                        data-purchase-status={purchase.status}
                      >
                        <TableCell className="font-medium whitespace-nowrap text-foreground">
                          {purchase.purchaseNo}
                        </TableCell>
                        <TableCell className="min-w-[150px] text-foreground">{purchase.material}</TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          {purchase.quantityLabel}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          {purchase.supplierName}
                        </TableCell>
                        <TableCell>
                          <Badge variant={purchaseStatusVariant(purchase.status)}>{purchase.status}</Badge>
                        </TableCell>
                        <TableCell>
                          {purchase.status === "待审核" ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="px-1.5 text-primary hover:text-primary"
                              data-testid="purchase-submit-approval"
                              disabled={statusMutation.isPending}
                              onClick={() => handleSubmitApproval(purchase)}
                            >
                              {approvePending ? (
                                <Loader2 className="size-3.5 animate-spin" strokeWidth={1.7} />
                              ) : (
                                "提交审批"
                              )}
                            </Button>
                          ) : purchase.status === "进行中" ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="px-1.5 text-primary hover:text-primary"
                              data-testid="purchase-track"
                              onClick={() => openTracking(purchase)}
                            >
                              跟踪
                            </Button>
                          ) : purchase.status === "已完成" ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="px-1.5 text-muted-foreground hover:text-foreground"
                              data-testid="purchase-inbound"
                              onClick={() => setInboundTargetId(purchase.id)}
                            >
                              入库记录
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}
            <div className="flex items-start gap-1.5 border-t border-border px-5 py-3 text-xs leading-relaxed text-muted-foreground">
              <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.7} />
              <p>采购申请需关联有效合同；未签合同的申请会被系统拦截。</p>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader className="flex-row items-center justify-between gap-2 border-b border-border px-5 py-4">
              <CardTitle>供应商</CardTitle>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="px-1.5 text-primary hover:text-primary"
                data-testid="supplier-all"
                onClick={handleSupplierAll}
              >
                全部 ›
              </Button>
            </CardHeader>
            {suppliers.length === 0 ? (
              <EmptyState
                title="暂无供应商"
                description="点击下方「＋ 新增供应商」建立供应商档案。"
                className="m-4"
              />
            ) : (
              <ul className="divide-y divide-border">
                {suppliers.map((supplier) => (
                  <li
                    key={supplier.id}
                    data-testid="supplier-row"
                    data-supplier-id={supplier.id}
                    className="flex items-start gap-3 px-5 py-3.5"
                  >
                    <span
                      aria-hidden="true"
                      className={`flex size-9 shrink-0 items-center justify-center rounded-lg text-sm font-semibold ${
                        supplier.status === "正常"
                          ? "bg-sky-500/12 text-sky-700"
                          : "bg-amber-500/15 text-amber-700"
                      }`}
                    >
                      供
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">{supplier.name}</p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {supplier.category} · {supplier.terms} · 评分 {supplier.rating}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Badge variant={supplier.status === "正常" ? "success" : "warning"}>{supplier.status}</Badge>
                      <span
                        className={
                          supplier.contractSigned
                            ? "text-[11px] text-emerald-700"
                            : "text-[11px] text-amber-700"
                        }
                      >
                        {supplier.contractSigned ? "已签合同" : "未签合同"}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="border-t border-border p-4">
              <Button
                type="button"
                variant="outline"
                className="w-full"
                data-testid="supplier-create"
                onClick={openSupplierDialog}
              >
                ＋ 新增供应商
              </Button>
            </div>
          </Card>
        </div>
      )}

      <Dialog
        open={purchaseDialogOpen}
        onOpenChange={(open) => {
          if (!open && !createPurchaseMutation.isPending) closePurchaseDialog()
        }}
      >
        <DialogContent data-testid="purchase-dialog">
          <form className="flex flex-col gap-4" onSubmit={(event) => void handlePurchaseSubmit(event)}>
            <DialogHeader>
              <DialogTitle>采购申请</DialogTitle>
              <DialogDescription>采购申请需关联有效合同；未签合同的申请会被系统拦截。</DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="物料名称" htmlFor="purchase-material" className="sm:col-span-2">
                <Input
                  id="purchase-material"
                  data-testid="purchase-material-input"
                  value={materialText}
                  placeholder="例如：产褥垫（10 片装）"
                  onChange={(event) => {
                    setMaterialText(event.target.value)
                    setPurchaseError(undefined)
                  }}
                />
              </Field>
              <Field label="采购数量" htmlFor="purchase-quantity" hint="带单位填写，例如 500 包 / 300 箱">
                <Input
                  id="purchase-quantity"
                  data-testid="purchase-quantity-input"
                  value={quantityText}
                  placeholder="例如：500 包"
                  onChange={(event) => {
                    setQuantityText(event.target.value)
                    setPurchaseError(undefined)
                  }}
                />
              </Field>
              <Field label="采购金额（元）" htmlFor="purchase-amount">
                <Input
                  id="purchase-amount"
                  data-testid="purchase-amount-input"
                  inputMode="decimal"
                  value={amountText}
                  placeholder="例如：24500"
                  onChange={(event) => {
                    setAmountText(event.target.value)
                    setPurchaseError(undefined)
                  }}
                />
              </Field>
              <Field
                label="供应商"
                htmlFor="purchase-supplier"
                className="sm:col-span-2"
                hint="仅已签署有效合同的供应商可提交采购申请"
              >
                <Select
                  id="purchase-supplier"
                  data-testid="purchase-supplier-select"
                  value={supplierId}
                  onChange={(event) => {
                    setSupplierId(event.target.value)
                    setPurchaseError(undefined)
                  }}
                >
                  <option value="">请选择供应商</option>
                  {suppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>
                      {supplier.name}
                      {supplier.contractSigned ? "（已签合同）" : "（未签合同）"}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            {selectedSupplier === undefined ? null : selectedSupplier.contractSigned ? (
              <p className="rounded-lg border border-emerald-500/25 bg-emerald-500/8 px-3 py-2 text-xs leading-relaxed text-emerald-800">
                {selectedSupplier.name} 已签署有效合同，可正常提交采购申请。
              </p>
            ) : (
              <Alert tone="warning" data-testid="purchase-contract-warning">
                {selectedSupplier.name} 暂无有效合同，提交后会被系统拦截；请先到「合同与电子签」完成签署。
              </Alert>
            )}
            {purchaseError === undefined ? null : (
              <Alert tone="error" data-testid="purchase-error">
                {purchaseError}
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closePurchaseDialog}
                disabled={createPurchaseMutation.isPending}
              >
                取消
              </Button>
              <Button type="submit" data-testid="purchase-submit" disabled={createPurchaseMutation.isPending}>
                {createPurchaseMutation.isPending ? (
                  <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                ) : null}
                {createPurchaseMutation.isPending ? "提交中…" : "提交采购申请"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={trackingTarget !== undefined}
        onOpenChange={(open) => {
          if (!open) closeTracking()
        }}
      >
        <DialogContent data-testid="purchase-tracking-dialog" className="max-w-xl">
          {trackingTarget === undefined ? null : (
            <>
              <DialogHeader>
                <DialogTitle>采购跟踪 · {trackingTarget.purchaseNo}</DialogTitle>
                <DialogDescription>更新物流跟踪信息，确认到货后完成入库并生成入库记录。</DialogDescription>
              </DialogHeader>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
                <DetailItem label="物料">{trackingTarget.material}</DetailItem>
                <DetailItem label="数量">{trackingTarget.quantityLabel}</DetailItem>
                <DetailItem label="供应商">{trackingTarget.supplierName}</DetailItem>
                <DetailItem label="采购金额">{formatCents(trackingTarget.amountCents)}</DetailItem>
                <DetailItem label="合同编号">{trackingTarget.contractNo ?? "—"}</DetailItem>
                <DetailItem label="状态">
                  <Badge variant={purchaseStatusVariant(trackingTarget.status)}>{trackingTarget.status}</Badge>
                </DetailItem>
              </dl>
              <Field
                label="物流跟踪"
                htmlFor="purchase-tracking"
                hint="可填写物流单号或到货进度，确认入库时会一并保存。"
              >
                <Input
                  id="purchase-tracking"
                  data-testid="purchase-tracking-input"
                  value={trackingText}
                  placeholder="例如：运输中 · 预计明日到货"
                  onChange={(event) => {
                    setTrackingText(event.target.value)
                    setTrackingError(undefined)
                  }}
                />
              </Field>
              {trackingError === undefined ? null : (
                <Alert tone="error" data-testid="purchase-tracking-error">
                  {trackingError}
                </Alert>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeTracking} disabled={trackingBusy}>
                  取消
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  data-testid="purchase-tracking-save"
                  disabled={trackingBusy}
                  onClick={() => saveTracking(trackingTarget)}
                >
                  {savingTracking ? <Loader2 className="size-4 animate-spin" strokeWidth={1.7} /> : null}
                  {savingTracking ? "保存中…" : "保存跟踪"}
                </Button>
                <Button
                  type="button"
                  data-testid="purchase-tracking-complete"
                  disabled={trackingBusy}
                  onClick={() => completePurchase(trackingTarget)}
                >
                  {completingInbound ? <Loader2 className="size-4 animate-spin" strokeWidth={1.7} /> : null}
                  {completingInbound ? "入库中…" : "确认入库"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={inboundTarget !== undefined}
        onOpenChange={(open) => {
          if (!open) setInboundTargetId(undefined)
        }}
      >
        <DialogContent data-testid="purchase-inbound-dialog" className="max-w-xl">
          {inboundTarget === undefined ? null : (
            <>
              <DialogHeader>
                <DialogTitle>入库记录 · {inboundTarget.purchaseNo}</DialogTitle>
                <DialogDescription>采购到货入库后的单据留痕，入库备注由采购流转自动回写。</DialogDescription>
              </DialogHeader>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
                <DetailItem label="物料">{inboundTarget.material}</DetailItem>
                <DetailItem label="数量">{inboundTarget.quantityLabel}</DetailItem>
                <DetailItem label="供应商">{inboundTarget.supplierName}</DetailItem>
                <DetailItem label="采购金额">{formatCents(inboundTarget.amountCents)}</DetailItem>
                <DetailItem label="合同编号">{inboundTarget.contractNo ?? "—"}</DetailItem>
                <DetailItem label="状态">
                  <Badge variant={purchaseStatusVariant(inboundTarget.status)}>{inboundTarget.status}</Badge>
                </DetailItem>
                <DetailItem label="物流跟踪">
                  {inboundTarget.tracking === "" ? "—" : inboundTarget.tracking}
                </DetailItem>
                <DetailItem label="入库备注">
                  {inboundTarget.inboundNote === "" ? "—" : inboundTarget.inboundNote}
                </DetailItem>
                <DetailItem label="创建时间">{formatLocalDateTime(finiteNumber(inboundTarget.createdAtMs))}</DetailItem>
              </dl>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setInboundTargetId(undefined)}>
                  关闭
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={supplierDialogOpen}
        onOpenChange={(open) => {
          if (!open && !createSupplierMutation.isPending) closeSupplierDialog()
        }}
      >
        <DialogContent data-testid="supplier-dialog">
          <form className="flex flex-col gap-4" onSubmit={(event) => void handleSupplierSubmit(event)}>
            <DialogHeader>
              <DialogTitle>新增供应商</DialogTitle>
              <DialogDescription>
                供应商入库后可在采购申请中选择；未签署有效合同的供应商会被系统拦截。
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="供应商名称" htmlFor="supplier-name" className="sm:col-span-2">
                <Input
                  id="supplier-name"
                  data-testid="supplier-name-input"
                  value={supplierNameText}
                  placeholder="例如：中山冷链仓储"
                  onChange={(event) => {
                    setSupplierNameText(event.target.value)
                    setSupplierError(undefined)
                  }}
                />
              </Field>
              <Field label="供应类目" htmlFor="supplier-category">
                <Input
                  id="supplier-category"
                  data-testid="supplier-category-input"
                  value={supplierCategoryText}
                  placeholder="例如：生鲜 / 母婴用品"
                  onChange={(event) => {
                    setSupplierCategoryText(event.target.value)
                    setSupplierError(undefined)
                  }}
                />
              </Field>
              <Field label="结算账期" htmlFor="supplier-terms">
                <Input
                  id="supplier-terms"
                  data-testid="supplier-terms-input"
                  value={supplierTermsText}
                  placeholder="例如：月结 30 天"
                  onChange={(event) => {
                    setSupplierTermsText(event.target.value)
                    setSupplierError(undefined)
                  }}
                />
              </Field>
              <Field label="评分" htmlFor="supplier-rating" className="sm:col-span-2" hint="0~5 分，可留空，默认 4.8">
                <Input
                  id="supplier-rating"
                  data-testid="supplier-rating-input"
                  inputMode="decimal"
                  value={supplierRatingText}
                  placeholder="例如：4.8"
                  onChange={(event) => {
                    setSupplierRatingText(event.target.value)
                    setSupplierError(undefined)
                  }}
                />
              </Field>
            </div>
            {supplierError === undefined ? null : (
              <Alert tone="error" data-testid="supplier-error">
                {supplierError}
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeSupplierDialog}
                disabled={createSupplierMutation.isPending}
              >
                取消
              </Button>
              <Button type="submit" data-testid="supplier-submit" disabled={createSupplierMutation.isPending}>
                {createSupplierMutation.isPending ? (
                  <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                ) : null}
                {createSupplierMutation.isPending ? "保存中…" : "保存供应商"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
