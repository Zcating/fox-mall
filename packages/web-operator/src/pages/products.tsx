import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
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
  type ProductWithSkus
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { formatDateTimeValue } from "@/features/format"
import { NoticeAlert, errorNotice, successNotice, type Notice } from "@/features/notice"
import { productStatusLabels, productStatusTone, type ProductStatus } from "@/lib/labels"

type StatusFilter = ProductStatus | ""
type ReviewDecision = "approved" | "rejected"

const statusOptions: ReadonlyArray<{ readonly value: StatusFilter; readonly label: string }> = [
  { value: "pending_review", label: "待审核" },
  { value: "", label: "全部" },
  { value: "draft", label: "草稿" },
  { value: "approved", label: "已通过" },
  { value: "rejected", label: "已驳回" }
]

type ReviewVariables = {
  readonly id: string
  readonly decision: ReviewDecision
  readonly note: string
  readonly title: string
}

const ProductCard = ({
  product,
  pending,
  onReview
}: {
  readonly product: ProductWithSkus
  readonly pending: boolean
  readonly onReview: (product: ProductWithSkus, decision: ReviewDecision, note: string) => void
}) => {
  const [note, setNote] = useState("")

  return (
    <Card data-testid="product-review-card" data-product-id={product.id}>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle className="text-base">{product.title}</CardTitle>
            <CardDescription>
              租户 {product.tenantId} · 提交于 {formatDateTimeValue(product.createdAtMs)}
            </CardDescription>
          </div>
          <Badge variant={productStatusTone[product.status]}>
            {productStatusLabels[product.status]}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          {product.description === "" ? "暂无商品描述" : product.description}
        </p>
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-muted-foreground">SKU 列表</p>
          {product.skus.length === 0 ? (
            <p className="text-sm text-muted-foreground">暂无 SKU</p>
          ) : (
            <div className="overflow-hidden rounded-lg border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>SKU 编码</TableHead>
                    <TableHead>规格名称</TableHead>
                    <TableHead>价格</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {product.skus.map((sku) => (
                    <TableRow key={sku.id}>
                      <TableCell className="font-mono text-xs">{sku.code}</TableCell>
                      <TableCell>{sku.name}</TableCell>
                      <TableCell className="tabular-nums">
                        {formatCents(sku.priceCents, sku.currency)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
        <p className="text-sm">
          <span className="text-muted-foreground">审核备注：</span>
          {product.reviewNote === null || product.reviewNote === "" ? "无" : product.reviewNote}
        </p>
        {product.status === "pending_review" ? (
          <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-end">
            <Field label="审核备注" htmlFor={`review-note-${product.id}`} className="flex-1">
              <Input
                id={`review-note-${product.id}`}
                data-testid="review-note-input"
                placeholder="填写审核备注（可选）"
                value={note}
                disabled={pending}
                onChange={(event) => setNote(event.target.value)}
              />
            </Field>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                data-testid="product-approve-button"
                disabled={pending}
                onClick={() => onReview(product, "approved", note.trim())}
              >
                通过
              </Button>
              <Button
                type="button"
                variant="destructive"
                data-testid="product-reject-button"
                disabled={pending}
                onClick={() => onReview(product, "rejected", note.trim())}
              >
                驳回
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

export const ProductsPage = () => {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<StatusFilter>("pending_review")
  const [notice, setNotice] = useState<Notice | undefined>(undefined)

  const productsQuery = useQuery({
    queryKey: ["platform", "products", status],
    queryFn: async () =>
      expectData(
        await api.GET("/platform/products", {
          params: { query: status === "" ? {} : { status } }
        })
      )
  })

  const reviewMutation = useMutation({
    mutationFn: async ({ id, decision, note }: ReviewVariables) =>
      expectData(
        await api.POST("/platform/products/{id}/review", {
          params: { path: { id } },
          body: { decision, note }
        })
      ),
    onSuccess: (_data, variables) => {
      const decisionLabel = variables.decision === "approved" ? "通过" : "驳回"
      setNotice(successNotice(`已${decisionLabel}商品「${variables.title}」`))
      void queryClient.invalidateQueries({ queryKey: ["platform", "products"] })
    },
    onError: (error) => setNotice(errorNotice(messageOfError(error)))
  })

  const products = productsQuery.data?.products ?? []

  const handleReview = (product: ProductWithSkus, decision: ReviewDecision, note: string) => {
    setNotice(undefined)
    reviewMutation.mutate({ id: product.id, decision, note, title: product.title })
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="商品审核" description="审核商户提交的商品及其 SKU 信息。" />
      <Field label="商品状态" htmlFor="product-status-filter" className="max-w-xs">
        <Select
          id="product-status-filter"
          value={status}
          onChange={(event) => {
            const next = statusOptions.find((option) => option.value === event.target.value)
            if (next !== undefined) setStatus(next.value)
          }}
        >
          {statusOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      </Field>
      <NoticeAlert notice={notice} />
      {productsQuery.isLoading ? (
        <LoadingState label="加载商品列表…" />
      ) : productsQuery.isError ? (
        <ErrorState
          message={messageOfError(productsQuery.error)}
          onRetry={() => void productsQuery.refetch()}
        />
      ) : products.length === 0 ? (
        <EmptyState
          title="暂无商品"
          description={
            status === "pending_review" ? "当前没有待审核的商品。" : "当前筛选条件下没有商品。"
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          {products.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              pending={
                reviewMutation.isPending && reviewMutation.variables?.id === product.id
              }
              onReview={handleReview}
            />
          ))}
        </div>
      )}
    </div>
  )
}
