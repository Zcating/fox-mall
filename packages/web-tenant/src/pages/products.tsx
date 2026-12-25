import { useState, type ChangeEvent, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, Loader2, Package, Plus, Printer, RefreshCw, Search, Upload } from "lucide-react"
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  bytesToCents,
  cn,
  expectData,
  formatCents,
  makeIdempotencyKey,
  useToast,
  type ImportProductsResult,
  type InventoryMovement,
  type ProductWithSkus,
  type Sku,
  type StorefrontCategory,
  type Warehouse
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { buildProductsCsvTemplate, downloadCsvText, exportMerchantCsv } from "@/lib/download"
import { localizeTenantError } from "@/lib/error-text"
import type { BadgeTone } from "@/lib/labels"
import { formatLocalDateTime } from "@/lib/merchant-format"
import { toTimestampMs } from "@/lib/time"

const movementTypeLabels: Readonly<Record<InventoryMovement["type"], string>> = {
  reserve: "预留",
  confirm: "确认扣减",
  release: "释放",
  restock: "回补",
  receive: "入库"
}

interface CategoryOption {
  readonly parentId: string
  readonly parentName: string
  readonly childId: string
  readonly childName: string
}

interface ParentOption {
  readonly id: string
  readonly name: string
}

type ProductSaleKey = "on_sale" | "out_of_stock" | "off_shelf" | "draft" | "pending_review" | "rejected"

const STATUS_FILTER_OPTIONS: ReadonlyArray<{ readonly value: ProductSaleKey; readonly label: string }> = [
  { value: "on_sale", label: "在售" },
  { value: "out_of_stock", label: "缺货" },
  { value: "off_shelf", label: "已下架" },
  { value: "draft", label: "草稿" },
  { value: "pending_review", label: "待平台审核" },
  { value: "rejected", label: "已驳回" }
]

interface ProductMeta {
  readonly statusKey: ProductSaleKey
  readonly statusLabel: string
  readonly statusTone: BadgeTone
  readonly stock: number | undefined
  readonly priceCents: number | undefined
  readonly currency: string
  readonly priceCount: number
}

const formatMs = (value: number | string | null | undefined): string => {
  const ms = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN
  return Number.isFinite(ms) ? formatLocalDateTime(ms) : "—"
}

const isEditableProduct = (product: ProductWithSkus): boolean =>
  product.status === "draft" || product.status === "rejected"

const buildCategoryOptions = (
  categories: ReadonlyArray<StorefrontCategory>
): { readonly parents: ReadonlyArray<ParentOption>; readonly children: ReadonlyArray<CategoryOption> } => {
  const parents: Array<ParentOption> = []
  const children: Array<CategoryOption> = []
  for (const parent of categories) {
    if (!parent.active) continue
    const activeChildren = parent.children.filter((child) => child.active)
    if (activeChildren.length === 0) continue
    parents.push({ id: parent.id, name: parent.name })
    for (const child of activeChildren) {
      children.push({
        parentId: parent.id,
        parentName: parent.name,
        childId: child.id,
        childName: child.name
      })
    }
  }
  return { parents, children }
}

const deriveProductMeta = (
  product: ProductWithSkus,
  stockBySku: ReadonlyMap<string, number>
): ProductMeta => {
  const activeSkus = product.skus.filter((sku) => sku.status === "active")
  const priceSkus = activeSkus.length > 0 ? activeSkus : product.skus
  const priceCount = new Set(priceSkus.map((sku) => sku.priceCents)).size
  const priceCents = priceSkus.reduce<number | undefined>(
    (min, sku) => (min === undefined || sku.priceCents < min ? sku.priceCents : min),
    undefined
  )
  const currency = product.skus[0]?.currency ?? "CNY"
  const stock =
    activeSkus.length === 0
      ? undefined
      : activeSkus.reduce((sum, sku) => sum + (stockBySku.get(sku.id) ?? 0), 0)
  const base = { stock, priceCents, currency, priceCount }
  if (product.status === "draft") {
    return { ...base, statusKey: "draft", statusLabel: "草稿", statusTone: "secondary" }
  }
  if (product.status === "pending_review") {
    return { ...base, statusKey: "pending_review", statusLabel: "待平台审核", statusTone: "warning" }
  }
  if (product.status === "rejected") {
    return { ...base, statusKey: "rejected", statusLabel: "已驳回", statusTone: "destructive" }
  }
  if (activeSkus.length === 0) {
    return { ...base, statusKey: "off_shelf", statusLabel: "已下架", statusTone: "secondary" }
  }
  if ((stock ?? 0) > 0) {
    return { ...base, statusKey: "on_sale", statusLabel: "在售", statusTone: "success" }
  }
  return { ...base, statusKey: "out_of_stock", statusLabel: "缺货", statusTone: "destructive" }
}

export const ProductsPage = () => {
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [tab, setTab] = useState("products")
  const [notice, setNotice] = useState<string | undefined>(undefined)
  const [exporting, setExporting] = useState(false)
  const [search, setSearch] = useState("")
  const [categoryFilter, setCategoryFilter] = useState("")
  const [statusFilter, setStatusFilter] = useState<ProductSaleKey | "">("")
  const [selectedIds, setSelectedIds] = useState<ReadonlyArray<string>>([])

  const [importOpen, setImportOpen] = useState(false)
  const [importCsv, setImportCsv] = useState("")
  const [importFileName, setImportFileName] = useState<string | undefined>(undefined)
  const [importError, setImportError] = useState<string | undefined>(undefined)
  const [importResult, setImportResult] = useState<ImportProductsResult | undefined>(undefined)

  const [createOpen, setCreateOpen] = useState(false)
  const [createTitle, setCreateTitle] = useState("")
  const [createDescription, setCreateDescription] = useState("")
  const [createParentId, setCreateParentId] = useState("")
  const [createCategoryId, setCreateCategoryId] = useState("")
  const [createKey, setCreateKey] = useState(() => makeIdempotencyKey("product"))
  const [createFormError, setCreateFormError] = useState<string | undefined>(undefined)

  const [editProductId, setEditProductId] = useState<string | undefined>(undefined)
  const [editTitle, setEditTitle] = useState("")
  const [editDescription, setEditDescription] = useState("")
  const [editParentId, setEditParentId] = useState("")
  const [editCategoryId, setEditCategoryId] = useState("")
  const [editFormError, setEditFormError] = useState<string | undefined>(undefined)

  const [skuProductId, setSkuProductId] = useState<string | undefined>(undefined)
  const [skuCode, setSkuCode] = useState("")
  const [skuName, setSkuName] = useState("")
  const [skuPrice, setSkuPrice] = useState("")
  const [addSkuError, setAddSkuError] = useState<string | undefined>(undefined)

  const [warehouseOpen, setWarehouseOpen] = useState(false)
  const [warehouseCode, setWarehouseCode] = useState("")
  const [warehouseName, setWarehouseName] = useState("")
  const [warehouseFormError, setWarehouseFormError] = useState<string | undefined>(undefined)

  const [receiveOpen, setReceiveOpen] = useState(false)
  const [receiveSkuId, setReceiveSkuId] = useState("")
  const [receiveWarehouseId, setReceiveWarehouseId] = useState("")
  const [receiveQuantity, setReceiveQuantity] = useState("")
  const [receiveKey, setReceiveKey] = useState(() => makeIdempotencyKey("receive"))
  const [receiveFormError, setReceiveFormError] = useState<string | undefined>(undefined)

  const productsQuery = useQuery({
    queryKey: ["merchant", "products"],
    queryFn: async () => expectData(await api.GET("/merchant/products")).products
  })

  const categoriesQuery = useQuery({
    queryKey: ["merchant", "categories"],
    queryFn: async () => expectData(await api.GET("/storefront/categories")).categories
  })

  const warehousesQuery = useQuery({
    queryKey: ["merchant", "warehouses"],
    queryFn: async () => expectData(await api.GET("/merchant/warehouses")).warehouses
  })

  const inventoryQuery = useQuery({
    queryKey: ["merchant", "inventory"],
    queryFn: async () => expectData(await api.GET("/merchant/inventory")).levels
  })

  const movementsQuery = useQuery({
    queryKey: ["merchant", "inventory", "movements"],
    queryFn: async () => expectData(await api.GET("/merchant/inventory/movements")).movements
  })

  const createProductMutation = useMutation({
    mutationFn: async (input: {
      title: string
      description: string
      categoryId: string
      idempotencyKey: string
    }) => expectData(await api.POST("/merchant/products", { body: input })),
    onSuccess: (product) => {
      void queryClient.invalidateQueries({ queryKey: ["merchant", "products"] })
      setCreateOpen(false)
      setCreateTitle("")
      setCreateDescription("")
      setCreateParentId("")
      setCreateCategoryId("")
      setCreateFormError(undefined)
      setCreateKey(makeIdempotencyKey("product"))
      const message = `商品「${product.title}」已创建。`
      setNotice(message)
      toast({ title: "商品已创建", description: message, tone: "success" })
    }
  })

  const updateProductMutation = useMutation({
    mutationFn: async (input: {
      productId: string
      title: string
      description: string
      categoryId: string
    }) =>
      expectData(
        await api.PUT("/merchant/products/{id}", {
          params: { path: { id: input.productId } },
          body: {
            title: input.title,
            description: input.description,
            categoryId: input.categoryId
          }
        })
      ),
    onSuccess: (product) => {
      void queryClient.invalidateQueries({ queryKey: ["merchant", "products"] })
      setEditProductId(undefined)
      setEditTitle("")
      setEditDescription("")
      setEditFormError(undefined)
      const message = `商品「${product.title}」已更新。`
      setNotice(message)
      toast({ title: "商品已更新", description: message, tone: "success" })
    }
  })

  const addSkuMutation = useMutation({
    mutationFn: async (input: { productId: string; code: string; name: string; priceCents: number }) =>
      expectData(
        await api.POST("/merchant/products/{id}/skus", {
          params: { path: { id: input.productId } },
          body: { code: input.code, name: input.name, priceCents: input.priceCents }
        })
      ),
    onSuccess: (product, input) => {
      void queryClient.invalidateQueries({ queryKey: ["merchant", "products"] })
      setSkuProductId(undefined)
      setSkuCode("")
      setSkuName("")
      setSkuPrice("")
      setAddSkuError(undefined)
      const message = `已为商品「${product.title}」添加 SKU ${input.code}。`
      setNotice(message)
      toast({ title: "SKU 已添加", description: message, tone: "success" })
    }
  })

  const submitProductMutation = useMutation({
    mutationFn: async (productId: string) =>
      expectData(await api.POST("/merchant/products/{id}/submit", { params: { path: { id: productId } } })),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ["merchant", "products"] })
      const message = `商品「${updated.title}」已提交平台审核。`
      setNotice(message)
      toast({ title: "已提交平台审核", description: message, tone: "success" })
    },
    onError: (error) => {
      const message = localizeTenantError(error)
      setNotice(message)
      toast({ title: "提交审核失败", description: message, tone: "error" })
    }
  })

  const batchSubmitMutation = useMutation({
    mutationFn: async (ids: ReadonlyArray<string>) => {
      let submittedCount = 0
      const failures: Array<string> = []
      for (const id of ids) {
        try {
          await expectData(
            await api.POST("/merchant/products/{id}/submit", { params: { path: { id } } })
          )
          submittedCount += 1
        } catch (error) {
          const product = products.find((item) => item.id === id)
          failures.push(`${product?.title ?? id}：${localizeTenantError(error)}`)
        }
      }
      return { submittedCount, failures, requested: ids.length }
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["merchant", "products"] })
      setSelectedIds([])
      if (result.failures.length === 0) {
        const message = `已批量上架 ${result.submittedCount} 个商品`
        setNotice(message)
        toast({ title: message, description: "所选草稿商品已提交平台审核。", tone: "success" })
        return
      }
      const message = `已批量上架 ${result.submittedCount} 个商品，${result.failures.length} 个失败`
      setNotice(message)
      toast({
        title: message,
        description: result.failures[0],
        tone: result.submittedCount > 0 ? "default" : "error"
      })
    },
    onError: (error) => {
      const message = localizeTenantError(error)
      setNotice(message)
      toast({ title: "批量上架失败", description: message, tone: "error" })
    }
  })

  const importMutation = useMutation({
    mutationFn: async (csv: string) =>
      expectData(await api.POST("/merchant/ops/products/import", { body: { csv } })),
    onSuccess: (result) => {
      setImportResult(result)
      void queryClient.invalidateQueries({ queryKey: ["merchant", "products"] })
      if (result.createdCount > 0) {
        const suffix = result.errors.length > 0 ? `，${result.errors.length} 行失败` : ""
        const message = `已导入 ${result.createdCount} 个商品${suffix}。`
        setNotice(message)
        toast({
          title: `已导入 ${result.createdCount} 个商品`,
          description:
            result.errors.length > 0
              ? `另有 ${result.errors.length} 行未能导入，请查看导入结果。`
              : "导入商品已生成草稿并创建默认 SKU。",
          tone: result.errors.length > 0 ? "default" : "success"
        })
      } else {
        const message = "导入失败，请检查 CSV 内容。"
        setNotice(message)
        toast({ title: "未导入任何商品", description: "请查看导入结果中的错误行并修正后重试。", tone: "error" })
      }
    },
    onError: (error) => {
      const message = localizeTenantError(error)
      setImportError(message)
      setNotice(message)
      toast({ title: "商品导入失败", description: message, tone: "error" })
    }
  })

  const createWarehouseMutation = useMutation({
    mutationFn: async (input: { code: string; name: string }) =>
      expectData(await api.POST("/merchant/warehouses", { body: input })),
    onSuccess: (warehouse) => {
      void queryClient.invalidateQueries({ queryKey: ["merchant", "warehouses"] })
      setWarehouseOpen(false)
      setWarehouseCode("")
      setWarehouseName("")
      setWarehouseFormError(undefined)
      const message = `仓库「${warehouse.name}」已创建。`
      setNotice(message)
      toast({ title: "仓库已创建", description: message, tone: "success" })
    }
  })

  const receiveMutation = useMutation({
    mutationFn: async (input: { skuId: string; warehouseId: string; quantity: number; idempotencyKey: string }) =>
      expectData(await api.POST("/merchant/inventory/receive", { body: input })),
    onSuccess: (level, input) => {
      void queryClient.invalidateQueries({ queryKey: ["merchant", "inventory"] })
      setReceiveOpen(false)
      setReceiveSkuId("")
      setReceiveWarehouseId("")
      setReceiveQuantity("")
      setReceiveFormError(undefined)
      setReceiveKey(makeIdempotencyKey("receive"))
      const message = `入库成功，已入库 ${input.quantity} 件，当前在手 ${level.onHand} 件。`
      setNotice(message)
      toast({ title: "库存入库成功", description: message, tone: "success" })
    }
  })

  const products: ReadonlyArray<ProductWithSkus> = productsQuery.data ?? []
  const warehouses: ReadonlyArray<Warehouse> = warehousesQuery.data ?? []
  const levels = inventoryQuery.data ?? []
  const allSkus: ReadonlyArray<Sku> = products.flatMap((product) => product.skus)
  const skuProduct = products.find((product) => product.id === skuProductId)

  const categoryData = buildCategoryOptions(categoriesQuery.data ?? [])
  const parentOptions = categoryData.parents
  const categoryOptions = categoryData.children
  const firstParentId = parentOptions[0]?.id ?? ""

  const createParentValue =
    createParentId !== "" && parentOptions.some((parent) => parent.id === createParentId)
      ? createParentId
      : firstParentId
  const createChildOptions = categoryOptions.filter((option) => option.parentId === createParentValue)
  const createCategoryValue =
    createCategoryId !== "" && createChildOptions.some((option) => option.childId === createCategoryId)
      ? createCategoryId
      : (createChildOptions[0]?.childId ?? "")

  const editProduct = products.find((product) => product.id === editProductId)
  const editParentValue =
    editParentId !== "" && parentOptions.some((parent) => parent.id === editParentId)
      ? editParentId
      : firstParentId
  const editChildOptions = categoryOptions.filter((option) => option.parentId === editParentValue)
  const editLegacyCategoryId =
    editCategoryId !== "" && !categoryOptions.some((option) => option.childId === editCategoryId)
      ? editCategoryId
      : undefined
  const editCategoryValue =
    editCategoryId !== "" &&
    (editChildOptions.some((option) => option.childId === editCategoryId) ||
      editLegacyCategoryId !== undefined)
      ? editCategoryId
      : (editChildOptions[0]?.childId ?? "")

  const recentMovements = [...(movementsQuery.data ?? [])]
    .sort((left, right) => toTimestampMs(right.createdAtMs) - toTimestampMs(left.createdAtMs))
    .slice(0, 20)

  const skuById = new Map(allSkus.map((sku) => [sku.id, sku]))
  const warehouseById = new Map(warehouses.map((warehouse) => [warehouse.id, warehouse]))

  const skuLabel = (skuId: string): string => {
    const sku = skuById.get(skuId)
    return sku === undefined ? skuId : `${sku.code} · ${sku.name}`
  }

  const warehouseLabel = (warehouseId: string): string => {
    const warehouse = warehouseById.get(warehouseId)
    return warehouse === undefined ? warehouseId : `${warehouse.code} · ${warehouse.name}`
  }

  const stockBySku = new Map<string, number>()
  for (const level of levels) {
    stockBySku.set(level.skuId, (stockBySku.get(level.skuId) ?? 0) + level.onHand)
  }
  const metaById = new Map(
    products.map((product) => [product.id, deriveProductMeta(product, stockBySku)] as const)
  )

  const onSaleCount = products.filter((product) => metaById.get(product.id)?.statusKey === "on_sale").length
  const outOfStockCount = products.filter(
    (product) => metaById.get(product.id)?.statusKey === "out_of_stock"
  ).length
  const dataReady = productsQuery.isSuccess && inventoryQuery.isSuccess
  const headerDescription = dataReady
    ? `共 ${products.length} 个商品 · 在售 ${onSaleCount} · 缺货 ${outOfStockCount}`
    : "管理商品、SKU、库存与平台审核状态"

  const categoryFilterOptions: ReadonlyArray<{ readonly id: string; readonly name: string }> = (() => {
    const options = new Map<string, string>()
    for (const product of products) {
      if (product.category !== null) options.set(product.category.id, product.category.name)
    }
    for (const option of categoryOptions) {
      if (!options.has(option.childId)) options.set(option.childId, option.childName)
    }
    return [...options.entries()].map(([id, name]) => ({ id, name }))
  })()

  const keyword = search.trim().toLowerCase()
  const filteredProducts = products.filter((product) => {
    const meta = metaById.get(product.id)
    const productCategoryId = product.categoryId ?? product.category?.id ?? ""
    if (categoryFilter !== "" && productCategoryId !== categoryFilter) return false
    if (statusFilter !== "" && meta?.statusKey !== statusFilter) return false
    if (keyword.length === 0) return true
    const haystack = [
      product.title,
      product.id,
      product.category?.name ?? "",
      ...product.skus.flatMap((sku) => [sku.code, sku.name])
    ]
      .join(" ")
      .toLowerCase()
    return haystack.includes(keyword)
  })

  const selectedSet = new Set(selectedIds)
  const selectableDrafts = filteredProducts.filter((product) => product.status === "draft")
  const selectedDrafts = products.filter(
    (product) => product.status === "draft" && selectedSet.has(product.id)
  )
  const allDraftsSelected =
    selectableDrafts.length > 0 && selectableDrafts.every((product) => selectedSet.has(product.id))

  const receiveSkuValue =
    receiveSkuId !== "" && allSkus.some((sku) => sku.id === receiveSkuId)
      ? receiveSkuId
      : (allSkus[0]?.id ?? "")
  const receiveWarehouseValue =
    receiveWarehouseId !== "" && warehouses.some((warehouse) => warehouse.id === receiveWarehouseId)
      ? receiveWarehouseId
      : (warehouses[0]?.id ?? "")

  const createErrorText =
    createFormError ?? (createProductMutation.isError ? localizeTenantError(createProductMutation.error) : undefined)
  const editErrorText =
    editFormError ?? (updateProductMutation.isError ? localizeTenantError(updateProductMutation.error) : undefined)
  const addSkuErrorText =
    addSkuError ?? (addSkuMutation.isError ? localizeTenantError(addSkuMutation.error) : undefined)
  const warehouseErrorText =
    warehouseFormError ??
    (createWarehouseMutation.isError ? localizeTenantError(createWarehouseMutation.error) : undefined)
  const receiveErrorText =
    receiveFormError ?? (receiveMutation.isError ? localizeTenantError(receiveMutation.error) : undefined)

  const productsRefreshing = productsQuery.isFetching || inventoryQuery.isFetching
  const inventoryRefreshing =
    inventoryQuery.isFetching || movementsQuery.isFetching || warehousesQuery.isFetching

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const data = await exportMerchantCsv("products")
      toast({ title: "已导出商品列表", description: data.filename, tone: "success" })
    } catch (error) {
      toast({ title: "导出失败", description: localizeTenantError(error), tone: "error" })
    } finally {
      setExporting(false)
    }
  }

  const refreshProducts = () => {
    void productsQuery.refetch()
    void inventoryQuery.refetch()
  }

  const refreshInventory = () => {
    void inventoryQuery.refetch()
    void movementsQuery.refetch()
    void warehousesQuery.refetch()
  }

  const handleCategoryFilterChange = (value: string) => {
    setCategoryFilter(value)
  }

  const handleStatusFilterChange = (value: string) => {
    const matched = STATUS_FILTER_OPTIONS.find((option) => option.value === value)
    setStatusFilter(matched?.value ?? "")
  }

  const handleToggleAllDrafts = (checked: boolean) => {
    if (checked) {
      const next = new Set(selectedIds)
      for (const product of selectableDrafts) next.add(product.id)
      setSelectedIds([...next])
      return
    }
    const removable = new Set(selectableDrafts.map((product) => product.id))
    setSelectedIds(selectedIds.filter((id) => !removable.has(id)))
  }

  const handleToggleDraft = (productId: string, checked: boolean) => {
    if (checked) {
      if (!selectedIds.includes(productId)) setSelectedIds([...selectedIds, productId])
      return
    }
    setSelectedIds(selectedIds.filter((id) => id !== productId))
  }

  const handleBatchSubmit = () => {
    if (batchSubmitMutation.isPending) return
    if (selectedDrafts.length === 0) {
      toast({ title: "请先勾选草稿商品", description: "仅草稿状态商品支持批量上架。", tone: "default" })
      return
    }
    batchSubmitMutation.mutate(selectedDrafts.map((product) => product.id))
  }

  const handleSyncProduct = (product: ProductWithSkus) => {
    const message = `已复制商品链接，可同步到 C 端商城`
    setNotice(message)
    toast({ title: message, description: `商品「${product.title}」` })
  }

  const openImport = () => {
    setImportCsv("")
    setImportFileName(undefined)
    setImportError(undefined)
    setImportResult(undefined)
    importMutation.reset()
    setImportOpen(true)
  }

  const closeImport = () => {
    if (importMutation.isPending) return
    setImportOpen(false)
    setImportError(undefined)
  }

  const handleImportCsvChange = (value: string) => {
    setImportCsv(value)
    setImportFileName(undefined)
    setImportError(undefined)
    setImportResult(undefined)
    if (importMutation.isSuccess || importMutation.isError) importMutation.reset()
  }

  const handleImportFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (file === undefined) return
    const reader = new FileReader()
    reader.onload = () => {
      setImportCsv(typeof reader.result === "string" ? reader.result : "")
      setImportFileName(file.name)
      setImportError(undefined)
      setImportResult(undefined)
      if (importMutation.isSuccess || importMutation.isError) importMutation.reset()
    }
    reader.onerror = () => {
      setImportError("读取文件失败，请重试或直接粘贴 CSV 内容。")
    }
    reader.readAsText(file, "utf-8")
  }

  const handleDownloadTemplate = () => {
    downloadCsvText("商品导入模板.csv", buildProductsCsvTemplate())
    toast({ title: "已下载商品导入模板", description: "商品导入模板.csv", tone: "success" })
  }

  const handleImportSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (importMutation.isPending) return
    setImportError(undefined)
    if (importCsv.trim().length === 0) {
      setImportError("请先上传 CSV 文件或粘贴 CSV 内容。")
      return
    }
    setImportResult(undefined)
    importMutation.mutate(importCsv)
  }

  const openCreateProduct = () => {
    setCreateFormError(undefined)
    setCreateParentId("")
    setCreateCategoryId("")
    createProductMutation.reset()
    setCreateOpen(true)
  }

  const closeCreateProduct = () => {
    setCreateOpen(false)
    setCreateFormError(undefined)
    setCreateParentId("")
    setCreateCategoryId("")
    createProductMutation.reset()
  }

  const handleCreateProduct = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (createProductMutation.isPending) return
    const title = createTitle.trim()
    const description = createDescription.trim()
    setCreateFormError(undefined)
    if (title.length === 0 || description.length === 0) {
      setCreateFormError("请填写商品名称与商品描述。")
      return
    }
    if (categoriesQuery.isPending) {
      setCreateFormError("类目数据加载中，请稍候重试。")
      return
    }
    if (categoryOptions.length === 0) {
      setCreateFormError("暂无可选商品类目，请联系平台配置启用的二级类目。")
      return
    }
    if (createCategoryValue === "") {
      setCreateFormError("请选择商品二级类目。")
      return
    }
    createProductMutation.mutate({
      title,
      description,
      categoryId: createCategoryValue,
      idempotencyKey: createKey
    })
  }

  const openEditProduct = (product: ProductWithSkus) => {
    const currentCategoryId = product.categoryId ?? product.category?.id ?? ""
    const matched = categoryOptions.find((option) => option.childId === currentCategoryId)
    const parentId = matched?.parentId ?? firstParentId
    setEditProductId(product.id)
    setEditTitle(product.title)
    setEditDescription(product.description)
    setEditParentId(parentId)
    setEditCategoryId(
      currentCategoryId !== ""
        ? currentCategoryId
        : (categoryOptions.find((option) => option.parentId === parentId)?.childId ?? "")
    )
    setEditFormError(undefined)
    updateProductMutation.reset()
  }

  const closeEditProduct = () => {
    setEditProductId(undefined)
    setEditFormError(undefined)
    updateProductMutation.reset()
  }

  const handleEditParentChange = (value: string) => {
    setEditParentId(value)
    const firstChild = categoryOptions.find((option) => option.parentId === value)
    setEditCategoryId(firstChild?.childId ?? "")
    if (updateProductMutation.isError) updateProductMutation.reset()
  }

  const handleUpdateProduct = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (editProduct === undefined || updateProductMutation.isPending) return
    const title = editTitle.trim()
    const description = editDescription.trim()
    setEditFormError(undefined)
    if (title.length === 0 || description.length === 0) {
      setEditFormError("请填写商品名称与商品描述。")
      return
    }
    if (editCategoryValue === "") {
      setEditFormError("请选择商品二级类目。")
      return
    }
    updateProductMutation.mutate({
      productId: editProduct.id,
      title,
      description,
      categoryId: editCategoryValue
    })
  }

  const openAddSku = (product: ProductWithSkus) => {
    setSkuProductId(product.id)
    setSkuCode("")
    setSkuName("")
    setSkuPrice("")
    setAddSkuError(undefined)
    addSkuMutation.reset()
  }

  const closeAddSku = () => {
    setSkuProductId(undefined)
    setAddSkuError(undefined)
    addSkuMutation.reset()
  }

  const handleAddSku = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (skuProduct === undefined || addSkuMutation.isPending) return
    const code = skuCode.trim()
    const name = skuName.trim()
    const priceCents = bytesToCents(skuPrice)
    setAddSkuError(undefined)
    if (code.length === 0 || name.length === 0) {
      setAddSkuError("请填写 SKU 编码与名称。")
      return
    }
    if (priceCents === undefined || priceCents <= 0) {
      setAddSkuError("请输入有效的售价（元，最多两位小数）。")
      return
    }
    addSkuMutation.mutate({ productId: skuProduct.id, code, name, priceCents })
  }

  const handleSubmitProduct = (product: ProductWithSkus) => {
    if (submitProductMutation.isPending) return
    submitProductMutation.mutate(product.id)
  }

  const openCreateWarehouse = () => {
    setWarehouseFormError(undefined)
    createWarehouseMutation.reset()
    setWarehouseOpen(true)
  }

  const closeCreateWarehouse = () => {
    setWarehouseOpen(false)
    setWarehouseFormError(undefined)
    createWarehouseMutation.reset()
  }

  const handleCreateWarehouse = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (createWarehouseMutation.isPending) return
    const code = warehouseCode.trim()
    const name = warehouseName.trim()
    setWarehouseFormError(undefined)
    if (code.length === 0 || name.length === 0) {
      setWarehouseFormError("请填写仓库编码与仓库名称。")
      return
    }
    createWarehouseMutation.mutate({ code, name })
  }

  const openReceiveStock = () => {
    setReceiveFormError(undefined)
    receiveMutation.reset()
    setReceiveOpen(true)
  }

  const closeReceiveStock = () => {
    setReceiveOpen(false)
    setReceiveFormError(undefined)
    receiveMutation.reset()
  }

  const handleReceiveStock = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (receiveMutation.isPending) return
    setReceiveFormError(undefined)
    if (receiveSkuValue === "" || receiveWarehouseValue === "") {
      setReceiveFormError("请选择 SKU 与仓库。")
      return
    }
    const quantityText = receiveQuantity.trim()
    const quantity = Number(quantityText)
    if (!/^\d+$/.test(quantityText) || !Number.isSafeInteger(quantity) || quantity <= 0) {
      setReceiveFormError("请输入大于 0 的整数入库数量。")
      return
    }
    receiveMutation.mutate({
      skuId: receiveSkuValue,
      warehouseId: receiveWarehouseValue,
      quantity,
      idempotencyKey: receiveKey
    })
  }

  const submittingProductId = submitProductMutation.isPending
    ? submitProductMutation.variables
    : undefined

  const clearFilters = () => {
    setSearch("")
    setCategoryFilter("")
    setStatusFilter("")
  }

  const hasActiveFilter = search.trim() !== "" || categoryFilter !== "" || statusFilter !== ""

  return (
    <div data-testid="page-products" className="flex flex-col gap-5">
      <PageHeader
        title="商品管理"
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
            <Button type="button" variant="outline" data-testid="product-import-button" onClick={openImport}>
              <Upload className="size-4" strokeWidth={1.7} />
              批量导入
            </Button>
            <Button type="button" data-testid="product-create-button" onClick={openCreateProduct}>
              ＋ 新增商品
            </Button>
          </>
        }
      />

      <p data-testid="products-notice" role="status" className="sr-only">
        {notice ?? ""}
      </p>

      <Tabs value={tab} onValueChange={setTab}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList>
            <TabsTrigger value="products" data-testid="products-tab-list">
              商品列表
            </TabsTrigger>
            <TabsTrigger value="inventory" data-testid="products-tab-inventory">
              库存与流水
            </TabsTrigger>
          </TabsList>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="warehouse-create-button"
              onClick={openCreateWarehouse}
            >
              <Plus className="size-3.5" strokeWidth={1.7} />
              新建仓库
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="stock-receive-button"
              onClick={openReceiveStock}
            >
              <Package className="size-3.5" strokeWidth={1.7} />
              库存入库
            </Button>
          </div>
        </div>

        <TabsContent value="products" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full max-w-64">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                strokeWidth={1.7}
              />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="搜索商品名称 / 条码"
                aria-label="搜索商品"
                data-testid="product-search"
                className="pl-8"
              />
            </div>
            <Select
              value={categoryFilter}
              onChange={(event) => handleCategoryFilterChange(event.target.value)}
              aria-label="按类目筛选"
              data-testid="product-category-filter"
              className="w-auto min-w-32"
            >
              <option value="">全部类目</option>
              {categoryFilterOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </Select>
            <Select
              value={statusFilter}
              onChange={(event) => handleStatusFilterChange(event.target.value)}
              aria-label="按状态筛选"
              data-testid="product-status-filter"
              className="w-auto min-w-28"
            >
              <option value="">全部状态</option>
              {STATUS_FILTER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
            <Button
              type="button"
              variant="outline"
              data-testid="product-batch-submit"
              disabled={batchSubmitMutation.isPending || selectedDrafts.length === 0}
              onClick={handleBatchSubmit}
            >
              {batchSubmitMutation.isPending ? (
                <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
              ) : (
                <Upload className="size-4" strokeWidth={1.7} />
              )}
              批量上架
              {selectedDrafts.length > 0 ? `（${selectedDrafts.length}）` : ""}
            </Button>
            <div className="ml-auto flex items-center gap-2">
              <span className="text-xs text-muted-foreground tabular-nums">
                共 {filteredProducts.length} 个商品
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="products-refresh-button"
                disabled={productsRefreshing}
                onClick={refreshProducts}
              >
                <RefreshCw
                  className={cn("size-3.5", productsRefreshing && "animate-spin")}
                  strokeWidth={1.7}
                />
                刷新
              </Button>
            </div>
          </div>

          <Card className="overflow-hidden">
            {productsQuery.isPending || inventoryQuery.isPending ? (
              <LoadingState label="正在加载商品与库存…" />
            ) : productsQuery.isError ? (
              <ErrorState
                message={localizeTenantError(productsQuery.error)}
                onRetry={() => void productsQuery.refetch()}
                className="m-4"
              />
            ) : inventoryQuery.isError ? (
              <ErrorState
                message={localizeTenantError(inventoryQuery.error)}
                onRetry={() => void inventoryQuery.refetch()}
                className="m-4"
              />
            ) : filteredProducts.length === 0 ? (
              <EmptyState
                title={products.length === 0 ? "暂无商品" : "没有匹配的商品"}
                description={
                  products.length === 0
                    ? "点击右上角「＋ 新增商品」创建第一个商品，或使用「批量导入」批量建档。"
                    : "可调整搜索关键词、类目或状态筛选查看其他商品。"
                }
                className="m-4"
                action={
                  products.length === 0 ? undefined : (
                    <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                      清除筛选
                    </Button>
                  )
                }
              />
            ) : (
              <Table className="min-w-[1040px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8 pr-1">
                      <Checkbox
                        checked={allDraftsSelected}
                        disabled={selectableDrafts.length === 0 || batchSubmitMutation.isPending}
                        aria-label="选择当前筛选下的草稿商品"
                        data-testid="product-select-all"
                        onCheckedChange={handleToggleAllDrafts}
                      />
                    </TableHead>
                    <TableHead>商品名称</TableHead>
                    <TableHead>类目</TableHead>
                    <TableHead className="text-right">售价</TableHead>
                    <TableHead className="text-right">库存</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead>更新时间</TableHead>
                    <TableHead className="text-right">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredProducts.map((product) => {
                    const meta = metaById.get(product.id)
                    if (meta === undefined) return null
                    const editable = isEditableProduct(product)
                    const submitting = submittingProductId === product.id
                    return (
                      <TableRow
                        key={product.id}
                        data-testid="product-card"
                        data-product-id={product.id}
                        data-product-status={meta.statusKey}
                      >
                        <TableCell className="align-top">
                          <Checkbox
                            checked={selectedSet.has(product.id)}
                            disabled={product.status !== "draft" || batchSubmitMutation.isPending}
                            aria-label={`选择草稿商品：${product.title}`}
                            data-testid="product-select-checkbox"
                            onCheckedChange={(checked) => handleToggleDraft(product.id, checked)}
                          />
                        </TableCell>
                        <TableCell className="max-w-[320px] align-top">
                          <p className="truncate font-medium text-foreground" title={product.title}>
                            {product.title}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            商品编号 {product.id} · SKU {product.skus.length} 个规格
                          </p>
                          {product.skus.length === 0 ? null : (
                            <p
                              className="mt-0.5 truncate text-[11px] text-muted-foreground"
                              title={product.skus.map((sku) => sku.code).join(" / ")}
                            >
                              SKU：{product.skus.map((sku) => sku.code).join(" / ")}
                            </p>
                          )}
                          {product.reviewNote === null ? null : (
                            <p
                              className={cn(
                                "mt-0.5 truncate text-xs",
                                product.status === "rejected" ? "text-destructive" : "text-muted-foreground"
                              )}
                              title={product.reviewNote}
                            >
                              审核备注：{product.reviewNote}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="align-top text-sm whitespace-nowrap text-foreground">
                          {product.category?.name ?? "—"}
                        </TableCell>
                        <TableCell className="text-right align-top text-sm tabular-nums whitespace-nowrap">
                          {meta.priceCents === undefined ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <>
                              <span className="font-medium">
                                {formatCents(meta.priceCents, meta.currency)}
                              </span>
                              {meta.priceCount > 1 ? (
                                <span className="ml-0.5 text-xs text-muted-foreground">起</span>
                              ) : null}
                            </>
                          )}
                        </TableCell>
                        <TableCell className="text-right align-top text-sm tabular-nums">
                          {meta.stock === undefined ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <span className={cn(meta.stock === 0 && "text-destructive")}>{meta.stock}</span>
                          )}
                        </TableCell>
                        <TableCell className="align-top">
                          <Badge variant={meta.statusTone}>{meta.statusLabel}</Badge>
                        </TableCell>
                        <TableCell className="align-top text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                          {formatMs(product.updatedAtMs)}
                        </TableCell>
                        <TableCell className="text-right align-top">
                          <div className="flex items-center justify-end gap-0.5 whitespace-nowrap">
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="px-1.5 text-primary hover:text-primary"
                              data-testid="product-edit-button"
                              disabled={!editable || updateProductMutation.isPending}
                              title={editable ? "编辑商品" : "仅草稿或已驳回商品可编辑"}
                              onClick={() => openEditProduct(product)}
                            >
                              编辑
                            </Button>
                            {editable ? (
                              <>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  className="px-1.5 text-primary hover:text-primary"
                                  data-testid="product-add-sku-button"
                                  disabled={addSkuMutation.isPending}
                                  onClick={() => openAddSku(product)}
                                >
                                  SKU
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  className="px-1.5 text-primary hover:text-primary"
                                  data-testid="product-submit-button"
                                  disabled={submitProductMutation.isPending}
                                  onClick={() => handleSubmitProduct(product)}
                                >
                                  {submitting ? (
                                    <Loader2 className="size-3.5 animate-spin" strokeWidth={1.7} />
                                  ) : (
                                    "提交审核"
                                  )}
                                </Button>
                              </>
                            ) : null}
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="px-1.5 text-muted-foreground hover:text-foreground"
                              data-testid="product-sync-button"
                              onClick={() => handleSyncProduct(product)}
                            >
                              同步商城
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}
          </Card>
          {hasActiveFilter && filteredProducts.length > 0 ? (
            <div className="flex justify-end">
              <Button type="button" variant="ghost" size="xs" className="text-muted-foreground" onClick={clearFilters}>
                清除筛选
              </Button>
            </div>
          ) : null}
          {warehouses.length === 0 ? null : (
            <div
              className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
              data-testid="products-warehouse-strip"
            >
              <span>发货仓库</span>
              {warehouses.map((warehouse) => (
                <span
                  key={warehouse.id}
                  className="rounded-md border border-border bg-muted/30 px-1.5 py-0.5 text-[11px] text-foreground"
                >
                  {warehouse.name}（{warehouse.code}）
                </span>
              ))}
              <span className="ml-auto">库存明细与流水见「库存与流水」页签</span>
            </div>
          )}
        </TabsContent>

        <TabsContent value="inventory" className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              库存、仓库与流水均来自实时接口，库存入库后将同步更新在售与缺货状态；新建仓库与库存入库可在页签右侧操作。
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="inventory-refresh-button"
                disabled={inventoryRefreshing}
                onClick={refreshInventory}
              >
                <RefreshCw
                  className={cn("size-3.5", inventoryRefreshing && "animate-spin")}
                  strokeWidth={1.7}
                />
                刷新
              </Button>
            </div>
          </div>

          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">库存</h2>
              <span className="text-xs text-muted-foreground tabular-nums">共 {levels.length} 条库存记录</span>
            </div>
            {inventoryQuery.isPending ? (
              <LoadingState label="正在加载库存…" />
            ) : inventoryQuery.isError ? (
              <ErrorState
                message={localizeTenantError(inventoryQuery.error)}
                onRetry={() => void inventoryQuery.refetch()}
              />
            ) : levels.length === 0 ? (
              <EmptyState title="暂无库存记录" description="点击「库存入库」为 SKU 增加仓库库存。" />
            ) : (
              <Card className="overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>SKU</TableHead>
                      <TableHead>仓库</TableHead>
                      <TableHead className="text-right">在手</TableHead>
                      <TableHead className="text-right">已预留</TableHead>
                      <TableHead className="text-right">可用</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {levels.map((level) => (
                      <TableRow
                        key={`${level.skuId}-${level.warehouseId}`}
                        data-testid="inventory-row"
                        data-sku-id={level.skuId}
                      >
                        <TableCell className="font-medium text-foreground">{skuLabel(level.skuId)}</TableCell>
                        <TableCell>{warehouseLabel(level.warehouseId)}</TableCell>
                        <TableCell className="text-right tabular-nums">{level.onHand}</TableCell>
                        <TableCell className="text-right tabular-nums">{level.reserved}</TableCell>
                        <TableCell className="text-right tabular-nums">{level.available}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            )}
          </section>

          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">仓库</h2>
              <span className="text-xs text-muted-foreground tabular-nums">共 {warehouses.length} 个仓库</span>
            </div>
            {warehousesQuery.isPending ? (
              <LoadingState label="正在加载仓库…" />
            ) : warehousesQuery.isError ? (
              <ErrorState
                message={localizeTenantError(warehousesQuery.error)}
                onRetry={() => void warehousesQuery.refetch()}
              />
            ) : warehouses.length === 0 ? (
              <EmptyState title="暂无仓库" description="点击「新建仓库」添加发货仓库，随后即可进行库存入库。" />
            ) : (
              <Card className="overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>仓库编码</TableHead>
                      <TableHead>仓库名称</TableHead>
                      <TableHead>创建时间</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {warehouses.map((warehouse) => (
                      <TableRow key={warehouse.id} data-testid="warehouse-row" data-warehouse-id={warehouse.id}>
                        <TableCell className="font-medium text-foreground">{warehouse.code}</TableCell>
                        <TableCell>{warehouse.name}</TableCell>
                        <TableCell className="text-muted-foreground tabular-nums">
                          {formatMs(warehouse.createdAtMs)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            )}
          </section>

          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">最近库存流水</h2>
              <span className="text-xs text-muted-foreground tabular-nums">最近 {recentMovements.length} 条</span>
            </div>
            {movementsQuery.isPending ? (
              <LoadingState label="正在加载库存流水…" />
            ) : movementsQuery.isError ? (
              <ErrorState
                message={localizeTenantError(movementsQuery.error)}
                onRetry={() => void movementsQuery.refetch()}
              />
            ) : recentMovements.length === 0 ? (
              <EmptyState title="暂无库存流水" description="入库或订单占用库存后将在此显示变动记录。" />
            ) : (
              <Card className="overflow-hidden">
                <Table className="min-w-[820px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>时间</TableHead>
                      <TableHead>类型</TableHead>
                      <TableHead>SKU</TableHead>
                      <TableHead>仓库</TableHead>
                      <TableHead className="text-right">数量</TableHead>
                      <TableHead className="text-right">在手后</TableHead>
                      <TableHead className="text-right">可用后</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recentMovements.map((movement) => (
                      <TableRow key={movement.id} data-testid="movement-row">
                        <TableCell className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                          {formatMs(movement.createdAtMs)}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{movementTypeLabels[movement.type]}</Badge>
                        </TableCell>
                        <TableCell>{skuLabel(movement.skuId)}</TableCell>
                        <TableCell>{warehouseLabel(movement.warehouseId)}</TableCell>
                        <TableCell className="text-right tabular-nums">{movement.qty}</TableCell>
                        <TableCell className="text-right tabular-nums">{movement.onHandAfter}</TableCell>
                        <TableCell className="text-right tabular-nums">{movement.availableAfter}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            )}
          </section>
        </TabsContent>
      </Tabs>

      <Dialog
        open={importOpen}
        onOpenChange={(open) => {
          if (open) {
            openImport()
          } else {
            closeImport()
          }
        }}
      >
        <DialogContent
          data-testid="product-import-dialog"
          className="max-h-[88vh] w-[calc(100vw-2rem)] max-w-xl overflow-y-auto"
        >
          <DialogHeader>
            <DialogTitle>批量导入商品</DialogTitle>
            <DialogDescription>
              按模板表头「商品名称,类目,售价,库存,商品卖点」整理 CSV，导入后生成草稿商品与默认 SKU。
            </DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={handleImportSubmit}>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">商品导入模板</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  示例商品,生鲜食材,19.90,50,当日现采新鲜直达
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="product-import-template-button"
                onClick={handleDownloadTemplate}
              >
                <Download className="size-3.5" strokeWidth={1.7} />
                下载模板
              </Button>
            </div>
            <Field
              label="选择 CSV 文件"
              htmlFor="product-import-file"
              hint="仅支持 UTF-8 编码的 .csv 文件，读取后将填入下方文本框"
            >
              <Input
                id="product-import-file"
                data-testid="product-import-file-input"
                type="file"
                accept=".csv,text/csv"
                onChange={handleImportFile}
                className="h-auto py-1 file:mr-2 file:rounded-md file:border-0 file:bg-muted file:px-2 file:py-1 file:text-xs file:font-medium file:text-foreground"
              />
            </Field>
            <Field
              label="CSV 内容"
              htmlFor="product-import-csv"
              hint={importFileName === undefined ? "可直接粘贴 CSV 文本" : `已读取文件：${importFileName}`}
            >
              <Textarea
                id="product-import-csv"
                data-testid="product-import-textarea"
                className="min-h-32 font-mono text-xs"
                placeholder={"商品名称,类目,售价,库存,商品卖点\n示例商品,生鲜食材,19.90,50,当日现采新鲜直达"}
                value={importCsv}
                onChange={(event) => handleImportCsvChange(event.target.value)}
              />
            </Field>
            {importError === undefined ? null : (
              <Alert tone="error" data-testid="product-import-error">
                {importError}
              </Alert>
            )}
            {importResult === undefined ? null : (
              <div className="flex flex-col gap-2" data-testid="product-import-result">
                <Alert tone={importResult.errors.length === 0 ? "success" : "warning"}>
                  成功导入 {importResult.createdCount} 个商品
                  {importResult.errors.length === 0 ? "。" : `，${importResult.errors.length} 行导入失败：`}
                </Alert>
                {importResult.errors.length === 0 ? null : (
                  <ul className="max-h-40 overflow-y-auto rounded-lg border border-border bg-background">
                    {importResult.errors.map((error, index) => (
                      <li
                        key={`${error.row}-${index}`}
                        className="flex items-start gap-2 border-b border-border px-3 py-1.5 text-xs last:border-0"
                      >
                        <span className="shrink-0 font-medium text-destructive">第 {error.row} 行</span>
                        <span className="text-foreground">{error.message}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeImport}
                disabled={importMutation.isPending}
              >
                {importResult === undefined ? "取消" : "关闭"}
              </Button>
              <Button type="submit" data-testid="product-import-submit" disabled={importMutation.isPending}>
                {importMutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                    导入中…
                  </>
                ) : (
                  "开始导入"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (open) {
            openCreateProduct()
          } else {
            closeCreateProduct()
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新增商品</DialogTitle>
            <DialogDescription>商品创建后为草稿状态，添加 SKU 后可提交平台审核。</DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={handleCreateProduct}>
            <Field label="商品名称" htmlFor="product-title">
              <Input
                id="product-title"
                data-testid="product-title-input"
                placeholder="例如：手冲咖啡礼盒"
                value={createTitle}
                onChange={(event) => {
                  setCreateTitle(event.target.value)
                  if (createProductMutation.isError) createProductMutation.reset()
                }}
              />
            </Field>
            <Field label="商品描述" htmlFor="product-description">
              <Textarea
                id="product-description"
                data-testid="product-description-input"
                placeholder="简要描述商品卖点与规格"
                value={createDescription}
                onChange={(event) => {
                  setCreateDescription(event.target.value)
                  if (createProductMutation.isError) createProductMutation.reset()
                }}
              />
            </Field>
            {categoriesQuery.isPending ? (
              <Alert tone="info">正在加载商品类目…</Alert>
            ) : categoriesQuery.isError ? (
              <Alert tone="error">{localizeTenantError(categoriesQuery.error)}</Alert>
            ) : categoryOptions.length === 0 ? (
              <Alert tone="error">暂无可选商品类目，请联系平台配置启用的二级类目。</Alert>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="一级类目" htmlFor="product-parent-category">
                  <Select
                    id="product-parent-category"
                    data-testid="product-parent-category-select"
                    value={createParentValue}
                    onChange={(event) => {
                      const nextParentId = event.target.value
                      setCreateParentId(nextParentId)
                      const firstChild = categoryOptions.find(
                        (option) => option.parentId === nextParentId
                      )
                      setCreateCategoryId(firstChild?.childId ?? "")
                      if (createProductMutation.isError) createProductMutation.reset()
                    }}
                  >
                    {parentOptions.map((parent) => (
                      <option key={parent.id} value={parent.id}>
                        {parent.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="二级类目" htmlFor="product-category" hint="必选，决定商品在买家端的一级/二级类目归属。">
                  <Select
                    id="product-category"
                    data-testid="product-category-select"
                    value={createCategoryValue}
                    disabled={createChildOptions.length === 0}
                    onChange={(event) => {
                      setCreateCategoryId(event.target.value)
                      if (createProductMutation.isError) createProductMutation.reset()
                    }}
                  >
                    {createChildOptions.length === 0 ? (
                      <option value="">暂无可选二级类目</option>
                    ) : null}
                    {createChildOptions.map((option) => (
                      <option key={option.childId} value={option.childId}>
                        {option.childName}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            )}
            {createErrorText === undefined ? null : <Alert tone="error">{createErrorText}</Alert>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeCreateProduct}>
                取消
              </Button>
              <Button type="submit" data-testid="product-create-submit" disabled={createProductMutation.isPending}>
                {createProductMutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                    创建中…
                  </>
                ) : (
                  "创建商品"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={skuProduct !== undefined}
        onOpenChange={(open) => {
          if (!open) closeAddSku()
        }}
      >
        <DialogContent className="max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>SKU 管理</DialogTitle>
            <DialogDescription>
              商品「{skuProduct?.title ?? ""}」的规格列表；仅草稿或已驳回商品可添加 SKU。
            </DialogDescription>
          </DialogHeader>
          {skuProduct === undefined ? null : (
            <>
              {skuProduct.skus.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
                  尚未添加 SKU，添加至少一个 SKU 后即可提交审核。
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {skuProduct.skus.map((sku) => (
                    <li
                      key={sku.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{sku.code}</p>
                        <p className="truncate text-xs text-muted-foreground">{sku.name}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm tabular-nums text-foreground">
                          {formatCents(sku.priceCents, sku.currency)}
                        </span>
                        <Badge variant={sku.status === "active" ? "success" : "secondary"}>
                          {sku.status === "active" ? "在售" : "停用"}
                        </Badge>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <form className="flex flex-col gap-4" onSubmit={handleAddSku}>
                <Field label="SKU 编码" htmlFor="sku-code">
                  <Input
                    id="sku-code"
                    data-testid="sku-code-input"
                    placeholder="例如：COFFEE-GIFT-01"
                    value={skuCode}
                    onChange={(event) => {
                      setSkuCode(event.target.value)
                      if (addSkuMutation.isError) addSkuMutation.reset()
                    }}
                  />
                </Field>
                <Field label="SKU 名称" htmlFor="sku-name">
                  <Input
                    id="sku-name"
                    data-testid="sku-name-input"
                    placeholder="例如：标准礼盒装"
                    value={skuName}
                    onChange={(event) => {
                      setSkuName(event.target.value)
                      if (addSkuMutation.isError) addSkuMutation.reset()
                    }}
                  />
                </Field>
                <Field label="售价（元）" htmlFor="sku-price" hint="最多两位小数，例如 199 或 199.50">
                  <Input
                    id="sku-price"
                    data-testid="sku-price-input"
                    inputMode="decimal"
                    placeholder="199.00"
                    value={skuPrice}
                    onChange={(event) => {
                      setSkuPrice(event.target.value)
                      if (addSkuMutation.isError) addSkuMutation.reset()
                    }}
                  />
                </Field>
                {addSkuErrorText === undefined ? null : <Alert tone="error">{addSkuErrorText}</Alert>}
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={closeAddSku}>
                    取消
                  </Button>
                  <Button type="submit" data-testid="sku-add-submit" disabled={addSkuMutation.isPending}>
                    {addSkuMutation.isPending ? (
                      <>
                        <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                        添加中…
                      </>
                    ) : (
                      "添加 SKU"
                    )}
                  </Button>
                </DialogFooter>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={warehouseOpen}
        onOpenChange={(open) => {
          if (open) {
            openCreateWarehouse()
          } else {
            closeCreateWarehouse()
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建仓库</DialogTitle>
            <DialogDescription>创建发货仓库后，可为 SKU 办理库存入库。</DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={handleCreateWarehouse}>
            <Field label="仓库编码" htmlFor="warehouse-code">
              <Input
                id="warehouse-code"
                data-testid="warehouse-code-input"
                placeholder="例如：WH-SH-01"
                value={warehouseCode}
                onChange={(event) => {
                  setWarehouseCode(event.target.value)
                  if (createWarehouseMutation.isError) createWarehouseMutation.reset()
                }}
              />
            </Field>
            <Field label="仓库名称" htmlFor="warehouse-name">
              <Input
                id="warehouse-name"
                data-testid="warehouse-name-input"
                placeholder="例如：上海一号仓"
                value={warehouseName}
                onChange={(event) => {
                  setWarehouseName(event.target.value)
                  if (createWarehouseMutation.isError) createWarehouseMutation.reset()
                }}
              />
            </Field>
            {warehouseErrorText === undefined ? null : <Alert tone="error">{warehouseErrorText}</Alert>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeCreateWarehouse}>
                取消
              </Button>
              <Button type="submit" data-testid="warehouse-create-submit" disabled={createWarehouseMutation.isPending}>
                {createWarehouseMutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                    创建中…
                  </>
                ) : (
                  "创建仓库"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={receiveOpen}
        onOpenChange={(open) => {
          if (open) {
            openReceiveStock()
          } else {
            closeReceiveStock()
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>库存入库</DialogTitle>
            <DialogDescription>选择 SKU 与仓库，填写入库数量后增加在手库存。</DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={handleReceiveStock}>
            {allSkus.length === 0 || warehouses.length === 0 ? (
              <Alert tone="info">请先创建至少一个 SKU 和一个仓库，再进行库存入库。</Alert>
            ) : null}
            <Field label="SKU" htmlFor="stock-sku">
              <Select
                id="stock-sku"
                data-testid="stock-sku-select"
                value={receiveSkuValue}
                disabled={allSkus.length === 0}
                onChange={(event) => {
                  setReceiveSkuId(event.target.value)
                  if (receiveMutation.isError) receiveMutation.reset()
                }}
              >
                {allSkus.length === 0 ? <option value="">暂无可入库 SKU</option> : null}
                {allSkus.map((sku) => (
                  <option key={sku.id} value={sku.id}>
                    {sku.code} · {sku.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="仓库" htmlFor="stock-warehouse">
              <Select
                id="stock-warehouse"
                data-testid="stock-warehouse-select"
                value={receiveWarehouseValue}
                disabled={warehouses.length === 0}
                onChange={(event) => {
                  setReceiveWarehouseId(event.target.value)
                  if (receiveMutation.isError) receiveMutation.reset()
                }}
              >
                {warehouses.length === 0 ? <option value="">暂无可选仓库</option> : null}
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.code} · {warehouse.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="入库数量" htmlFor="stock-quantity" hint="请输入大于 0 的整数">
              <Input
                id="stock-quantity"
                data-testid="stock-quantity-input"
                inputMode="numeric"
                placeholder="例如：100"
                value={receiveQuantity}
                onChange={(event) => {
                  setReceiveQuantity(event.target.value)
                  if (receiveMutation.isError) receiveMutation.reset()
                }}
              />
            </Field>
            {receiveErrorText === undefined ? null : <Alert tone="error">{receiveErrorText}</Alert>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeReceiveStock}>
                取消
              </Button>
              <Button
                type="submit"
                data-testid="stock-receive-submit"
                disabled={receiveMutation.isPending || allSkus.length === 0 || warehouses.length === 0}
              >
                {receiveMutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                    入库中…
                  </>
                ) : (
                  "确认入库"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={editProductId !== undefined}
        onOpenChange={(open) => {
          if (!open) closeEditProduct()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>编辑商品</DialogTitle>
            <DialogDescription>
              {editProduct === undefined ? "" : `修改商品「${editProduct.title}」的名称、描述与类目。`}
            </DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={handleUpdateProduct}>
            <Field label="商品名称" htmlFor="edit-product-title">
              <Input
                id="edit-product-title"
                data-testid="edit-product-title-input"
                placeholder="例如：手冲咖啡礼盒"
                value={editTitle}
                onChange={(event) => {
                  setEditTitle(event.target.value)
                  setEditFormError(undefined)
                  if (updateProductMutation.isError) updateProductMutation.reset()
                }}
              />
            </Field>
            <Field label="商品描述" htmlFor="edit-product-description">
              <Textarea
                id="edit-product-description"
                data-testid="edit-product-description-input"
                placeholder="简要描述商品卖点与规格"
                value={editDescription}
                onChange={(event) => {
                  setEditDescription(event.target.value)
                  setEditFormError(undefined)
                  if (updateProductMutation.isError) updateProductMutation.reset()
                }}
              />
            </Field>
            {categoryOptions.length === 0 ? (
              <Alert tone="error">暂无可选商品类目，请联系平台配置启用的二级类目。</Alert>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="一级类目" htmlFor="edit-product-parent-category">
                  <Select
                    id="edit-product-parent-category"
                    data-testid="edit-product-parent-category-select"
                    value={editParentValue}
                    onChange={(event) => handleEditParentChange(event.target.value)}
                  >
                    {parentOptions.map((parent) => (
                      <option key={parent.id} value={parent.id}>
                        {parent.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="二级类目" htmlFor="edit-product-category">
                  <Select
                    id="edit-product-category"
                    data-testid="edit-product-category-select"
                    value={editCategoryValue}
                    disabled={editChildOptions.length === 0 && editLegacyCategoryId === undefined}
                    onChange={(event) => {
                      setEditCategoryId(event.target.value)
                      setEditFormError(undefined)
                      if (updateProductMutation.isError) updateProductMutation.reset()
                    }}
                  >
                    {editLegacyCategoryId === undefined ? null : (
                      <option value={editLegacyCategoryId}>
                        {editProduct?.category?.name ?? "当前类目"}（当前类目）
                      </option>
                    )}
                    {editChildOptions.length === 0 && editLegacyCategoryId === undefined ? (
                      <option value="">暂无可选二级类目</option>
                    ) : null}
                    {editChildOptions.map((option) => (
                      <option key={option.childId} value={option.childId}>
                        {option.childName}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            )}
            {editErrorText === undefined ? null : <Alert tone="error">{editErrorText}</Alert>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeEditProduct}>
                取消
              </Button>
              <Button
                type="submit"
                data-testid="edit-product-submit"
                disabled={updateProductMutation.isPending || editCategoryValue === ""}
              >
                {updateProductMutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                    保存中…
                  </>
                ) : (
                  "保存修改"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
