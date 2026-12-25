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

## 证据入口

- 设计契约：[nice-books-design.md](../../docs/nice-books-design.md)「技术约束」。
- 维护约定：[README.md](../../README.md)「维护约定」。
- 单元测试：`src/nice-books/lib/cover-identity.test.ts`、`cover-payload.test.ts`、`cover-fallback.test.ts`、`cover-listener.test.ts`。
