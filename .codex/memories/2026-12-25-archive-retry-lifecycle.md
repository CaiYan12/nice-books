# 2026-12-25 书库初始化尝试与重试

- 工作区基于 `5eec35c1352ea3ff1f6ea539e3025ea6a9e9f4d1`。`src/nice-books/scripts/archive.ts` 将每次进入书库或重试作为独立初始化尝试：每次持有唯一 `nbInit` 令牌、AbortController 与资源；失败与 Swup 离页调用同一幂等释放步骤，旧尝试迟到回调不能清理新尝试。
- 初始化失败时隐藏搜索与视图控件，清除半成品书卡、标签与结果行，仅保留错误与重试入口；重试是手动发起的新尝试，不新增加载态或自动重试。新尝试只按当前地址 `?q=`、`?tag=` 恢复筛选并覆盖输入残留。已确认用语见 [GLOSSARY.md](../../GLOSSARY.md)，交互约定见 [设计文档](../../docs/nice-books-design.md)。
- 本地构建预览 `http://127.0.0.1:4323/nice-books/` 验证：smoke 88/88，含测试内首次/前两次网格绘制故障、失败态隐藏控件与重试还原、按钮/输入防抖/回车各只写一次 `history.replaceState`、连续失败、URL 恢复、失败离页与重试中离页（`net::ERR_ABORTED`）后重进；全程无浏览器错误。严格浏览器验收 8 项全部通过，设计 QA 67/67（含书库重试恢复 12 本）。
- `pnpm test:browser-tools` 12/12、`pnpm test:nice-books` 52/52；`pnpm check` 0 errors/0 warnings/219 hints；`pnpm build` 退出码 0、生成 73 页；`pnpm verify:pages-artifact` 通过。详细证据见 [浏览器验收工具](../../docs/browser-verification.md#2026-12-25-书库初始化尝试与重试)。