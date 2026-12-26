# 2026-12-26 首页初始加载不取书封生成器

首页 `home.ts` 改为从浏览器安全的窄数据 `src/nice-books/data/home-books.ts` 选择随机主书与推荐组。该文件仍从 `books.ts` 派生，不新增第二份书目真相。`src/nice-books/lib/home-cards.ts` 在构建期用现有 `heroCardHTML()` / `bookCardHTML()` 为每本书生成完整 Hero 和卡片字符串，写入 `data-nb-home-cards`。初始访问、刷新及首次随机重绘只消费这些字符串。首次点击“换一换”才调用 `loadCoverHTML()`，推荐组在该模块已加载后复用同一份模块。图片失败监听仍按需导入完整模块，并生成同书 SVG。

本轮浏览器验收记录：严格验收 `qa:nice-books-browser` 10/10 在独立页面上确认首页直达与刷新无 `cover.*.js` 请求，首次换书后只请求一次、换组不重复请求；Smoke 95/95 记录相同网络证据并保留图片书封失败后的同书替换。业务测试 89/89、浏览器工具 34/34、设计 QA 71 PASS/0 FAIL、几何 QA 1507/0、404 QA 25/0，产物校验通过。构建仍生成独立 `cover.*.js`，不再出现 `INEFFECTIVE_DYNAMIC_IMPORT`。详细条件和结果见 [浏览器验收工具](../../docs/browser-verification.md#2026-12-26-首页初始加载不取书封生成器)。

首页 HTML 为 691613 字节，其中服务端卡片载荷 651763 字节，主脚本约 59.6 KB。载荷包含 70 本书的完整 Hero 与卡片字符串；后续若更新书目或首页视觉，必须重新构建而不能只替换 data.json。当前 `home.ts` 仍导入派生自完整书目文件的 `home-books.ts`，主脚本因此包含首页所需书目文本；初始网络隔离证明的是不请求书封生成器，不是最小化脚本体积。
