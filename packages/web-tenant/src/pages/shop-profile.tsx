import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Loader2, Store } from "lucide-react"
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  Field,
  Input,
  LoadingState,
  PageHeader,
  Textarea,
  expectData,
  useSession
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { localizeTenantError } from "@/lib/error-text"
import { formatTimestamp } from "@/lib/time"

interface ShopProfileDraft {
  readonly displayName: string
  readonly logoUrl: string
  readonly announcement: string
}

const shortActorId = (value: string): string =>
  value.length <= 8 ? value : `${value.slice(0, 8)}…`

const isAdminSession = (roles: ReadonlyArray<string> | undefined): boolean =>
  roles !== undefined && roles.includes("merchant_admin")

export const ShopProfilePage = () => {
  const queryClient = useQueryClient()
  const { session } = useSession()
  const isAdmin = isAdminSession(session?.actor.roles)

  const [draft, setDraft] = useState<ShopProfileDraft | undefined>(undefined)
  const [formError, setFormError] = useState<string | undefined>(undefined)
  const [notice, setNotice] = useState<string | undefined>(undefined)

  const profileQuery = useQuery({
    queryKey: ["tenant", "shop-profile"],
    queryFn: async () => expectData(await api.GET("/merchant/shop-profile"))
  })

  const updateMutation = useMutation({
    mutationFn: async (input: ShopProfileDraft) =>
      expectData(
        await api.PUT("/merchant/shop-profile", {
          body: {
            displayName: input.displayName.trim(),
            logoUrl: input.logoUrl.trim().length > 0 ? input.logoUrl.trim() : null,
            announcement: input.announcement.trim().length > 0 ? input.announcement.trim() : null
          }
        })
      ),
    onSuccess: (profile) => {
      queryClient.setQueryData(["tenant", "shop-profile"], profile)
      void queryClient.invalidateQueries({ queryKey: ["tenant", "shop-profile"] })
      setDraft(undefined)
      setFormError(undefined)
      setNotice("店铺资料已保存。")
    }
  })

  const profile = profileQuery.data
  const form: ShopProfileDraft = draft ?? {
    displayName: profile?.displayName ?? "",
    logoUrl: profile?.logoUrl ?? "",
    announcement: profile?.announcement ?? ""
  }

  const setField = (key: keyof ShopProfileDraft, value: string) => {
    setDraft({ ...form, [key]: value })
    setNotice(undefined)
    setFormError(undefined)
    if (updateMutation.isError) updateMutation.reset()
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!isAdmin || updateMutation.isPending) return
    if (form.displayName.trim().length === 0) {
      setFormError("请填写店铺名称。")
      return
    }
    setFormError(undefined)
    setNotice(undefined)
    updateMutation.mutate(form)
  }

  const errorText =
    formError ?? (updateMutation.isError ? localizeTenantError(updateMutation.error) : undefined)

  const previewName = form.displayName.trim().length > 0 ? form.displayName.trim() : "未命名店铺"
  const previewLogo = form.logoUrl.trim()
  const previewInitial = previewName.slice(0, 1)

  return (
    <div data-testid="shop-profile-page" className="flex flex-col gap-5">
      <PageHeader
        title="店铺资料"
        description="设置买家端展示的店铺名称、Logo 与店铺公告。"
      />

      <Alert tone="info">买家端店铺页将使用此处设置的店铺名称、Logo 与公告。</Alert>

      {profileQuery.isPending ? (
        <LoadingState label="正在加载店铺资料…" />
      ) : profileQuery.isError ? (
        <ErrorState
          message={localizeTenantError(profileQuery.error)}
          onRetry={() => void profileQuery.refetch()}
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">基本资料</CardTitle>
              <CardDescription>
                <span title={profile?.updatedBy ?? ""}>
                  最近更新：商户管理员（
                  {profile?.updatedBy === undefined || profile.updatedBy.length === 0
                    ? "-"
                    : shortActorId(profile.updatedBy)}
                  ） · {formatTimestamp(profile?.updatedAtMs ?? Number.NaN)}
                </span>
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-3">
              <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                {!isAdmin ? (
                  <Alert tone="info">仅商户管理员可编辑店铺资料，当前账号为只读。</Alert>
                ) : null}
                <Field label="店铺名称" htmlFor="shop-profile-name">
                  <Input
                    id="shop-profile-name"
                    data-testid="shop-profile-name-input"
                    placeholder="例如：星河优选旗舰店"
                    value={form.displayName}
                    disabled={!isAdmin}
                    onChange={(event) => setField("displayName", event.target.value)}
                  />
                </Field>
                <Field
                  label="店铺 Logo 地址"
                  htmlFor="shop-profile-logo"
                  hint="选填，填写图片 URL；留空则不展示 Logo。"
                >
                  <Input
                    id="shop-profile-logo"
                    data-testid="shop-profile-logo-input"
                    placeholder="https://example.com/logo.png"
                    value={form.logoUrl}
                    disabled={!isAdmin}
                    onChange={(event) => setField("logoUrl", event.target.value)}
                  />
                </Field>
                <Field
                  label="店铺公告"
                  htmlFor="shop-profile-announcement"
                  hint="选填，将展示在买家端店铺页顶部。"
                >
                  <Textarea
                    id="shop-profile-announcement"
                    data-testid="shop-profile-announcement-input"
                    placeholder="例如：本周全场满 199 包邮。"
                    value={form.announcement}
                    disabled={!isAdmin}
                    onChange={(event) => setField("announcement", event.target.value)}
                  />
                </Field>

                {notice === undefined ? null : (
                  <Alert tone="success" data-testid="shop-profile-success">
                    {notice}
                  </Alert>
                )}
                {errorText === undefined ? null : (
                  <Alert tone="error" data-testid="shop-profile-error">
                    {errorText}
                  </Alert>
                )}

                <div className="flex justify-end">
                  <Button
                    type="submit"
                    data-testid="shop-profile-submit"
                    disabled={!isAdmin || updateMutation.isPending}
                  >
                    {updateMutation.isPending ? (
                      <>
                        <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                        保存中…
                      </>
                    ) : (
                      "保存店铺资料"
                    )}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card className="h-fit">
            <CardHeader>
              <CardTitle className="text-base">买家端预览</CardTitle>
              <CardDescription>以下为买家在店铺页看到的效果。</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 pt-3">
              <div className="flex items-center gap-3">
                {previewLogo.length > 0 ? (
                  <img
                    src={previewLogo}
                    alt="店铺 Logo"
                    className="size-12 shrink-0 rounded-lg border border-border object-cover"
                  />
                ) : (
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-lg font-semibold text-primary">
                    {previewInitial}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">{previewName}</p>
                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Store className="size-3.5" strokeWidth={1.7} />
                    店铺主页
                  </p>
                </div>
              </div>
              {form.announcement.trim().length > 0 ? (
                <p className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-xs whitespace-pre-line text-muted-foreground">
                  {form.announcement.trim()}
                </p>
              ) : (
                <p className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
                  暂无店铺公告
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
