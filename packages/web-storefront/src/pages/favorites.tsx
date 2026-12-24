import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { HeartOff, Loader2 } from "lucide-react"
import {
  Alert,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  expectData,
  messageOfError
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { ProductCard } from "@/components"

export const FavoritesPage = () => {
  const queryClient = useQueryClient()
  const [actionError, setActionError] = useState<string | undefined>(undefined)

  const favoritesQuery = useQuery({
    queryKey: ["storefront", "favorites", "list"],
    queryFn: async () => expectData(await api.GET("/storefront/favorites"))
  })

  const removeMutation = useMutation({
    mutationFn: async (productId: string) =>
      expectData(
        await api.DELETE("/storefront/favorites/{productId}", { params: { path: { productId } } })
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["storefront", "favorites"] })
    }
  })

  const favorites = favoritesQuery.data?.favorites ?? []

  const handleRemove = (productId: string) => {
    if (removeMutation.isPending) return
    setActionError(undefined)
    removeMutation.mutate(productId, {
      onError: (error) => setActionError(messageOfError(error))
    })
  }

  return (
    <div data-testid="favorites-page" className="flex flex-col gap-6">
      <PageHeader
        title="我的收藏"
        description={
          favoritesQuery.isSuccess && favorites.length > 0
            ? `共收藏 ${favorites.length} 件商品，随时回来查看价格与库存。`
            : "收藏喜欢的商品，随时回来查看价格与库存。"
        }
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/products">继续逛逛</Link>
          </Button>
        }
      />

      {actionError === undefined ? null : (
        <Alert tone="error" data-testid="favorites-error">
          {actionError}
        </Alert>
      )}

      {favoritesQuery.isPending ? (
        <LoadingState label="正在加载收藏…" />
      ) : favoritesQuery.isError ? (
        <ErrorState
          message={messageOfError(favoritesQuery.error)}
          onRetry={() => void favoritesQuery.refetch()}
        />
      ) : favorites.length === 0 ? (
        <div data-testid="favorites-empty">
          <EmptyState
            title="还没有收藏商品"
            description="逛逛喜欢的商品，点击收藏就能在这里找到。"
            action={
              <Button
                asChild
                className="bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] text-white shadow-sm hover:opacity-95"
              >
                <Link to="/products">去逛逛</Link>
              </Button>
            }
          />
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {favorites.map((product) => {
            const pending = removeMutation.isPending && removeMutation.variables === product.id
            return (
              <div
                key={product.id}
                data-testid="favorite-item"
                data-product-id={product.id}
                className="flex flex-col gap-2"
              >
                <ProductCard product={product} className="flex-1" />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="favorite-remove-button"
                  disabled={pending}
                  onClick={() => handleRemove(product.id)}
                  className="w-full text-muted-foreground hover:border-destructive/40 hover:bg-destructive/5 hover:text-destructive"
                >
                  {pending ? (
                    <Loader2 className="size-3.5 animate-spin" strokeWidth={1.8} />
                  ) : (
                    <HeartOff className="size-3.5" strokeWidth={1.8} />
                  )}
                  {pending ? "取消收藏中…" : "取消收藏"}
                </Button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
