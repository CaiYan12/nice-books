# 浏览器验收工具

`scripts/lib/browser-proof.mjs` 从 T5、T7 的实际探针提取页面就绪、Swup 文档身份、精确 HTTP 错误分类和实际渲染字体采样。原始验收结果及其测量条件见 [T5 记录](t5-acceptance.md)。

## 运行

先构建并启动 README 中的本地预览服务，再运行下列命令。

```powershell
$env:NICE_BOOKS_BASE_URL = 'http://localhost:4323/nice-books/'
pnpm qa:nice-books-browser
```

对线上验收时，将 `NICE_BOOKS_BASE_URL` 设为 `https://caiyan12.github.io/nice-books/`。地址使用完整目录且以 `/` 结尾。脚本使用 headless Chromium，报告保存在 `output/nice-books-browser/<时间戳>/report.json`，包含浏览器版本、请求地址、开始结束时间、各项结果、字体样本和导航证据。失败返回非零退出码，先查看报告中的 `error` 和 `errors`。

旅程直接访问并刷新首页、书库和 `/01/`，验证同架详情切换与后退、真实 `/99/` 的 404 和两个返回入口。页面与交互检查通过后检查整段浏览器错误。

## dev 与 smoke 的 Swup 验收

| 命令 | 共用探针覆盖的旅程 | 旅程内的业务断言 |
| --- | --- | --- |
| `pnpm qa:nice-books-dev-swup` | 首页点击进书库、后退到首页 | 首页 HTTP 200、书库数据、公共与书库样式、导航高亮和浏览器错误。每段通过时输出前后文档快照。 |
| `pnpm smoke:nice-books` | 书库打开详情、详情导航到书库、后退回原详情、首次从首页进入书库、筛选后打开详情、后退回书库 | 详情用被点击书卡的链接与书名确认，书库加载、查询和恢复行为单独断言。首页换组中途离页仍使用该旅程的时序与状态检查。Swup 步骤失败时输出步骤名、原始错误和已执行检查的汇总，再以非零状态退出。 |

筛选后进入详情再后退时，当前实际行为是返回无查询参数的书库，恢复默认 12 本。搜索输入和数据重绘的等待由 smoke 管理。

## 可复用接口

- `waitForPage(page, { url, selector, text, timeout })` 依次等待目标 URL、可见节点和调用方提供的精确文本，供直接加载或刷新后的检查使用。详情使用 `article h1` 与目标书名，避免把书库的共享标题节点当作详情完成。
- `proveSwupNavigation(page, { action, url, selector, text, timeout })` 等待 `window.swup.hooks.on` 就绪后执行操作，将新的 `visit:end` 目标与预期 URL 匹配，包含查询参数和片段。随后在同一浏览器检查中确认地址仍匹配、CSS 选择器唯一命中可见节点、文本符合调用方预期，并返回该次前后快照。文档 UUID 或 `performance.timeOrigin` 变化时直接报告相应错误。操作期间新增 document 请求必须为零，失败或中止的请求同样计入。报告同时保留请求和响应记录。
- `observeErrors(page, expectedHttpErrors)` 采集 HTTP、console、pageerror 和请求失败。调用方提供完整 URL、状态码与资源类型的精确例外，每项对应一个 HTTP 响应。只有同 URL 已记录预期响应且文本符合该状态的 Chromium 资源错误才归入预期 console。脚本异常和网络失败均使 `snapshot().ok` 为 false。当前命令的例外仅为 `/99/` 的 document/fetch 404。
- `readRenderedFonts(page, selector, timeout)` 要求唯一、可见且含文本的节点，通过 Chromium CDP `CSS.getPlatformFontsForNode` 取得实际绘制字体、custom 标记和 glyph 数。报告保留浏览器给出的 family 名称与本机字体命中结果。跨平台复验使用同一文本采样节点。

调用方式沿用项目已安装的 Playwright library。页面等待依据见 [Playwright 1.62.1 API](https://github.com/microsoft/playwright/blob/v1.62.1/docs/src/api/class-page.md)。

## 工具回归检查

```powershell
pnpm test:browser-tools
```

该命令启动本地受控 HTTP 页面和 headless Chromium，覆盖 URL 先变化但旧标题仍在、Swup 延迟就绪、整页导航、其他路由的完成事件、完成时地址变化、标题隐藏或重复，以及不同 query/状态/资源类型的 HTTP 错误、脚本错误、断连请求和字体节点检查。受控页面提供最小 hook fixture 来测试探针判据，真实 Swup 行为通过前面的项目旅程验收。

构建仍按 README 执行 `pnpm check`、`pnpm build` 和 `pnpm verify:pages-artifact`。浏览器工具回归为手动命令，验证范围随工具修改选择。

## 2026-12-02 统一 Swup 验收

基线提交为 `b6025729b68a1b6d228f9c021668aa77b51d3818`。以下结果来自本地工作区，使用 Node.js 26.13.1、pnpm 10.26.2 和 headless Chromium 151.0.7922.34。

- [x] 探针回归 `4/4`。加严的整页导航断言在旧探针上因等待超时而失败，探针调整后明确识别文档替换并通过。
- [x] 实际 dev 往返 `6/6`。两个导航步骤沿用同一 UUID 和 `timeOrigin`，`visit:end` 计数各增 1，两个步骤的 document 请求数均为 0。
- [x] 强制整页导航对照。为 dev 验收脚本的基线和工作区版本在浏览器注入相同的捕获监听，阻止书库点击传播给 Swup，同时保留链接默认导航。两版均观察到 1 个真实书库 document 请求，基线退出码为 0，工作区版本报告 `Swup navigation replaced the document` 并以 1 退出。注入只在本地实验浏览器中生效。
- [x] 构建预览 `smoke:nice-books` 为 `70/70`，`qa:nice-books-browser` 为 `8/8`。后者的 JSON 额外记录同架详情与后退的导航证据。
- [x] `pnpm check` 为 0 errors、0 warnings、167 hints。`pnpm build` 含 52/52 业务单测并生成 73 页，保留 `INEFFECTIVE_DYNAMIC_IMPORT` 提示。`pnpm verify:pages-artifact` 校验 72 个业务页面与 70 个书籍路由。

本机日志位于 `output/swup-proof-2026-12-02/`。构建预览验收 JSON 位于 `output/nice-books-browser/2026-12-02T05-16-37.624Z/report.json`。

### 审查修复复验

同日新增四个反例，覆盖其他路由完成、目标完成时地址变化、标题隐藏和标题重复。修复前均出现 `Missing expected rejection`。修复后探针回归 8/8，开发环境往返 6/6，构建预览 smoke 70/70，严格浏览器验收 8/8。该轮 smoke 单列 2 次外部 jsDelivr 字体请求失败。类型检查、构建（52/52 业务单测）和 Pages 产物校验均通过。

在构建预览中强制书库书卡触发整页导航，smoke 记录具名 `FAIL` 与文档替换错误，输出 `62/63 checks passed (stopped early)` 后以 1 退出。详细日志位于 `output/swup-proof-review-fix-2026-12-02/`。严格浏览器验收 JSON 位于 `output/nice-books-browser/2026-12-02T05-32-20.696Z/report.json`。

## 2026-11-14 验证记录

Windows 11、Node.js 24.18.0、headless Chromium 151.0.7922.34 上，`test:browser-tools` 4/4 通过。受控错误包括精确标题不匹配、document UUID 被改变、整页导航、无响应的 document 请求、不同 query/状态/资源类型的 HTTP 错误、脚本异常、断连请求与无效字体节点。

`pnpm check` 结果为 0 errors、0 warnings，另有 167 hints；检查范围包含本机 `output/` 中保留的历史探针和解包产物。`pnpm build` 中的业务单测 52/52 通过，生成 73 个页面，保留既有 `INEFFECTIVE_DYNAMIC_IMPORT` 提示。`pnpm verify:pages-artifact` 通过，包含 72 个业务页面和 70 个书籍路由。

`qa:nice-books-browser` 在本地构建预览 `http://127.0.0.1:4335/nice-books/` 和真实线上各 8/8 通过。线上实际字体样本分别为标题 `FZShuSong-Z01S`、出版社 `Noto Sans SC Thin`、摘抄 `平方时光体` 与 `KaiTi`，结果适用于本次 Windows 浏览器。

首次本地执行因 `.nb-excerpt-card p` 匹配两个摘抄节点而失败。调用方现明确选择第一张摘抄卡的段落，保留工具对唯一采样节点的要求。最终预览 JSON 为 `output/nice-books-browser/2026-11-14T02-41-39.816Z/report.json`，线上 JSON 为 `output/nice-books-browser/2026-11-14T02-41-43.990Z/report.json`。类型检查、构建、产物及工具回归日志保存在 `output/retro-2026-11-14/`。

复核时发现仅统计 document 响应会漏记失败请求，现同时采集请求和响应并以请求数断言。将该断言故意改回响应计数的独立副本会使断连场景出现 `Missing expected rejection`，变异日志为 `output/retro-2026-11-14/mutation.log`。源码维持请求计数，工具回归及本地、线上旅程均已复验通过。字体回归还验证重复 selector 会被 strict locator 拒绝。
