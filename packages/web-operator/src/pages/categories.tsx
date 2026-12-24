import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Pencil, Plus, Trash2 } from "lucide-react"
import {
  Alert,
  Badge,
  Button,
  Card,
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
  expectData,
  useSession,
  type PlatformCategory
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { operatorErrorMessageOf } from "@/features/operator-errors"
import { categoryStatusLabels, categoryStatusTone } from "@/lib/labels"

const bySortThenName = (a: PlatformCategory, b: PlatformCategory): number =>
  a.sort - b.sort || a.name.localeCompare(b.name, "zh-Hans-CN")

const parseSortInput = (input: string): number | undefined => {
  const trimmed = input.trim()
  if (!/^\d+$/.test(trimmed)) return undefined
  const value = Number(trimmed)
  return Number.isSafeInteger(value) ? value : undefined
}

const categoryActiveStatus = (active: boolean): "active" | "inactive" =>
  active ? "active" : "inactive"

type CategoryDialog =
  | { readonly kind: "create"; readonly parent: PlatformCategory | null }
  | {
      readonly kind: "edit"
      readonly category: PlatformCategory
      readonly parent: PlatformCategory | undefined
    }

type SaveVariables =
  | {
      readonly mode: "create"
      readonly parentId: string | null
      readonly name: string
      readonly slug: string
      readonly sort: number
      readonly active: boolean
    }
  | {
      readonly mode: "edit"
      readonly id: string
      readonly name: string
      readonly slug: string
      readonly sort: number
      readonly active: boolean
    }

type CategoryRowProps = {
  readonly category: PlatformCategory
  readonly parent?: PlatformCategory | undefined
  readonly canManage: boolean
  readonly deleting: boolean
  readonly onEdit: (category: PlatformCategory, parent: PlatformCategory | undefined) => void
  readonly onAddChild?: ((parent: PlatformCategory) => void) | undefined
  readonly onDelete: (category: PlatformCategory) => void
}

const CategoryRow = ({
  category,
  parent,
  canManage,
  deleting,
  onEdit,
  onAddChild,
  onDelete
}: CategoryRowProps) => {
  const status = categoryActiveStatus(category.active)
  return (
    <div
      data-testid="category-row"
      data-category-id={category.id}
      data-parent-id={category.parentId ?? ""}
      className="flex flex-wrap items-center gap-3 px-4 py-3"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium text-foreground">{category.name}</p>
          <Badge variant={categoryStatusTone[status]}>{categoryStatusLabels[status]}</Badge>
          <Badge variant="outline">{category.parentId === null ? "一级类目" : "二级类目"}</Badge>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          slug：<span className="font-mono">{category.slug}</span> · 排序 {category.sort}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {onAddChild === undefined ? null : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="category-add-child-button"
            disabled={!canManage}
            onClick={() => onAddChild(category)}
          >
            新增二级类目
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="category-edit-button"
          disabled={!canManage}
          onClick={() => onEdit(category, parent)}
        >
          <Pencil className="size-3.5" strokeWidth={1.7} />
          编辑
        </Button>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          data-testid="category-delete-button"
          disabled={!canManage || deleting}
          onClick={() => onDelete(category)}
        >
          <Trash2 className="size-3.5" strokeWidth={1.7} />
          删除
        </Button>
      </div>
    </div>
  )
}

export const CategoriesPage = () => {
  const queryClient = useQueryClient()
  const { session } = useSession()
  const canManage = session?.actor.roles.includes("platform_admin") ?? false

  const [dialog, setDialog] = useState<CategoryDialog | undefined>(undefined)
  const [name, setName] = useState("")
  const [slug, setSlug] = useState("")
  const [sortInput, setSortInput] = useState("0")
  const [active, setActive] = useState(true)
  const [formError, setFormError] = useState<string | undefined>(undefined)

  const [deleteTarget, setDeleteTarget] = useState<PlatformCategory | undefined>(undefined)
  const [deleteError, setDeleteError] = useState<string | undefined>(undefined)

  const categoriesQuery = useQuery({
    queryKey: ["operator", "categories"],
    queryFn: async () => expectData(await api.GET("/platform/categories"))
  })

  const saveMutation = useMutation({
    mutationFn: async (variables: SaveVariables) => {
      if (variables.mode === "create") {
        return expectData(
          await api.POST("/platform/categories", {
            body: {
              parentId: variables.parentId,
              slug: variables.slug,
              name: variables.name,
              sort: variables.sort,
              active: variables.active
            }
          })
        )
      }
      return expectData(
        await api.PUT("/platform/categories/{id}", {
          params: { path: { id: variables.id } },
          body: {
            slug: variables.slug,
            name: variables.name,
            sort: variables.sort,
            active: variables.active
          }
        })
      )
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["operator", "categories"] })
      setDialog(undefined)
      setFormError(undefined)
    },
    onError: (error) => setFormError(operatorErrorMessageOf(error))
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) =>
      expectData(await api.DELETE("/platform/categories/{id}", { params: { path: { id } } })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["operator", "categories"] })
      setDeleteTarget(undefined)
      setDeleteError(undefined)
    },
    onError: (error) => setDeleteError(operatorErrorMessageOf(error))
  })

  const categories = categoriesQuery.data?.categories ?? []
  const roots = categories.filter((category) => category.parentId === null).sort(bySortThenName)
  const childrenByParent = new Map<string, PlatformCategory[]>()
  for (const category of categories) {
    if (category.parentId === null) continue
    const siblings = childrenByParent.get(category.parentId)
    if (siblings === undefined) childrenByParent.set(category.parentId, [category])
    else siblings.push(category)
  }
  for (const siblings of childrenByParent.values()) siblings.sort(bySortThenName)

  const openCreate = (parent: PlatformCategory | null) => {
    setDialog({ kind: "create", parent })
    setName("")
    setSlug("")
    setSortInput("0")
    setActive(true)
    setFormError(undefined)
  }

  const openEdit = (category: PlatformCategory, parent: PlatformCategory | undefined) => {
    setDialog({ kind: "edit", category, parent })
    setName(category.name)
    setSlug(category.slug)
    setSortInput(String(category.sort))
    setActive(category.active)
    setFormError(undefined)
  }

  const closeDialog = () => {
    if (saveMutation.isPending) return
    setDialog(undefined)
    setFormError(undefined)
  }

  const openDelete = (category: PlatformCategory) => {
    setDeleteTarget(category)
    setDeleteError(undefined)
  }

  const closeDelete = () => {
    if (deleteMutation.isPending) return
    setDeleteTarget(undefined)
    setDeleteError(undefined)
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (dialog === undefined) return
    setFormError(undefined)
    const trimmedName = name.trim()
    const trimmedSlug = slug.trim()
    const sort = parseSortInput(sortInput)
    if (trimmedName === "") {
      setFormError("请填写类目名称。")
      return
    }
    if (trimmedSlug === "") {
      setFormError("请填写类目 slug。")
      return
    }
    if (sort === undefined) {
      setFormError("排序需为非负整数。")
      return
    }
    if (dialog.kind === "create") {
      saveMutation.mutate({
        mode: "create",
        parentId: dialog.parent?.id ?? null,
        name: trimmedName,
        slug: trimmedSlug,
        sort,
        active
      })
      return
    }
    saveMutation.mutate({
      mode: "edit",
      id: dialog.category.id,
      name: trimmedName,
      slug: trimmedSlug,
      sort,
      active
    })
  }

  const fixedParent =
    dialog === undefined
      ? undefined
      : dialog.kind === "create"
        ? (dialog.parent ?? undefined)
        : dialog.parent

  const dialogTitle =
    dialog === undefined
      ? ""
      : dialog.kind === "create"
        ? dialog.parent === null
          ? "新增一级类目"
          : "新增二级类目"
        : "编辑类目"

  const dialogDescription =
    dialog === undefined
      ? ""
      : dialog.kind === "create"
        ? dialog.parent === null
          ? "新增一级类目；一级类目下可继续新增二级类目，最多支持两级。"
          : `为一级类目「${dialog.parent.name}」新增二级类目。`
        : "修改类目的名称、slug、排序与启用状态；停用后的类目不在前台展示。"

  return (
    <div data-testid="categories-page" className="flex flex-col gap-4">
      <PageHeader
        title="类目管理"
        description="维护两级商品类目；停用后的类目不会在前台展示。"
        actions={
          <Button
            type="button"
            data-testid="category-add-root-button"
            disabled={!canManage}
            onClick={() => openCreate(null)}
          >
            <Plus className="size-4" strokeWidth={1.7} />
            新增一级类目
          </Button>
        }
      />

      {canManage ? null : (
        <Alert tone="info">仅平台管理员可操作：当前账号为只读权限，无法新增、编辑或删除类目。</Alert>
      )}
      <Alert tone="info">
        类目仅支持两级（一级 / 二级）；停用后的类目及其商品不会在前台展示，删除前需先移除子类目与关联商品。
      </Alert>

      {categoriesQuery.isLoading ? (
        <LoadingState label="加载类目列表…" />
      ) : categoriesQuery.isError ? (
        <ErrorState
          message={operatorErrorMessageOf(categoriesQuery.error)}
          onRetry={() => void categoriesQuery.refetch()}
        />
      ) : roots.length === 0 ? (
        <EmptyState
          title="暂无类目"
          description="点击「新增一级类目」创建第一个类目。"
        />
      ) : (
        <Card>
          <div className="flex flex-col">
            {roots.map((root) => {
              const children = childrenByParent.get(root.id) ?? []
              return (
                <div key={root.id} className="border-b border-border last:border-b-0">
                  <CategoryRow
                    category={root}
                    canManage={canManage}
                    deleting={deleteMutation.isPending && deleteMutation.variables === root.id}
                    onEdit={openEdit}
                    onAddChild={(parent) => openCreate(parent)}
                    onDelete={openDelete}
                  />
                  {children.length === 0 ? null : (
                    <div className="border-t border-border bg-muted/20">
                      {children.map((child) => (
                        <div key={child.id} className="border-b border-border pl-6 last:border-b-0">
                          <CategoryRow
                            category={child}
                            parent={root}
                            canManage={canManage}
                            deleting={
                              deleteMutation.isPending && deleteMutation.variables === child.id
                            }
                            onEdit={openEdit}
                            onDelete={openDelete}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </Card>
      )}

      <Dialog
        open={dialog !== undefined}
        onOpenChange={(open) => {
          if (!open) closeDialog()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dialogTitle}</DialogTitle>
            <DialogDescription>{dialogDescription}</DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
            {fixedParent === undefined ? null : (
              <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm">
                <span className="text-muted-foreground">所属一级类目：</span>
                {fixedParent.name}
              </div>
            )}
            <Field label="类目名称" htmlFor="category-name">
              <Input
                id="category-name"
                data-testid="category-name-input"
                placeholder="例如：咖啡豆"
                value={name}
                disabled={saveMutation.isPending}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Field label="Slug" htmlFor="category-slug" hint="小写字母、数字与连字符，全局唯一。">
              <Input
                id="category-slug"
                data-testid="category-slug-input"
                placeholder="例如：coffee-beans"
                value={slug}
                disabled={saveMutation.isPending}
                onChange={(event) => setSlug(event.target.value)}
              />
            </Field>
            <Field label="排序" htmlFor="category-sort" hint="数值越小越靠前。">
              <Input
                id="category-sort"
                type="number"
                min={0}
                step={1}
                data-testid="category-sort-input"
                value={sortInput}
                disabled={saveMutation.isPending}
                onChange={(event) => setSortInput(event.target.value)}
              />
            </Field>
            <label
              htmlFor="category-active"
              className="flex items-center gap-2 text-sm select-none"
            >
              <input
                id="category-active"
                type="checkbox"
                data-testid="category-active-checkbox"
                className="size-4 accent-primary"
                checked={active}
                disabled={saveMutation.isPending}
                onChange={(event) => setActive(event.target.checked)}
              />
              <span>启用（停用后不在前台展示）</span>
            </label>
            {formError === undefined ? null : (
              <Alert tone="error" data-testid="category-error">
                {formError}
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={saveMutation.isPending}
                onClick={closeDialog}
              >
                取消
              </Button>
              <Button
                type="submit"
                data-testid="category-save-button"
                disabled={saveMutation.isPending || !canManage}
              >
                {saveMutation.isPending ? "保存中…" : "保存"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteTarget !== undefined}
        onOpenChange={(open) => {
          if (!open) closeDelete()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除类目</DialogTitle>
            <DialogDescription>
              {deleteTarget === undefined
                ? ""
                : `确认删除类目「${deleteTarget.name}」？若类目下存在子类目或关联商品，删除会被后端拒绝。`}
            </DialogDescription>
          </DialogHeader>
          {deleteError === undefined ? null : (
            <Alert tone="error" data-testid="category-error">
              {deleteError}
            </Alert>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={deleteMutation.isPending}
              onClick={closeDelete}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="category-delete-confirm"
              disabled={deleteMutation.isPending || deleteTarget === undefined}
              onClick={() => {
                if (deleteTarget === undefined) return
                setDeleteError(undefined)
                deleteMutation.mutate(deleteTarget.id)
              }}
            >
              {deleteMutation.isPending ? "删除中…" : "确认删除"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
