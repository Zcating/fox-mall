import { AuthLayout, AuthLoginPanel } from "@fox-mall/web-core"
import { Link, useNavigate } from "@tanstack/react-router"

export const LoginPage = () => {
  const navigate = useNavigate()
  return (
    <AuthLayout variant="tenant">
      <AuthLoginPanel
        variant="tenant"
        appName="fox-mall 商户端"
        title="商户登录"
        description="管理商品、库存、订单履约与退款。新商户请先提交入驻申请。"
        demoHint="测试商户管理员：13900000000 / Abcd1234（商户 test-merchant，密码 Abcd1234）；也可使用入驻申请时填写的管理员邮箱与密码登录，账号在平台审核通过后自动开通。"
        footer={
          <p className="text-muted-foreground">
            还没有商户账号？
            <Link to="/apply" className="font-medium text-foreground underline underline-offset-4">
              提交入驻申请
            </Link>
          </p>
        }
        onSuccess={() => {
          void navigate({ to: "/dashboard", replace: true })
        }}
      />
    </AuthLayout>
  )
}
