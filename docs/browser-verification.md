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

smoke 的浏览器错误由 `observeErrors` 从旅程开始一直采集到结束：预期例外是 `/99/` 的 document 与 fetch 404，其余 console 错误、pageerror、HTTP ≥400 和请求失败均使最终判据失败；主机名为 `jsdelivr.net` 或其子域的请求失败由调用方声明为外部失败，单列计数、不计 FAIL。最终判据在 `finally` 统一登记，正常完成、断言失败或步骤中断都会核对；中断时保留 `stopped early` 汇总并列出已收集到的浏览器错误。书库重试回归另行创建的页面不在这个共享判定内：只在各自场景中收集 `pageerror` 与地址写入，并单独断言预期中止的请求。

## 可复用接口

- `waitForPage(page, { url, selector, text, timeout })` 在一次同步快照中等待页面就绪：当前地址等于规范化后的完整目标地址（含查询与片段）、选择器恰好命中一个可见且有实际尺寸的节点，提供 `text` 时该节点的 `textContent.trim()` 精确匹配。`url` 接受绝对或相对字符串；`timeout` 是整个联合等待的统一预算。供直接加载或刷新后的检查使用；详情使用 `article h1` 与目标书名，避免把书库的共享标题节点当作详情完成。
- `proveSwupNavigation(page, { action, url, selector, text, timeout })` 等待 `window.swup.hooks.on` 就绪后执行操作，将新的 `visit:end` 目标与预期 URL 匹配，包含查询参数和片段。目标页面条件复用与 `waitForPage` 相同的就绪快照判据；Swup 导航证据独立确认访问完成、仍是同一文档（UUID 与 `performance.timeOrigin` 不变）且操作期间新增 document 请求为零，失败或中止的请求同样计入。返回该次前后快照，报告同时保留请求和响应记录。
- `observeErrors(pages, options)` 是 smoke 与严格旅程共用的浏览器错误判定 module。`pages` 可为单页或页面数组，返回 `{ observe(page), snapshot(), judge() }`：`observe(page)` 把旅程中后来创建的页面（如 reduced-motion 页）幂等并入同一次判定；`snapshot()` 返回原始证据 `http`、`consoleErrors`、`pageErrors`、`requestFailures` 与 `ok`；`judge()` 返回 `{ ok, failures, externalFailures, report }`，可重复调用且结果稳定。`options.expectedHttpErrors` 以完整 URL、状态码与资源类型精确匹配例外，每项对应一个 HTTP 响应；只有同 URL 已记录预期响应且文本符合该状态的 Chromium 资源错误才归入预期 console。`options.classifyRequestFailure({ url, error })` 可把调用方声明的外部请求失败归入 `externalFailures`（返回类别字符串即放行，返回 `null` 或 `undefined` 算失败），与同 URL 的 `Failed to load resource: net::ERR_…` console 资源错误一并放行；模块本身不内置域名策略。脚本异常、其余 HTTP ≥400、console 错误和请求失败都使 `judge().ok` 为 false。旧调用 `observeErrors(page, expectedHttpErrors)` 仍兼容。当前严格旅程的例外仅为 `/99/` 的 document/fetch 404；smoke 另把主机名为 `jsdelivr.net` 或其子域的请求失败声明为 `external`，单列计数、不计 FAIL。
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

## 2026-12-25 Smoke 错误判定统一

基线提交 `6bc28a0b578de1e5d5111ccea6efe53d96270008`，Node.js 26.13.1、pnpm 10.26.2、Playwright 1.62.1 的 headless Chromium。本轮在 `browser-proof.mjs` 深化 `observeErrors`，smoke 移除提前自判与宽口径噪声过滤，严格旅程共用同一 `judge()` 终局结论。

- [x] `pnpm test:browser-tools` 为 12/12。新增四个受控用例：预期 404 之前与之后注入同类错误都失败、预期 404 后判定仍保持打开且重复调用结果稳定、多页面幂等汇入同一次判定、调用方声明为外部的请求失败及其 `net::ERR_…` console 资源错误不计 FAIL 而其他请求失败仍失败。
- [x] `pnpm build` 退出码 0，包含业务单测 52/52，生成 73 个页面，保留既有 `INEFFECTIVE_DYNAMIC_IMPORT` 提示。`pnpm check` 为 0 errors、0 warnings、219 hints。`pnpm verify:pages-artifact` 通过：72 个业务页面、70 个书籍路由、72 个 sitemap URL、1476 个同源 URL 引用、107 个 CSS 引用。
- [x] 构建预览 `http://127.0.0.1:4323/nice-books/`：`smoke:nice-books` 正常旅程 69/69，退出码 0，最终判据「全程无浏览器错误」通过，外部 CDN 失败 0 项；`qa:nice-books-browser` 8/8，报告为 `output/nice-books-browser/2026-12-25T11-58-07.211Z/report.json`，其中 4 条 HTTP 404（两次 document、两次 fetch）与 4 条 console 资源错误均标为预期，pageErrors 与 requestFailures 均为 0。
- [x] 临时故障注入副本（仅本机验证，未写入仓库）：在首页注入 `console.error` 后 smoke 为 68/69、退出码 1；在 `/99/` 404 之后注入同类错误为 68/69、退出码 1；在旅程末尾注入错误并抛出异常，`finally` 仍登记「全程无浏览器错误」FAIL，输出 68/69 checks passed (stopped early)、退出码 1。两次正常走完的注入旅程都只由 `finally` 的终局判据失败一次。另用临时路由中止验证外部字体策略：`cdn.jsdelivr.net` 的失败计入外部 CDN 失败 1 项且 smoke 69/69、退出码 0；localhost 路径含 `jsdelivr` 字样的失败不计外部，最终判据失败、68/69、退出码 1。

## 2026-12-25 书库初始化尝试与重试

基线提交 `5eec35c1352ea3ff1f6ea539e3025ea6a9e9f4d1`，Node.js 26.13.1、pnpm 10.26.2、Playwright 1.62.1 的 headless Chromium，本地构建预览 `http://127.0.0.1:4323/nice-books/`。本轮把每次进入书库或点击重试视为独立的初始化尝试：失败与 Swup 离页调用同一个幂等释放步骤，释放该尝试的监听、请求、计时器、动画与守卫；失败态隐藏 `#nb-archive-controls` 的搜索与视图控件，清除半成品书卡、标签与结果行，只保留错误与重试入口。重试只从当前地址读取 `q`、`tag` 并覆盖输入框残留，不继承旧尝试状态。

- [x] `pnpm smoke:nice-books` 为 88/88，退出码 0；全程无浏览器错误，外部 CDN 失败 0 项。测试内只在浏览器原型上注入书库网格首次或前两次非空 `innerHTML` 写入故障（写入后抛错），生产代码没有测试开关。地址写入计数只在显式动作窗口开启，避免把 Swup 稳定页面时的同址 `replaceState` 误算为用户搜索。
- [x] 单次故障：失败后 `thrown=1`、书卡 0、结果行为空、搜索与视图控件不可见；重试恢复 12 本并还原控件；直接赋值输入框并单击搜索后仅 1 次 `history.replaceState`，地址为 `/nice-books/archive/?q=%E9%B2%81%E8%BF%85`，结果行含「符合条件 1 本」，1 张书卡，无页面异常。
- [x] 连续两次故障：两次失败均清除半成品、隐藏控件并保留错误入口；第三次恢复 12 本且错误隐藏、控件还原。随后 `fill` 触发的输入防抖只写 1 次地址（`q=鲁迅`），直接赋值后按回车也只写 1 次地址（`q=魔幻`），结果正确且无页面异常。
- [x] 带筛选地址 `?tag=文学&q=马尔克斯`：失败后在隐藏输入框写入「鲁迅」并派发 `input` 事件、等待 300ms，地址写入 0 次且参数保持原值、控件不可见；重试后输入框恢复「马尔克斯」，选中标签「文学」，结果行含「符合条件 2 本」，显示 2 张书卡、控件还原，无页面异常。
- [x] 失败后直接经 Swup 离页：旧输入框与搜索按钮已脱离文档，对旧引用派发搜索后地址写入 0 次，地址仍为首页，无页面异常；重新经 Swup 进入书库后恢复 12 本、控件还原、无错误入口、守卫存在，随后一次搜索只写 1 次地址。
- [x] 失败后点击重试、第二次数据请求尚未完成：请求进行中错误入口隐藏、书卡 0、控件保持隐藏、无地址写入；经 Swup 离页时该请求以 `net::ERR_ABORTED` 失败，旧错误保持隐藏，对旧引用派发搜索写入 0 次；重新进入恢复 12 本、控件还原，随后一次搜索只写 1 次地址，无页面异常。
- [x] 原有 smoke 的首次 `data.json` 503 后重试恢复 12 本检查继续通过；`pnpm qa:nice-books-design` 为 67/67、退出码 0，包含「书库重试后恢复数据且解除错误状态」（`count=12`）、Swup 中断后计时/动画清理与页面运行期间无未预期错误。
- [x] `pnpm test:browser-tools` 为 12/12；`pnpm test:nice-books` 为 52/52。`pnpm check` 为 0 errors、0 warnings、219 hints。`pnpm build` 退出码 0，生成 73 页。`pnpm verify:pages-artifact` 通过：72 个业务页面、70 个书籍路由、72 个 sitemap URL、1476 个同源 URL 引用、107 个 CSS 引用。
- [x] `pnpm qa:nice-books-browser` 在构建预览 8 项全部 PASS，报告为 `output/nice-books-browser/2026-12-25T12-49-22.744Z/report.json`；真实 404、往返和浏览器错误判定继续通过。

## 2026-12-25 页面就绪快照统一

基线提交 `9c6c72ca310875419fd2c019dc1d7d9e341a46f2`，Node.js 26.13.1、pnpm 10.26.2、Playwright 1.62.1 的 headless Chromium。`scripts/lib/browser-proof.mjs` 以私有浏览器侧助手 `__niceBooksReadinessSnapshot` 维护唯一判据：`waitForPage` 在单个受 `timeout` 约束的浏览器侧等待中按需安装助手并检查完整 URL、选择器唯一命中、可见且有实际尺寸、可选精确文字，新文档会自动重装；`proveSwupNavigation` 幂等安装后，在目标访问完成且文档身份未变时调用同一助手，仍独立核对整页 document 请求。两个入口都只接受字符串 `url`。仅修改验收探针、回归和文档，不改生产页面。

- [x] 先红后绿：旧 `waitForPage` 在新增“目标文字到达同时改错地址、隐藏标题、复制标题”三例时，`pnpm test:browser-tools` 为 12/15、退出码 1，三例均报 `Missing expected rejection`；改用联合快照后转绿。
- [x] 最终 `pnpm test:browser-tools` 为 34/34、退出码 0。两种入口都验证：正常延迟写入预期文字通过；文字到达同时改错地址、隐藏或复制节点被拒绝；无预期文字时唯一可见且有尺寸的节点通过；`hidden` 属性、计算样式 `visibility:hidden`、重复匹配（含一个可见加一个隐藏重复）、零宽与零高节点被拒绝。相对地址按当前页面解析，查询与片段必须精确匹配；实际文字仅 `trim()` 后精确匹配，子串不通过；`url` 非字符串（正则或函数）在两种入口都直接拒绝。
- [x] 等待期间发生整页导航到已就绪目标时，`waitForPage` 在新文档重新安装私有助手并正常通过，不出现助手缺失异常；主线程忙 500ms 时 `timeout:100` 的等待在预算内以超时拒绝，安装与等待共用同一预算。
- [x] Swup 证据回归继续通过：其他路由完成、目标访问完成时改址/隐藏/重复、整页重载替换文档、请求失败或新增 document 请求均按原语义处理；`observeErrors` 与字体采样的原有 12 项回归全部保留。
- [x] 构建预览 `http://127.0.0.1:4323/nice-books/`：`pnpm qa:nice-books-browser` 8 项全部 PASS，报告为 `output/nice-books-browser/2026-12-25T13-15-26.922Z/report.json`；直达与刷新首页、书库、详情和 404 通过新 `waitForPage`，相关详情、后退、404 返回与错误判定继续通过。
- [x] `pnpm smoke:nice-books` 为 88/88、退出码 0；全程无浏览器错误，外部 CDN 失败 0 项，既有 Swup 切页、后退、首次进入书库及书库重试边界旅程继续通过。
- [x] `pnpm check` 为 0 errors、0 warnings、219 hints。`pnpm build` 退出码 0，包含业务单测 52/52，生成 73 页。`pnpm verify:pages-artifact` 通过：72 个业务页面、70 个书籍路由、72 个 sitemap URL、1476 个同源 URL 引用、107 个 CSS 引用。

## 2026-12-26 设计 QA 书封兜底夹具随契约更新

## 2026-12-26 书封生成器独立懒加载

## 2026-12-26 首页初始加载不取书封生成器

首页初始加载和刷新由真实浏览器网络记录验证，要求 `cover.*.js` 请求数为零；首次点击“换一换”后要求该模块只请求一次，推荐组在首次主书换书后不重复请求。Smoke 使用本地构建预览中的 `dist/_astro/cover.*.js` 文件名核对请求，严格浏览器报告写入 `coverRequests`。该阶段当时的 10/10 结果属于 `848087d` 的完整字符串载荷实现，已被下方 2026-12-26 的 gzip 验收取代。服务端卡片载荷与浏览器输出必须通过 `home-cards.test.ts` 与现有渲染单测；首页客户端不得引入完整 `books.ts` 或 `cover.ts`。

`INEFFECTIVE_DYNAMIC_IMPORT` 的既有提示来自含 SVG 生成器的 `lib/cover.ts` 被 `data/books.ts` 与 `lib/render.ts` 静态引入。书封路径规则现由 `lib/cover-path.ts` 单独持有；`render.ts` 的客户端书卡构造器通过 `CoverHTML` 接收书封构造函数，`scripts/shared.ts#loadCoverHTML()` 在首次客户端书卡重绘时导入 `lib/cover.ts`。服务端页面显式传入书封构造函数。

构建验收须同时确认：`pnpm build` 不再输出该提示；`dist/_astro` 存在独立 `cover.*.js`；`main.*.js` 不含 `data-nb-cover-book`、SVG 构图函数或封面生成器。浏览器网络验收须确认首页首屏不请求该 chunk，首页换书/推荐组替换后才请求；书库重绘时才请求；图片资源失败后仍生成原书 SVG。网络观察不替代 PNG 兜底、设计 QA、严格浏览器验收及 artifact 校验。

工单 #5 把图片书封的内部载荷从五个 `data-nb-*` 属性收敛为单个 `data-nb-cover-book`（五项 JSON：`id`、`title`、`author` 字符串数组、`publisher`、`year` 整数），并移除了旧五属性的读取。

`scripts/nice-books-design-qa.mjs` 的「真实渲染器生成的图片书封失败后替换为原书 SVG」一组，会在详情页用 `evaluate` **按 `coverImageHTML()` 的输出形状手写夹具**（`src`、`alt`、`width`/`height`、`loading`/`decoding`、`class`、`data-nb-cover`、`data-nb-cover-book`），再由页面现有的全局错误监听完成同书兜底。这个夹具**不是**真实渲染器写出的标记：脚本没有调用 `coverImageHTML()`，五项载荷由 `JSON.stringify` 在脚本里手写。

## 2026-12-26 首页 gzip 载荷与失效回退

`home-cards.ts` 以 `data-nb-home-cards`、`data-encoding="gzip-base64"` 保存 70 本展示字段与程序化封面，首页换书池直接取用同一份载荷。Node 构建编码器只在 `home-payload-build.ts` 引入 `node:zlib`；浏览器 `shared.ts` 用 `DecompressionStream("gzip")`。解码、JSON 或字段校验失败时返回 `null`，`home.ts` 不设置初始化守卫，服务端 Hero 与六张推荐卡继续显示。

本地最终构建产物 `dist/index.html` 为 60562 bytes，压缩载荷 20684 bytes；`pnpm verify:home-payload` 读取实际产物，门槛为首页 HTML ≤ 240 KB、载荷 ≤ 100 KB、候选恰为 70 本且 ID 去重。`home-cards.test.ts` 对全部 70 本逐本比较服务器生成的 Hero 与推荐卡，覆盖短标题竖排。Smoke 为 95/95：首页直达、刷新及首轮随机重绘请求 `cover.*.js` 为 0，首次换书 1 次，随后换组 0 次；`pnpm qa:nice-books-browser` 为 11/11，包含通过 Playwright 改写文档载荷的损坏 gzip 检查，结果保留《百年孤独》与六张推荐卡，`data-nb-init` 不存在，且生成器请求为 0。当前报告位于 `output/nice-books-browser/2026-12-26T10-00-50.482Z/report.json`。

该次设计 QA 为 71/71，覆盖真实数据图片失败后的原书 SVG 恢复；几何 QA 1507/1507、404 QA 25/25、浏览器工具 34/34，Pages artifact 通过。构建日志未出现 `INEFFECTIVE_DYNAMIC_IMPORT`，`main.*.js` 不含 `data-nb-cover-book`。以上是本地构建预览验收，生产 Pages 须在后续部署后另行关联 SHA 与运行。

之所以无法由真实渲染器的输出形状自然得到：详情页由服务端按 `books.ts` 直接写出程序化 SVG，不读 `data.json`，因此拦截 `data.json` 的 `coverUrl` 只影响书库页；详情页的后台脚本也不会挂到该路由上，无法在详情页原生渲染图片书封。所以夹具只在详情页手工注入，用于验证「页面现有全局监听 + 书封模块」这条兜底链路本身。

其注释此前自称「复刻真实渲染器写出的图片书封」，且仍在手写旧五属性，与规格 #1「设计 QA 不得手工拼同书信息」相悖。本次只更新这一处夹具：改为写出单个 `data-nb-cover-book`，值由 `JSON.stringify` 生成同构五项；**未改动任何断言**。

维护该夹具时须保持两点：载荷字段名与值必须与 `coverImageHTML()` 的实际输出同构；断言（替换后可见、`role="img"`、`aria-label` 为《书名》封面、文本含全部作者）不得为让测试变绿而放松。

- [x] 构建预览 `http://127.0.0.1:4323/nice-books/`：`pnpm qa:nice-books-design` 为 71 PASS / 0 FAIL、退出码 0，其中「数据拦截后真实渲染器生成图片书封并触发失败替换」「替换后的同书 SVG 可见可读」「替换后的 SVG 可访问名称含原书书名」「替换后的 SVG 保留完整多作者列表」全部 PASS。
- [x] `pnpm smoke:nice-books` 为 91/91；`pnpm test:nice-books` 为 80/80；`pnpm check` 为 0 errors、0 warnings、3 hints；`pnpm build` 退出码 0，生成 73 页。
- [x] 修正前同一套件为 67 PASS / 4 FAIL，失败项即上述四条；同一基线（`d95bdb8`）在同一 worktree 为 71/0，确认差异来自夹具落后于新契约而非断言缺陷。
