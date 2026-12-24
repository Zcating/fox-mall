import { useState, type FormEvent } from "react"
import { Link } from "@tanstack/react-router"
import { Loader2 } from "lucide-react"
import {
  Alert,
  AuthLayout,
  Button,
  Field,
  Input,
  PageHeader,
  expectData,
  makeIdempotencyKey,
  messageOfError,
  type Application
} from "@fox-mall/web-core"
import { api } from "@/app-services"

interface ApplyFormState {
  readonly companyName: string
  readonly slug: string
  readonly adminEmail: string
  readonly adminName: string
  readonly adminPassword: string
  readonly licenseNo: string
  readonly licenseType: string
}

const INITIAL_FORM: ApplyFormState = {
  companyName: "",
  slug: "",
  adminEmail: "",
  adminName: "",
  adminPassword: "",
  licenseNo: "",
  licenseType: "business"
}

export const ApplyPage = () => {
  const [form, setForm] = useState<ApplyFormState>(INITIAL_FORM)
  const [idempotencyKey] = useState(() => makeIdempotencyKey("apply"))
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [application, setApplication] = useState<Application | undefined>(undefined)

  const setField = (key: keyof ApplyFormState, value: string) => {
    setForm((previous) => ({ ...previous, [key]: value }))
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (application !== undefined) return
    setSubmitting(true)
    setError(undefined)
    try {
      const result = await api.POST("/onboarding/applications", {
        body: {
          companyName: form.companyName.trim(),
          slug: form.slug.trim().toLowerCase(),
          adminEmail: form.adminEmail.trim(),
          adminName: form.adminName.trim(),
          adminPassword: form.adminPassword,
          qualification: {
            licenseNo: form.licenseNo.trim(),
            licenseType: form.licenseType.trim().length > 0 ? form.licenseType.trim() : "business",
            expiresAtMs: null
          },
          idempotencyKey
        }
      })
      setApplication(expectData(result))
    } catch (caught) {
      setError(messageOfError(caught))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout variant="tenant">
      <div className="flex h-full flex-col py-2">
        {application === undefined ? (
          <>
            <PageHeader
              title="商户入驻申请"
              description="填写企业资质与管理员账号；提交后由平台运营审核，通过后即可登录商户端。"
              className="mb-5"
            />
            <form className="flex flex-col gap-4" onSubmit={(event) => void handleSubmit(event)} data-testid="apply-form">
              <Field label="企业名称" htmlFor="apply-company">
                <Input
                  id="apply-company"
                  data-testid="apply-company-input"
                  placeholder="例如：星河优选贸易有限公司"
                  value={form.companyName}
                  onChange={(event) => setField("companyName", event.target.value)}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="店铺标识（slug）" htmlFor="apply-slug" hint="小写字母/数字/连字符，2–31 位，如 star-mart">
                  <Input
                    id="apply-slug"
                    data-testid="apply-slug-input"
                    placeholder="star-mart"
                    value={form.slug}
                    onChange={(event) => setField("slug", event.target.value)}
                  />
                </Field>
                <Field label="执照编号" htmlFor="apply-license-no">
                  <Input
                    id="apply-license-no"
                    data-testid="apply-license-no-input"
                    placeholder="LIC-2026-0001"
                    value={form.licenseNo}
                    onChange={(event) => setField("licenseNo", event.target.value)}
                  />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="执照类型" htmlFor="apply-license-type">
                  <Input
                    id="apply-license-type"
                    data-testid="apply-license-type-input"
                    placeholder="business"
                    value={form.licenseType}
                    onChange={(event) => setField("licenseType", event.target.value)}
                  />
                </Field>
                <Field label="管理员姓名" htmlFor="apply-admin-name">
                  <Input
                    id="apply-admin-name"
                    data-testid="apply-admin-name-input"
                    placeholder="张三"
                    value={form.adminName}
                    onChange={(event) => setField("adminName", event.target.value)}
                  />
                </Field>
              </div>
              <Field label="管理员邮箱" htmlFor="apply-admin-email">
                <Input
                  id="apply-admin-email"
                  type="email"
                  data-testid="apply-admin-email-input"
                  placeholder="admin@example.com"
                  value={form.adminEmail}
                  onChange={(event) => setField("adminEmail", event.target.value)}
                />
              </Field>
              <Field label="管理员密码" htmlFor="apply-admin-password" hint="至少 6 位">
                <Input
                  id="apply-admin-password"
                  type="password"
                  autoComplete="new-password"
                  data-testid="apply-admin-password-input"
                  placeholder="设置登录密码"
                  value={form.adminPassword}
                  onChange={(event) => setField("adminPassword", event.target.value)}
                />
              </Field>

              {error === undefined ? null : (
                <Alert tone="error" data-testid="apply-error">
                  {error}
                </Alert>
              )}

              <Button
                type="submit"
                size="lg"
                className="mt-1 w-full"
                disabled={submitting}
                data-testid="apply-submit-button"
              >
                {submitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                    提交中…
                  </>
                ) : (
                  "提交入驻申请"
                )}
              </Button>
            </form>
          </>
        ) : (
          <div className="flex flex-1 flex-col justify-center gap-4">
            <Alert tone="success" data-testid="apply-success">
              <div className="flex flex-col gap-1">
                <p className="font-medium">入驻申请已提交，等待平台审核。</p>
                <p className="text-xs text-muted-foreground">申请编号：{application.id}</p>
                <p className="text-xs text-muted-foreground">
                  当前状态：{application.status === "pending" ? "待审核" : application.status}
                </p>
              </div>
            </Alert>
            <Button asChild variant="outline" className="w-full">
              <Link to="/login">返回商户登录</Link>
            </Button>
          </div>
        )}
        <p className="mt-auto pt-6 text-center text-xs text-muted-foreground">
          已有账号？<Link to="/login" className="font-medium text-foreground underline underline-offset-4">直接登录</Link>
        </p>
      </div>
    </AuthLayout>
  )
}
