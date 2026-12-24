import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Loader2, Package, Plus } from "lucide-react"
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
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
  Textarea,
  bytesToCents,
  expectData,
  formatCents,
  makeIdempotencyKey,
  type InventoryMovement,
  type ProductWithSkus,
  type Sku,
  type StorefrontCategory,
  type Warehouse
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { localizeTenantError } from "@/lib/error-text"
import { productStatusLabels, productStatusTone } from "@/lib/labels"
import { formatTimestamp, toTimestampMs } from "@/lib/time"

interface Notice {
  readonly tone: "success" | "error"
  readonly message: string
}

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

export const ProductsPage = () => {
  const queryClient = useQueryClient()

  const [notice, setNotice] = useState<Notice | undefined>(undefined)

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
    queryKey: ["tenant", "products"],
    queryFn: async () => expectData(await api.GET("/merchant/products")).products
  })

  const categoriesQuery = useQuery({
    queryKey: ["tenant", "categories"],
    queryFn: async () => expectData(await api.GET("/storefront/categories")).categories
  })

  const warehousesQuery = useQuery({
    queryKey: ["tenant", "warehouses"],
    queryFn: async () => expectData(await api.GET("/merchant/warehouses")).warehouses
  })

  const inventoryQuery = useQuery({
    queryKey: ["tenant", "inventory"],
    queryFn: async () => expectData(await api.GET("/merchant/inventory")).levels
  })

  const movementsQuery = useQuery({
    queryKey: ["tenant", "movements"],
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
      void queryClient.invalidateQueries({ queryKey: ["tenant", "products"] })
      setCreateOpen(false)
      setCreateTitle("")
      setCreateDescription("")
      setCreateParentId("")
      setCreateCategoryId("")
      setCreateFormError(undefined)
      setCreateKey(makeIdempotencyKey("product"))
      setNotice({ tone: "success", message: `商品「${product.title}」已创建。` })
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
      void queryClient.invalidateQueries({ queryKey: ["tenant", "products"] })
      setEditProductId(undefined)
      setEditTitle("")
      setEditDescription("")
      setEditFormError(undefined)
      setNotice({ tone: "success", message: `商品「${product.title}」已更新。` })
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
      void queryClient.invalidateQueries({ queryKey: ["tenant", "products"] })
      setSkuProductId(undefined)
      setSkuCode("")
      setSkuName("")
      setSkuPrice("")
      setAddSkuError(undefined)
      setNotice({ tone: "success", message: `已为商品「${product.title}」添加 SKU ${input.code}。` })
    }
  })

  const submitProductMutation = useMutation({
    mutationFn: async (input: { productId: string }) =>
      expectData(await api.POST("/merchant/products/{id}/submit", { params: { path: { id: input.productId } } })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenant", "products"] })
    }
  })

  const createWarehouseMutation = useMutation({
    mutationFn: async (input: { code: string; name: string }) =>
      expectData(await api.POST("/merchant/warehouses", { body: input })),
    onSuccess: (warehouse) => {
      void queryClient.invalidateQueries({ queryKey: ["tenant", "warehouses"] })
      setWarehouseOpen(false)
      setWarehouseCode("")
      setWarehouseName("")
      setWarehouseFormError(undefined)
      setNotice({ tone: "success", message: `仓库「${warehouse.name}」已创建。` })
    }
  })

  const receiveMutation = useMutation({
    mutationFn: async (input: { skuId: string; warehouseId: string; quantity: number; idempotencyKey: string }) =>
      expectData(await api.POST("/merchant/inventory/receive", { body: input })),
    onSuccess: (level, input) => {
      void queryClient.invalidateQueries({ queryKey: ["tenant", "inventory"] })
      void queryClient.invalidateQueries({ queryKey: ["tenant", "movements"] })
      setReceiveOpen(false)
      setReceiveSkuId("")
      setReceiveWarehouseId("")
      setReceiveQuantity("")
      setReceiveFormError(undefined)
      setReceiveKey(makeIdempotencyKey("receive"))
      setNotice({ tone: "success", message: `入库成功，已入库 ${input.quantity} 件，当前在手 ${level.onHand} 件。` })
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
  const addSkuErrorText = addSkuError ?? (addSkuMutation.isError ? localizeTenantError(addSkuMutation.error) : undefined)
  const warehouseErrorText =
    warehouseFormError ??
    (createWarehouseMutation.isError ? localizeTenantError(createWarehouseMutation.error) : undefined)
  const receiveErrorText =
    receiveFormError ?? (receiveMutation.isError ? localizeTenantError(receiveMutation.error) : undefined)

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
    setNotice(undefined)
    submitProductMutation.mutate(
      { productId: product.id },
      {
        onSuccess: (updated) => {
          setNotice({ tone: "success", message: `商品「${updated.title}」已提交平台审核。` })
        },
        onError: (error) => {
          setNotice({ tone: "error", message: localizeTenantError(error) })
        }
      }
    )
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

  const submittingProductId = submitProductMutation.isPending ? submitProductMutation.variables?.productId : undefined

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="商品与库存"
        description="创建商品与 SKU、提交平台审核，并管理仓库与库存入库。"
        actions={
          <>
            <Button type="button" onClick={openCreateProduct} data-testid="product-create-button">
              <Plus className="size-4" strokeWidth={1.7} />
              新建商品
            </Button>
            <Button type="button" variant="outline" onClick={openCreateWarehouse} data-testid="warehouse-create-button">
              <Plus className="size-4" strokeWidth={1.7} />
              新建仓库
            </Button>
            <Button type="button" variant="outline" onClick={openReceiveStock} data-testid="stock-receive-button">
              <Package className="size-4" strokeWidth={1.7} />
              库存入库
            </Button>
          </>
        }
      />

      {notice === undefined ? null : (
        <Alert tone={notice.tone} data-testid="products-notice">
          {notice.message}
        </Alert>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-foreground">商品</h2>
          <span className="text-xs text-muted-foreground">共 {products.length} 个商品</span>
        </div>
        {productsQuery.isPending ? (
          <LoadingState label="正在加载商品…" />
        ) : productsQuery.isError ? (
          <ErrorState
            message={localizeTenantError(productsQuery.error)}
            onRetry={() => void productsQuery.refetch()}
          />
        ) : products.length === 0 ? (
          <EmptyState
            title="暂无商品"
            description="点击右上角“新建商品”创建第一个商品，添加至少一个 SKU 后即可提交审核。"
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {products.map((product) => {
              const editable = isEditableProduct(product)
              const submitting = submittingProductId === product.id
              return (
                <Card key={product.id} data-testid="product-card" data-product-id={product.id} className="flex flex-col">
                  <CardHeader>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <CardTitle className="text-base">{product.title}</CardTitle>
                        <CardDescription className="mt-1 whitespace-pre-line">{product.description}</CardDescription>
                        {product.category === null ? null : (
                          <p className="mt-1 text-xs text-muted-foreground">类目：{product.category.name}</p>
                        )}
                      </div>
                      <Badge variant={productStatusTone[product.status]}>{productStatusLabels[product.status]}</Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="flex flex-1 flex-col gap-3 pt-3">
                    {product.reviewNote === null ? null : (
                      <Alert tone={product.status === "rejected" ? "warning" : "info"}>
                        审核备注：{product.reviewNote}
                      </Alert>
                    )}
                    {product.skus.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
                        尚未添加 SKU，添加至少一个 SKU 后即可提交审核。
                      </p>
                    ) : (
                      <ul className="flex flex-col gap-2">
                        {product.skus.map((sku) => (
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
                    <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="product-edit-button"
                        disabled={!editable || updateProductMutation.isPending}
                        onClick={() => openEditProduct(product)}
                      >
                        编辑
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="product-add-sku-button"
                        disabled={!editable || addSkuMutation.isPending}
                        onClick={() => openAddSku(product)}
                      >
                        添加 SKU
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        data-testid="product-submit-button"
                        disabled={!editable || submitProductMutation.isPending}
                        onClick={() => handleSubmitProduct(product)}
                      >
                        {submitting ? (
                          <>
                            <Loader2 className="size-3.5 animate-spin" strokeWidth={1.7} />
                            提交中…
                          </>
                        ) : (
                          "提交审核"
                        )}
                      </Button>
                      {!editable ? (
                        <span className="text-xs text-muted-foreground">仅草稿或已驳回商品可编辑</span>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-foreground">仓库</h2>
          <span className="text-xs text-muted-foreground">共 {warehouses.length} 个仓库</span>
        </div>
        {warehousesQuery.isPending ? (
          <LoadingState label="正在加载仓库…" />
        ) : warehousesQuery.isError ? (
          <ErrorState
            message={localizeTenantError(warehousesQuery.error)}
            onRetry={() => void warehousesQuery.refetch()}
          />
        ) : warehouses.length === 0 ? (
          <EmptyState title="暂无仓库" description="点击右上角“新建仓库”添加发货仓库，随后即可进行库存入库。" />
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
                  <TableRow key={warehouse.id}>
                    <TableCell className="font-medium text-foreground">{warehouse.code}</TableCell>
                    <TableCell>{warehouse.name}</TableCell>
                    <TableCell className="text-muted-foreground">{formatTimestamp(warehouse.createdAtMs)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-foreground">库存</h2>
          <span className="text-xs text-muted-foreground">共 {levels.length} 条库存记录</span>
        </div>
        {inventoryQuery.isPending ? (
          <LoadingState label="正在加载库存…" />
        ) : inventoryQuery.isError ? (
          <ErrorState
            message={localizeTenantError(inventoryQuery.error)}
            onRetry={() => void inventoryQuery.refetch()}
          />
        ) : levels.length === 0 ? (
          <EmptyState title="暂无库存记录" description="点击右上角“库存入库”为 SKU 增加仓库库存。" />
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
                  <TableRow key={`${level.skuId}-${level.warehouseId}`}>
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
          <h2 className="text-base font-semibold text-foreground">最近库存流水</h2>
          <span className="text-xs text-muted-foreground">最近 {recentMovements.length} 条</span>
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
            <Table>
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
                  <TableRow key={movement.id}>
                    <TableCell className="text-muted-foreground">{formatTimestamp(movement.createdAtMs)}</TableCell>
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
            <DialogTitle>新建商品</DialogTitle>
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
        <DialogContent>
          <DialogHeader>
            <DialogTitle>添加 SKU</DialogTitle>
            <DialogDescription>
              为商品「{skuProduct?.title ?? ""}」添加规格；仅草稿或已驳回商品可添加 SKU。
            </DialogDescription>
          </DialogHeader>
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
