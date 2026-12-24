# e6-event-delivery

独立 Bun 包：对比「直接调用 provider」与「Transactional Outbox + `FOR UPDATE SKIP LOCKED` dispatcher」的事件投递实验。

- 环境前置、安装、一键重跑、输出文件说明：见 `../../docs/adr/evidence/e6-event-delivery/README.md`。
- 实验结论：见 `../../docs/adr/0007-event-delivery.md`。
- 一键重跑：在本目录执行 `bun install --frozen-lockfile && bun run bench`；测试 `bun run test`；类型检查 `bun run typecheck`。
- 不要提交 `node_modules`（根 `.gitignore` 已忽略 `experiments/**/node_modules`）；`bun.lock` 保留用于复现。
