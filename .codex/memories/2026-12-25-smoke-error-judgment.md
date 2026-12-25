# 2026-12-25 Smoke 错误判定统一

- 工作区基于 `6bc28a0b578de1e5d5111ccea6efe53d96270008`。`scripts/lib/browser-proof.mjs` 的 `observeErrors` 深化为 smoke 与严格旅程共用的浏览器错误判定：多页面幂等汇入、调用方声明精确 HTTP 例外与外部请求失败分类，`judge()` 给出结构化终局结论，`snapshot()` 保留原始证据。
- `scripts/nice-books-smoke.mjs` 移除 922 行的提前自判与宽口径 console 噪声过滤，预期例外为 `/99/` 的 document/fetch 404，最终判据在 `finally` 登记，中断也核对。jsDelivr 请求失败仍单列 `externalFailures`、不计 FAIL。
- 本地验证：探针回归 12/12；构建预览正常 smoke 69/69、严格浏览器验收 8/8；临时故障注入在首页与 404 之后均使 smoke 非零退出，旅程末尾抛错时 `finally` 仍输出浏览器错误 FAIL 与 `stopped early`。类型检查、构建（业务单测 52/52）和 Pages 产物校验通过。
- 验证条件与结果见 [浏览器验收工具](../../docs/browser-verification.md#2026-12-25-smoke-错误判定统一)。本轮未纳入 `retryPage` 观察，也未改动 404、dev-swup、design、geometry QA。
