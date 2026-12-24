import { AuthLayout, AuthLoginPanel } from "@fox-mall/web-core"
import { useNavigate } from "@tanstack/react-router"

export const LoginPage = () => {
  const navigate = useNavigate()
  return (
    <AuthLayout variant="operator">
      <AuthLoginPanel
        variant="operator"
        appName="fox-mall 运营端"
        title="平台运营登录"
        description="管理商户入驻审核、费率与政策配置、商品审核、日终对账与数据导出。"
        demoHint={
          <>
            平台管理员：admin@fox.dev / Abcd1234
            <br />
            平台客服：platform-support@foxmall.test / Abcd1234
          </>
        }
        onSuccess={() => {
          void navigate({ to: "/onboarding", replace: true })
        }}
      />
    </AuthLayout>
  )
}
