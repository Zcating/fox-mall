# W8 预置账号 + seed upsert 验证证据

本目录记录 W8「预置账号变更（`admin@fox.dev` + 测试账号）+ seed upsert」的原始验证输出。当前账号表见根 `README.md`「演示/测试账号」与 `docs/runbook.md`。

## 凭证约定（所有预置密码均为 `Abcd1234`）

| 用途 / 角色 | 登录入口 | 账号 | 固定 ID | 说明 |
|---|---|---|---|---|
| 平台管理员 `platform_admin` | 运营端 `/login` | `admin@fox.dev` | user `platform-admin-user` / IdP `idp-platform-admin` | 旧 `platform-admin@foxmall.test` / `platform-admin-pass` 已移除 |
| 平台客服 `platform_support` | 运营端 `/login` | `platform-support@foxmall.test` | user `platform-support-user` / IdP `idp-platform-support` | 旧密码 `platform-support-pass` 已失效 |
| 测试消费者 `customer` | 商城 `/login` | `13800000000`（或 `13800000000@foxmall.test`） | user `test-customer-user` / IdP `idp-test-customer` | 租户 `platform` |
| 测试商户管理员 `merchant_admin` | 商户端 `/login` | `13900000000`（或 `13900000000@foxmall.test`） | user `test-merchant-admin-user` / IdP `idp-test-merchant-admin` | 商户 `tenant-test-merchant`（slug `test-merchant`「测试商户」，资质 verified，含 `shop_profiles`） |

## 文件

| 文件 | 内容 |
|---|---|
| `fresh-seed.txt` | 隔离空 PGlite 目录连续两次 `seed`（migrations applied 3 → 0，幂等） |
| `api-login-check.mjs` | API 验证脚本：健康检查、三端首页（可选）、四类账号登录、旧账号/旧密码拒绝、角色/租户/固定 ID、消费者与商户需登录接口、test-merchant 资质与店铺资料 |
| `api-login-check-fresh.txt` | 新库 `bun run dev` 栈上运行 `api-login-check.mjs` 输出（`failures=0`） |
| `ui-login-check.mjs` / `ui-login-check-output.txt` | 真实 Chromium 打开三端 `/login`，确认账号输入框无 `type=email`、placeholder 为「请输入手机号或邮箱」，用 `admin@fox.dev` / `13900000000` / `13800000000` + `Abcd1234` 提交并跳转成功 |
| `dev-stack-run.txt` | `bun run dev`（空 `.data/pglite`，W8 新代码）完整输出（含 seed 日志、三端 Vite、演示账号横幅、API 请求日志） |
| `legacy-upgrade-old-seed.txt` | 隔离空目录先用旧版 seed（`git HEAD:...seed.ts`，旧 admin/support 凭据）→ 新版 seed 两次 → 启动 API → `api-login-check.mjs` 全 PASS（旧用户名/旧密码 401，新账号可用，test-merchant 齐全） |
| `legacy-upgrade-real-data.txt` | 复制主仓旧 `.data/pglite` 快照到隔离目录 → 新版 seed 两次 → API 检查全 PASS（真实旧数据自动升级） |
| `ci-output.txt` | `bun run ci`（typecheck → lint → build:web → test → acceptance，含新增 `seed-accounts` 验收）完整输出，exit 0 |
| `verify-openapi.txt` | `bun run verify:openapi` 输出，exit 0（无 API 变更，未改 `docs/openapi.json` / `schema.d.ts`） |

## 复现

```powershell
# 新库 + dev 栈
Remove-Item -Recurse -Force .data/pglite
$env:PGLITE_DATA_DIR = "$PWD\.data\pglite"
bun run --cwd packages/effect-ts seed
bun run --cwd packages/effect-ts seed
bun run dev   # 另开终端：
$env:CHECK_FRONTENDS = "1"; bun docs/adr/evidence/credentials/api-login-check.mjs
$env:E2E_CHROMIUM_EXECUTABLE = "$env:LOCALAPPDATA\ms-playwright\chromium-1208\chrome-win64\chrome.exe"
bun docs/adr/evidence/credentials/ui-login-check.mjs

# 旧数据升级（隔离临时目录）
git show HEAD:packages/effect-ts/scripts/seed.ts > packages/effect-ts/scripts/seed-old.tmp.ts
# 分别用旧/新 seed 指向同一 PGLITE_DATA_DIR 后启动 API（PORT=8120），再以 API_BASE=http://127.0.0.1:8120 运行 api-login-check.mjs

# 持久回归
bun run ci
```

## 旧证据说明

- `docs/adr/evidence/phase1/` 已由 `bun run acceptance` 重新生成（新增 `seed-accounts.json` / `seed-accounts.txt`），其余脚本输出也已刷新。
- `docs/adr/evidence/closed-loop/` 已由 `bun run e2e:blackbox` 从空数据连续运行两次重新生成（使用新管理员/客服账号），见其 `summary.md` / `README.md` / `dev-stack.txt`。
- `docs/adr/evidence/deploy-local/` 已在 W8 重跑并更新：`default-stack/`（默认 compose 项目 `fox-mall` 复用既有旧卷 `fox-mall_foxmall_pgdata`）与 `empty-volume/`（隔离空卷项目 `fox-mall-deploytest`，高位端口 `18000/18010–18013`，验证后已清理）均含 `deploy.log`、三端经 nginx `/api` 的 23/23 PASS 断言、DB 状态与停止日志；W7 原始输出移至 `default-stack-w7/`、`empty-volume-w7/` 并标注历史归档。
- `docs/adr/evidence/closed-loop-backend/`（W4）、`closed-loop-web/`（W5）、`blackbox/`（W3）为历史归档，原始输出含旧凭据，其 README/summary 顶部已注明「历史归档、非当前凭据」。
