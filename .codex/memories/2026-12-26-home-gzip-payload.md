# 首页 gzip 卡片载荷

2026-12-26 从 `main` @ `848087d` 的未提交工作区实施。用户确认保留 70 本候选、结构化去重、客户端拼接卡片、gzip 压缩，首页 HTML 不超过 240 KB，并规定载荷损坏时保留 SSR 且不请求 `cover` 生成器。

## 当前实现

- `src/nice-books/lib/home-cards.ts` 由 `render.ts` 的 `heroCardHTML()` / `bookCardHTML()` 生成卡片，载荷只保存展示字段、程序化封面和推荐组 ID。
- `home-payload-build.ts` 是唯一 Node 编码器。浏览器解码在 `scripts/shared.ts`。浏览器换书池直接取载荷，已移除 `data/home-books.ts` 的客户端第二份首页数据。
- 首次换书从点击起预取同一 `cover.*.js`，图片失败仍由错误监听惰性导入 `cover.ts`。
- `scripts/verify-home-payload.mjs` 读取构建产物验证体积与 70 本。

## 2026-12-26 本地验收

- 单测 90/90，类型检查通过；`pnpm build` 无 `INEFFECTIVE_DYNAMIC_IMPORT`。
- 首页 HTML 60562 bytes，gzip-base64 载荷 20684 bytes；70 本 Hero 与卡片逐字一致。
- 首页直达、刷新及首轮随机重绘生成器请求 0，点击换书 1，随后组重绘 0。Smoke 95/95；严格浏览器 11/11；损坏 gzip 保留 SSR 且生成器请求 0。
- 设计 71/71、几何 1507/1507、404 25/25、浏览器工具 34/34，Pages artifact 通过。

这些是本地构建预览结果，尚未提交、推送或更新 Pages。线上状态仍以 `main` @ `848087d` 的既有部署为准，当前工作区有未提交改动。
