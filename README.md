# Nice Books · 每日好书

Nice Books 是独立构建的静态 Astro 项目。公开根路径为 `/nice-books/`，博客首页为 `https://caiyan12.github.io/`。

## 路由

| 页面          | 地址                    |
| ------------- | ----------------------- |
| 今日好书      | `/nice-books/`          |
| 书库          | `/nice-books/archive/`  |
| 书籍详情      | `/nice-books/<id>/`     |
| 书目数据      | `/nice-books/data.json` |
| 错误路径/编号 | 返回独立 404 页面       |

## 本地运行与验证

Windows 安装依赖后可双击 [start.bat](start.bat)，启动后访问本机的 `/nice-books/`。

本项目锁定 pnpm `10.26.2`；Astro、Swup、Tailwind、字体与测试依赖均从迁移快照的锁文件解析，并在 `package.json` 中固定到对应版本。

```powershell
pnpm install --frozen-lockfile
pnpm check
pnpm test:nice-books
pnpm build
pnpm verify:home-payload
pnpm dev -- --port 4321
```

`pnpm build` 会先运行全部 Nice Books 单测，再生成静态页面与 sitemap。构建产物可用 `pnpm preview -- --port 4322` 预览。

业务浏览器 smoke 默认访问 `http://localhost:4321/nice-books/`。对预览服务器运行时，把 `NICE_BOOKS_BASE_URL` 设为完整的页面目录地址：

```powershell
$env:NICE_BOOKS_BASE_URL = 'http://localhost:4322/nice-books/'
pnpm smoke:nice-books
```

构建预览后运行迁移验收。404、设计和几何检查都通过真实浏览器观察页面；报告与截图写到忽略目录 `output/`。

```powershell
pnpm build
# 终端 A：保持预览服务运行
pnpm preview -- --port 4323
```

```powershell
# 终端 B：运行本地预览验收
$env:NICE_BOOKS_BASE_URL = 'http://localhost:4323/nice-books/'
pnpm qa:nice-books-404
pnpm qa:nice-books-design
pnpm qa:nice-books-geometry
pnpm capture:nice-books-baseline
```

`capture:nice-books-baseline` 固定浏览器随机种子 `0x00c0ffee`，记录字体加载结果、页面几何和六张桌面/手机首屏截图；目标结果写入 `output/nice-books-migration/t2/ab/`。迁移前对照基线与本轮验收结果见 [`docs/migration-acceptance.md`](docs/migration-acceptance.md)。

独立项目的审查整改与本地 CSS/字体对照结果见 [`docs/review-acceptance.md`](docs/review-acceptance.md)。

页面就绪、Swup 文档身份、实际字体与错误分类的可复用验收命令为 `pnpm qa:nice-books-browser`，探针回归命令为 `pnpm test:browser-tools`。本地预览、线上运行和 JSON 报告读取方式见 [浏览器验收工具](docs/browser-verification.md)。

开发服务器另用一个终端运行 `pnpm dev -- --port 4324`，然后在验收终端设置 `NICE_BOOKS_BASE_URL='http://localhost:4324/nice-books/'` 并执行 `pnpm qa:nice-books-dev-swup`，检查首页到书库及后退时的文档身份、公共样式和导航高亮。构建预览的 `pnpm smoke:nice-books` 复用同一 Swup 探针。

## 维护约定

- 书目数据的单一来源是 `src/nice-books/data/books.ts`。沿用现有两位数字 ID、字段结构和数据校验；更新书目后运行 `pnpm test:nice-books`。
- `src/nice-books/lib/render.ts` 同时生成服务端页面和客户端重绘的标记；不要在 Astro 页面中再维护第二套书卡 HTML。
- 发布基路径由 `src/config.ts` 的 `siteConfig.basePath` 提供。内部页面、数据请求和公共资源路径使用 `sitePath()`，并与 `astro.config.mjs` 的 `base` 保持一致。
- 书目 `coverUrl` 是书封路径：只写站内本地路径如 `/covers/01.jpg`，不含部署基路径。合法性与地址解析的唯一实现是 `src/nice-books/lib/cover.ts` 的 `isCoverPath()` 与 `resolveCoverUrl()`；后者为呈现补上且只补一次 `/nice-books`，非法输入直接抛错。`books.ts` 的 `assertBooksValid()`、`render.ts` 与单测共用这一判断，不得在别处另写路径规则或自动去前缀。
- 书封模块 `src/nice-books/lib/cover.ts` 是书封路径与同书信息的唯一所有者。程序化书封生成器 `generateCoverSvg()` / `coverShellColor()` 只接收五项同书信息 `CoverIdentity`（`id`、`title`、`author` 字符串数组、`publisher`、`year` 首版年份整数，见 `types.ts`），不再伪造整本 `Book`；`render.ts` 的 `coverIdentityOf(book)` 是 `Book` 到 `CoverIdentity` 的唯一转换点。`cover-art.ts` 只持有可复用的程序化图形和配色，不承担路径、图片载荷或浏览器加载入口。
- 首页初始内容由 `src/pages/index.astro` 写出服务端 SSR。`src/nice-books/lib/home-cards.ts` 把 70 本候选的展示字段、程序化封面图形与初始推荐组写入 `data-nb-home-cards` 的 `gzip-base64` 载荷，浏览器换书池与推荐池直接使用这份载荷，不再静态带入完整书目。构建期编码器在 `home-payload-build.ts`，浏览器用 `DecompressionStream` 解码；解码或字段校验失败时保留 SSR，不启动首页交互。`pnpm verify:home-payload` 以实际 `dist/index.html` 核对首页 HTML 不超过 240 KB、载荷不超过 100 KB 且保留 70 本。
- 首页初始、刷新和首次随机重绘不得请求 `cover.ts`。首次点击“换一换”或图片失败才从 `shared.ts` 动态导入同一 `cover.*.js`；换书只在已加载后重复使用。图片失败仍由全局监听生成原书 SVG。
- 图片书封标记由 `coverImageHTML()` 写出，带共享标记 `data-nb-cover` 与单一结构化载荷 `data-nb-cover-book`（五项 JSON，无版本号）。写出端 `encodeCoverIdentity()` 负责序列化与 HTML 属性转义；读取端 `readCoverIdentity()` 校验五项（`id`/`title`/`publisher` 去空白后非空、`author` 为非空字符串数组、`year` 为 1000–3000 的整数）后直接返回同书信息对象，`coverSvgFromImage()` 据此重建原书程序化书封。载荷缺失或无效时返回 `null`，保持失败图片原样，不猜测、不借用其他书。**不得**重新引入 `data-nb-id`/`title`/`author`/`publisher`/`year` 五属性，或按 ` · ` 拼接再拆分作者的旧接口。
- `src/nice-books/scripts/main.ts` 负责三页共享初始化；页面进入时响应 `astro:page-load`，离页时由共享清理器响应 `astro:before-swap`，保持 Swup 切页、后退和请求/动画清理行为。
- `src/nice-books/styles/books.css` 与 `tailwind.config.cjs` 独立维护 Nice Books 样式。设计 token 和页面约定见 [`docs/nice-books-design.md`](docs/nice-books-design.md)。
- 头像图标由 `public/images/avatar.webp` 提供；思源黑体与 JetBrains Mono 由项目依赖提供。书宋和摘抄手写字体沿用页面中的现有字体服务地址。

迁移验收进度和 T1 证据见 [`docs/migration-acceptance.md`](docs/migration-acceptance.md)。

Pages 发布配置、建仓与首次部署操作见 [docs/pages-deployment.md](docs/pages-deployment.md)；T3 验收记录见 [docs/t3-acceptance.md](docs/t3-acceptance.md)。

首次公开发布与访问证据见 [docs/t4-acceptance.md](docs/t4-acceptance.md)，项目接管入口见 [AGENTS.md](AGENTS.md) 与[项目记忆索引](.codex/memories/index.md)。
