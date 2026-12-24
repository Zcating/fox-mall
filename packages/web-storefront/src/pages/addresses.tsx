import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Loader2, Pencil, Plus, Star, Trash2 } from "lucide-react"
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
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
  Textarea,
  cn,
  expectData,
  messageOfError,
  type CustomerAddress
} from "@fox-mall/web-core"
import { api } from "@/app-services"

interface AddressFormState {
  readonly recipientName: string
  readonly phone: string
  readonly province: string
  readonly city: string
  readonly district: string
  readonly detail: string
  readonly isDefault: boolean
}

type AddressTextField = "recipientName" | "phone" | "province" | "city" | "district" | "detail"

const EMPTY_ADDRESS_FORM: AddressFormState = {
  recipientName: "",
  phone: "",
  province: "",
  city: "",
  district: "",
  detail: "",
  isDefault: false
}

const ADDRESS_TEXT_FIELDS: ReadonlyArray<{
  readonly key: AddressTextField
  readonly label: string
}> = [
  { key: "recipientName", label: "收货人姓名" },
  { key: "phone", label: "手机号" },
  { key: "province", label: "省份" },
  { key: "city", label: "城市" },
  { key: "district", label: "区县" },
  { key: "detail", label: "详细地址" }
]

const firstMissingAddressField = (form: AddressFormState): string | undefined => {
  const missing = ADDRESS_TEXT_FIELDS.find((field) => form[field.key].trim().length === 0)
  return missing?.label
}

const formFromAddress = (address: CustomerAddress): AddressFormState => ({
  recipientName: address.recipientName,
  phone: address.phone,
  province: address.province,
  city: address.city,
  district: address.district,
  detail: address.detail,
  isDefault: address.isDefault
})

export const AddressesPage = () => {
  const queryClient = useQueryClient()

  const [pageError, setPageError] = useState<string | undefined>(undefined)

  const [formOpen, setFormOpen] = useState(false)
  const [editingAddress, setEditingAddress] = useState<CustomerAddress | undefined>(undefined)
  const [form, setForm] = useState<AddressFormState>(EMPTY_ADDRESS_FORM)
  const [formError, setFormError] = useState<string | undefined>(undefined)

  const [deletingAddress, setDeletingAddress] = useState<CustomerAddress | undefined>(undefined)
  const [deleteError, setDeleteError] = useState<string | undefined>(undefined)

  const addressesQuery = useQuery({
    queryKey: ["storefront", "addresses"],
    queryFn: async () => expectData(await api.GET("/storefront/addresses"))
  })

  const refreshAddresses = () => {
    void queryClient.invalidateQueries({ queryKey: ["storefront", "addresses"] })
  }

  const saveMutation = useMutation({
    mutationFn: async (input: {
      readonly addressId: string | undefined
      readonly form: AddressFormState
    }) => {
      const body = {
        recipientName: input.form.recipientName.trim(),
        phone: input.form.phone.trim(),
        province: input.form.province.trim(),
        city: input.form.city.trim(),
        district: input.form.district.trim(),
        detail: input.form.detail.trim(),
        isDefault: input.form.isDefault
      }
      if (input.addressId === undefined) {
        return expectData(await api.POST("/storefront/addresses", { body }))
      }
      return expectData(
        await api.PUT("/storefront/addresses/{id}", {
          params: { path: { id: input.addressId } },
          body
        })
      )
    },
    onSuccess: refreshAddresses
  })

  const setDefaultMutation = useMutation({
    mutationFn: async (id: string) =>
      expectData(
        await api.POST("/storefront/addresses/{id}/default", { params: { path: { id } } })
      ),
    onSuccess: refreshAddresses
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) =>
      expectData(await api.DELETE("/storefront/addresses/{id}", { params: { path: { id } } })),
    onSuccess: refreshAddresses
  })

  const addresses = addressesQuery.data?.addresses ?? []
  const busy = saveMutation.isPending || setDefaultMutation.isPending || deleteMutation.isPending

  const openCreateDialog = () => {
    setEditingAddress(undefined)
    setForm(EMPTY_ADDRESS_FORM)
    setFormError(undefined)
    saveMutation.reset()
    setPageError(undefined)
    setFormOpen(true)
  }

  const openEditDialog = (address: CustomerAddress) => {
    setEditingAddress(address)
    setForm(formFromAddress(address))
    setFormError(undefined)
    saveMutation.reset()
    setPageError(undefined)
    setFormOpen(true)
  }

  const closeFormDialog = () => {
    if (saveMutation.isPending) return
    setFormOpen(false)
    setFormError(undefined)
  }

  const updateText = (key: AddressTextField, value: string) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setFormError(undefined)
    if (saveMutation.isError) saveMutation.reset()
  }

  const updateDefault = (isDefault: boolean) => {
    setForm((previous) => ({ ...previous, isDefault }))
    setFormError(undefined)
  }

  const handleSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saveMutation.isPending) return
    const missing = firstMissingAddressField(form)
    if (missing !== undefined) {
      setFormError(`请填写${missing}。`)
      return
    }
    setFormError(undefined)
    saveMutation.mutate(
      { addressId: editingAddress === undefined ? undefined : editingAddress.id, form },
      {
        onSuccess: () => {
          setFormOpen(false)
          setEditingAddress(undefined)
          setForm(EMPTY_ADDRESS_FORM)
          setFormError(undefined)
        }
      }
    )
  }

  const handleSetDefault = (address: CustomerAddress) => {
    if (busy) return
    setPageError(undefined)
    setDefaultMutation.mutate(address.id, {
      onError: (error) => setPageError(messageOfError(error))
    })
  }

  const openDeleteDialog = (address: CustomerAddress) => {
    setDeletingAddress(address)
    setDeleteError(undefined)
    deleteMutation.reset()
    setPageError(undefined)
  }

  const closeDeleteDialog = () => {
    if (deleteMutation.isPending) return
    setDeletingAddress(undefined)
    setDeleteError(undefined)
  }

  const confirmDelete = () => {
    if (deletingAddress === undefined || deleteMutation.isPending) return
    setDeleteError(undefined)
    deleteMutation.mutate(deletingAddress.id, {
      onSuccess: () => {
        setDeletingAddress(undefined)
      },
      onError: (error) => setDeleteError(messageOfError(error))
    })
  }

  const formErrorText =
    formError ?? (saveMutation.isError ? messageOfError(saveMutation.error) : undefined)
  const deleteErrorText =
    deleteError ?? (deleteMutation.isError ? messageOfError(deleteMutation.error) : undefined)

  return (
    <div data-testid="addresses-page" className="flex flex-col gap-6">
      <PageHeader
        title="收货地址"
        description="管理常用收货地址，下单时可快速选择；默认地址将自动优先选中。"
        actions={
          <Button
            type="button"
            data-testid="address-add-button"
            onClick={openCreateDialog}
            className="bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] text-white shadow-sm hover:opacity-95"
          >
            <Plus className="size-4" strokeWidth={1.9} />
            新增地址
          </Button>
        }
      />

      {pageError === undefined ? null : (
        <Alert tone="error" data-testid="address-error">
          {pageError}
        </Alert>
      )}

      {addressesQuery.isPending ? (
        <LoadingState label="正在加载收货地址…" />
      ) : addressesQuery.isError ? (
        <ErrorState
          message={messageOfError(addressesQuery.error)}
          onRetry={() => void addressesQuery.refetch()}
        />
      ) : addresses.length === 0 ? (
        <div data-testid="addresses-empty">
          <EmptyState
            title="还没有收货地址"
            description="点击右上角「新增地址」添加第一个收货地址，下单时即可直接选用。"
          />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {addresses.map((address) => {
            const settingDefault =
              setDefaultMutation.isPending && setDefaultMutation.variables === address.id
            return (
              <Card
                key={address.id}
                data-testid="address-card"
                data-address-id={address.id}
                className={cn(
                  "flex flex-col transition-shadow hover:shadow-md",
                  address.isDefault && "border-[#3B82F6]/50 ring-1 ring-[#3B82F6]/20"
                )}
              >
                <CardContent className="flex flex-1 flex-col gap-2 p-5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-semibold text-foreground">
                      {address.recipientName}
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {address.phone}
                    </span>
                    {address.isDefault ? <Badge variant="default">默认</Badge> : null}
                  </div>
                  <p className="text-sm leading-relaxed text-foreground/90">
                    {address.province}
                    {address.city}
                    {address.district}
                    {address.detail}
                  </p>
                </CardContent>
                <CardFooter className="flex-wrap gap-2 bg-muted/20">
                  {address.isDefault ? null : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      data-testid="address-set-default-button"
                      disabled={busy}
                      onClick={() => handleSetDefault(address)}
                      className="text-[#0B7C78] hover:bg-[#0E9F9B]/10 hover:text-[#0B7C78]"
                    >
                      {settingDefault ? (
                        <Loader2 className="size-3.5 animate-spin" strokeWidth={1.8} />
                      ) : (
                        <Star className="size-3.5" strokeWidth={1.8} />
                      )}
                      {settingDefault ? "设置中…" : "设为默认"}
                    </Button>
                  )}
                  <div className="ml-auto flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="address-edit-button"
                      disabled={busy}
                      onClick={() => openEditDialog(address)}
                    >
                      <Pencil className="size-3.5" strokeWidth={1.8} />
                      编辑
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      data-testid="address-delete-button"
                      disabled={busy}
                      onClick={() => openDeleteDialog(address)}
                      className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" strokeWidth={1.8} />
                      删除
                    </Button>
                  </div>
                </CardFooter>
              </Card>
            )
          })}
        </div>
      )}

      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          if (!open) closeFormDialog()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingAddress === undefined ? "新增地址" : "编辑地址"}</DialogTitle>
            <DialogDescription>
              {editingAddress === undefined
                ? "填写收货信息，保存后可在结算时直接选用。"
                : "修改收货信息后保存，正在使用该地址的订单不受影响。"}
            </DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={handleSave}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="收货人" htmlFor="address-recipient">
                <Input
                  id="address-recipient"
                  data-testid="address-recipient-input"
                  placeholder="例如：张三"
                  value={form.recipientName}
                  onChange={(event) => updateText("recipientName", event.target.value)}
                />
              </Field>
              <Field label="手机号" htmlFor="address-phone">
                <Input
                  id="address-phone"
                  data-testid="address-phone-input"
                  inputMode="tel"
                  placeholder="例如：13800000000"
                  value={form.phone}
                  onChange={(event) => updateText("phone", event.target.value)}
                />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="省份" htmlFor="address-province">
                <Input
                  id="address-province"
                  data-testid="address-province-input"
                  placeholder="广东省"
                  value={form.province}
                  onChange={(event) => updateText("province", event.target.value)}
                />
              </Field>
              <Field label="城市" htmlFor="address-city">
                <Input
                  id="address-city"
                  data-testid="address-city-input"
                  placeholder="深圳市"
                  value={form.city}
                  onChange={(event) => updateText("city", event.target.value)}
                />
              </Field>
              <Field label="区县" htmlFor="address-district">
                <Input
                  id="address-district"
                  data-testid="address-district-input"
                  placeholder="南山区"
                  value={form.district}
                  onChange={(event) => updateText("district", event.target.value)}
                />
              </Field>
            </div>
            <Field label="详细地址" htmlFor="address-detail">
              <Textarea
                id="address-detail"
                data-testid="address-detail-input"
                placeholder="街道、门牌号、楼栋与房间号"
                value={form.detail}
                onChange={(event) => updateText("detail", event.target.value)}
              />
            </Field>
            <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                data-testid="address-default-checkbox"
                checked={form.isDefault}
                onChange={(event) => updateDefault(event.target.checked)}
                className="size-4 rounded border-input accent-[#3B82F6]"
              />
              设为默认收货地址
            </label>
            {formErrorText === undefined ? null : (
              <Alert tone="error" data-testid="address-error">
                {formErrorText}
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeFormDialog}
                disabled={saveMutation.isPending}
              >
                取消
              </Button>
              <Button
                type="submit"
                data-testid="address-submit-button"
                disabled={saveMutation.isPending}
              >
                {saveMutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.8} />
                    保存中…
                  </>
                ) : editingAddress === undefined ? (
                  "保存地址"
                ) : (
                  "保存修改"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deletingAddress !== undefined}
        onOpenChange={(open) => {
          if (!open) closeDeleteDialog()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除收货地址</DialogTitle>
            <DialogDescription>
              {deletingAddress === undefined
                ? ""
                : `确定删除「${deletingAddress.recipientName} ${deletingAddress.phone}」的收货地址吗？删除后不可恢复。`}
            </DialogDescription>
          </DialogHeader>
          {deleteErrorText === undefined ? null : (
            <Alert tone="error" data-testid="address-error">
              {deleteErrorText}
            </Alert>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={closeDeleteDialog}
              disabled={deleteMutation.isPending}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="address-delete-confirm"
              onClick={confirmDelete}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" strokeWidth={1.8} />
                  删除中…
                </>
              ) : (
                "确认删除"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
