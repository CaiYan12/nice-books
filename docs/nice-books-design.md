# Nice Books · 私人藏书桌

2026-09-07 已批准设计方向。本说明是独立项目当前的视觉与交互约定；路由与书目维护见 [README.md](../README.md)，迁移范围与验收边界见 [migration-acceptance.md](migration-acceptance.md)。博客迁移前的原始记录保留在[源仓库历史索引](https://github.com/CaiYan12/caiyan12.github.io/blob/550c3da9d0808cf3d55f8c2aa53b8b29fc520e19/docs/history/history.md)。

## 三层设计语言

- 环境：暖纸背景、墨色文字、印章红行动、蓝色链接；布局像整理好的私人书桌，装饰服从内容。
- 物件：四套原创 SVG 封面置于独立 Surface；Book3D 复刻 [Shano Murphy 的 CSS 3D book](https://codepen.io/shanomurphy/pen/xxqVdxM) 框架：前封位于 `+thickness`，后封位于 `-thickness`，右侧白色书口宽 `2 × thickness` 并绕 Y 轴 90°，整书以 −25° Y 轴视角展示。精选腰封贴在前封纸面，只绕过前封硬壳右缘形成窄折边，不覆盖书页；普通书保留裸封。
- 动作：主书换书像取出和放下；日常检索及时响应，移动端和减少动态效果模式保持操作直达。

## 字体与组件

正文使用现有思源黑体，标题及封面使用书宋，荐语/摘抄使用短手写文字，编号使用等宽字体。所有基础值收敛在 `--nb-*` token；荐语和摘抄共用暖墨色 `--nb-ink-warm`，摘抄署名使用 `--nb-ink-warm-soft`，荐语标题使用 `--nb-note-label`。Tailwind CSS 版本为 4.3.4，继续使用既有 `nb-*` 色板与字体 utility 命名（例如 `text-nb-ink`、`font-nb-serif`）。辅助文字至少13px，实际背景上的文字对比度至少4.5:1。可交互元素提供可见焦点与足够触摸区域。**适用域**：上述尺寸与对比度契约只约束**承载可读信息的文字**。`aria-hidden="true"` 且不传达任何可读内容的**装饰字形**不受 13px 下限约束——现有实例是 `src/pages/index.astro` 里两处 `span.text-[0.85em].text-nb-seal`（`✦` 与 `*`，位于 14px 段落中，计算值 11.9px）。豁免边界要盯紧两点：`text-nb-seal` 也被用在藏书编号 `No.${id}` 上（`src/nice-books/lib/render.ts`），那是**真内容，不豁免**；反向地，`SiteHeader`/`SiteFooter` 品牌名前的 `✦` 是 `text-[15px]`，本来就达标，无需援引本条。判断依据始终是「这个字形是否承载可读信息」，而不是它用了哪个类名。

四类封面使用独立展示配置按 ID 确定，不增加 Book 领域字段：文学以字为主；历史人文使用档案标签和结构线；科幻科普使用几何轨迹；散文随笔使用留白与抽象地景。无配置时回退文学。真实封面完整显示，加载失败仍生成同一书籍的 SVG。腰封仅使用真实现有荐语，不添加销售、获奖或阅读频率断言。

## Book3D 几何与 Surface 边界

- `lib/book-geometry.ts` 是三档书型的几何单一真相源，输出 `--book-*`、`--board-*`、`--page-*` 与 `--obi-*` CSS Variables；`depth` 对应参考实现的 `book-thickness`，书口和书脊宽度恒为 `2 × depth`。
- `render.ts` 保持 SSR 与客户端重渲染的标记单源，结构为 `Book3D → object → FrontBoard / BackBoard / SpineBody / PageTop / PageForeEdge / PageBottom / Obi`。书页面是旋转容器的直接子面，不为单本书设置坐标；后封和书脊颜色由封面主色派生。
- `hover` 只在精确指针上把 Y 轴从 −25°展开到 −30°～−32°并轻抬；减少动态效果时保持静态 −25°，不触发位移。
- 主书前封右上使用与详情页右侧相同的印章红燕尾书签，位于腰封同一前封 Surface；不再使用伸出书本顶部的半透明胶带。
- `.nb-front-artwork` 内继续接受现有 SVG、真实图片、HTML、普通 CSS 与 Tailwind 排版；它不承担硬壳厚度、页块内缩或书脊闭合。
- 禁止恢复 `--depth-x/y` 屏幕错位、`spine::before` 补面、背封扩宽遮挡、腰封跨越整个书口或固定负偏移等旧实现。

## 页面与状态

- 首页：主书与荐语构成视觉中心，保留随机单本与六本推荐。
- 书库：搜索、标签、双视图与结果构成一条清晰操作顺序；失败可重试，URL 查询保持。每次进入或重试都是独立的初始化尝试；失败态隐藏搜索、视图等操作控件，不保留半成品书卡、标签或结果数量，重试只按当前地址恢复筛选。
- 详情：桌面双栏；手机先看到书名作者，再看到适度缩小的封面。荐语标题只出现一次。
- 404：复用站内页眉、页脚和 `--nb-*` 视觉资产；不将任一导航项标作当前页。提示地址未找到，并提供“今日好书”与“书库”两个可键盘操作、至少 44px 高的入口；使用 `noindex,follow`，不伪造 canonical。
- 网格：<360px单列，360–759px两列，>=760px三列；同架图书>=1080px四列。
- 换书：两个今日入口共享忙碌状态，动作结束才恢复。搜索输入不重播入场；标签、视图变化允许新操作接管。

## 技术约束

书封路径只有一份契约（`GLOSSARY.md`「书封路径」）：`coverUrl` 保存 `/covers/01.jpg` 这类不含部署基路径的站内本地路径，`lib/cover.ts` 的 `resolveCoverUrl()` 在呈现时添加一次基路径得到 `/nice-books/covers/01.jpg`，非法值由数据校验与解析器明确拒绝，不自动纠正；`coverUrl` 为 `null` 时仍直接输出程序化 SVG，书封外壳与几何不变。

书封内部的唯一所有者是 `lib/cover.ts`：程序化生成器只接收五项**同书信息**（`CoverIdentity`：`id`、`title`、`author` 字符串数组、`publisher`、`year` 首版年份整数），既不读简介、荐语、摘抄、标签、推荐位，也不读 `coverUrl` 或版次文案。图片书封由 `coverImageHTML()` 写出共享标记 `data-nb-cover` 与单一载荷 `data-nb-cover-book`，`render.ts` 只保留 Book3D 外壳并把内部内容交给书封模块。全局错误监听只识别 `data-nb-cover`，在首次图片失败时惰性动态导入书封模块，由它解析并校验载荷后重建同书 SVG；载荷缺失或无效时保持失败图片原样，不猜测、不借用其他书。共享 render 字符串构造器同时服务 SSR 与客户端；独立壳与 Book/data.json/访问级随机/Pagefind 忽略语义保持。GSAP仅用于 books 主书时间线，其余反馈CSS/原生动画。页面替换前统一取消活动动画、请求与延时，初始化仍经共享入口和 `astro:page-load`。浏览器减少动态效果时取消位移、倾斜和级联延时；hover仅在精确指针生效。无 WebGL、滚动劫持或常驻漂浮。

首页的服务端首屏与客户端换书共享 `render.ts` 的 Hero/卡片构造器。`home-cards.ts` 只保存展示字段、封面图形和推荐组 ID，保留 70 本候选，避免完整 Hero 与卡片字符串重复；`index.astro` 用 gzip 载荷压缩，浏览器首屏仍展示 SSR 内容。首次点击“换一换”加载同一 `cover.*.js` 并更新 SSR 对应卡片，初始与首次随机重绘均不请求该模块。gzip 损坏或结构校验失败时保持 SSR，不显示生成器。首页 HTML 的验收上限为 240 KB；`verify:home-payload` 读取实际构建产物核算体积与 70 本候选。

## 原博客迁移前验收记录（历史数据，不代表本仓库本轮验收）

原博客仓库于 2026-10-30 记录：45项单测、1239项Book3D几何QA、56项smoke和65项设计QA通过。该记录属于源仓库迁移前历史，不构成本项目的本地或线上验收证据；完整历史保存在[源仓库历史索引](https://github.com/CaiYan12/caiyan12.github.io/blob/550c3da9d0808cf3d55f8c2aa53b8b29fc520e19/docs/history/history.md)。
