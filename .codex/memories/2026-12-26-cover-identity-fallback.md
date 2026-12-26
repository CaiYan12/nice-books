# 书封模块统一同书信息与同书兜底（#5）

日期：2026-12-26。工单：#5（父规格 #1）。分支 `ticket/5-cover-identity`，基于集成分支 `feature/cover-fallback-integration` 的 `4f455b0`。

## 已落地

- 新增窄类型 `CoverIdentity`（`id`、`title`、`author` 字符串数组、`publisher`、`year` 首版年份整数，`src/nice-books/types.ts`）。`generateCoverSvg()` / `coverShellColor()` 改为只接收它，不再伪造整本 `Book`。
- `render.ts` 新增 `coverIdentityOf(book)`，是 `Book` 到 `CoverIdentity` 的唯一转换点；`coverHTML()` 只保留 Book3D 外壳，图片书封与程序化书封的内部内容都交给 `lib/cover.ts`。
- `lib/cover.ts` 取得书封内部所有权：`coverImageHTML()` 写出 `data-nb-cover` + 单一载荷 `data-nb-cover-book`；`encodeCoverIdentity()` 序列化并转义；`readCoverIdentity()` 校验五项；`coverSvgFromImage()` 据此重建同书 SVG，无效载荷返回 `null`。
- `scripts/shared.ts` 的错误监听只识别 `data-nb-cover`，首次图片失败才惰性 `import("../lib/cover")`，不读同书字段、不拼生成参数。
- 已移除旧接口与无兼容层：`coverFromParts(id,title,authorLine,publisher,year)` 与旧五属性 `data-nb-id/title/author/publisher/year` 的读写。

## 一处测试夹具修正（经协调方授权）

`scripts/nice-books-design-qa.mjs` 的兜底夹具原先手写旧五属性（`data-nb-id/title/author/publisher/year`），而真实渲染器已改为写出 `data-nb-cover-book`。该夹具注释自称“复刻真实渲染器写出的图片书封”，继续手写旧五属性与规格 #1「设计 QA 不得手工拼同书信息」冲突，故只修这一处夹具：改为单个 `data-nb-cover-book`，值由 `JSON.stringify` 生成五项（作者保持数组、年份为整数）。**未改动任何断言**，全部落在夹具内。

表述更正：该夹具**不是**“用 evaluate 复刻真实渲染器写出的图片书封”，而是**按 `coverImageHTML()` 的输出形状手写夹具**（脚本并未调用 `coverImageHTML()`），由页面现有的全局错误监听兜底。详情页无法由真实渲染器写出图片书封的原因：详情页由服务端按 `books.ts` 直接写出程序化 SVG、不读 `data.json`，拦截 `data.json` 的 `coverUrl` 只影响书库页；详情页的后台脚本也不挂在该路由上。夹具只证明「页面监听 + 书封模块」这条链路能在详情页触发，不等于证明渲染器在详情页的真实输出。

## 验证（本轮实际执行）

| 命令 | 结果 |
| --- | --- |
| `pnpm test:nice-books` | 80/80 通过（工单前 62/62，新增 18 条） |
| `pnpm check` | 0 errors / 0 warnings / 3 hints |
| `pnpm build` | 成功，73 页 |
| `pnpm smoke:nice-books`（预览 :4323） | 91/91 |
| `pnpm qa:nice-books-design`（预览 :4323） | 71 PASS / 0 FAIL |

## 待核验

- 当前 70 条书目 `coverUrl` 仍全为 `null`，本工单未引入任何真实图片书封；结论只覆盖“路径已配置时的能力”。
- `node_modules` 在本 worktree 由 `pnpm install --offline --frozen-lockfile` 按既有 store 重建，锁文件与 `package.json` 均未改动。

## 2026-12-26 书封生成器独立懒加载

此前的 `INEFFECTIVE_DYNAMIC_IMPORT` 来自 `books.ts` 和 `render.ts` 静态引入含 SVG 生成器的 `cover.ts`，所以 `shared.ts` 的懒加载无法拆出 chunk。现由 `lib/cover-path.ts` 单独持有书封路径判断与地址解析，数据校验只依赖它。`render.ts` 的书卡构造器接收 `CoverHTML`，首页与书库首次客户端书卡重绘才由 `shared.ts#loadCoverHTML()` 导入 `cover.ts`，图片失败监听与书卡重绘共用同一个动态模块。`pages/index.astro` 与服务端详情渲染显式传入 `cover.ts` 的 `coverHTML` 构造器。

实测 `pnpm build` 不再出现 `INEFFECTIVE_DYNAMIC_IMPORT`，产物生成独立 `cover.*.js`，不再出现在 `main.*.js`。正常首页首屏与书库不加载该文件；首页换书、推荐组替换及书库重绘时才加载。图片加载失败后仍由该模块生成同书 SVG。完整浏览器网络与兜底链路证据见 [浏览器验收工具](../../docs/browser-verification.md#2026-12-26-书封生成器独立懒加载)。

## 2026-12-26 首页初始书卡由服务端提供

首页 `home.ts` 的数据来源改为浏览器安全的窄类型，从数据层派生、不导入完整 `books.ts`；刷新首页会重新执行数据模块的派生，但不再加载书库搜索所需的数据和封面模块。`home-cards.ts` 把每本书的 `heroCardHTML` / `bookCardHTML` 完整字符串写入 `data-nb-home-cards`；初始随机主书和推荐组只替换这些服务端字符串，不加载 `cover.ts`。首次“换一换”后才请求生成器，图片失败监听仍复用它。

构建实测：业务测试 89/89，浏览器工具 34/34，Smoke 95/95；严格浏览器 10/10，首页两次直达/刷新均无生成器请求，首次换书 1 次，换组 0 次，详情页此前也为 0 次；设计 QA 71 PASS/0 FAIL，几何 QA 1507/0，404 QA 25/0，产物校验通过。首页 HTML 691613 字节，其中服务端卡片载荷 651763 字节，可见文本 2796 字节；构建不出现 `INEFFECTIVE_DYNAMIC_IMPORT`。这些均为本地构建预览结果，Pages 生产环境需另行关联部署复查。

## 证据入口

- 设计契约：[nice-books-design.md](../../docs/nice-books-design.md)「技术约束」。
- 维护约定：[README.md](../../README.md)「维护约定」。
- 单元测试：`src/nice-books/lib/cover-identity.test.ts`、`cover-payload.test.ts`、`cover-fallback.test.ts`、`cover-listener.test.ts`。
