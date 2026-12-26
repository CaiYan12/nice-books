// Nice Books 实机烟测（Playwright + 本地 dev 服务器）
// 运行：node scripts/nice-books-smoke.mjs（需 pnpm dev 已在 4321 端口运行）
// 覆盖：首页随机契约、换一换 loading/去重、推荐组整组替换、reduced-motion。
// 台子（check / 汇总 / 退出码）来自 scripts/lib/smoke-harness.mjs；浏览器错误的采集与终局判定由 scripts/lib/browser-proof.mjs 的 observeErrors 负责，本文件只写判据。
// NICE_BOOKS_BASE_URL 传的是**完整页面地址**（默认含 /nice-books/），不是站点根。
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import {
	observeErrors,
	observeResources,
	proveSwupNavigation,
} from "./lib/browser-proof.mjs";
import { makeHarness } from "./lib/smoke-harness.mjs";

// 浏览器错误由 browser-proof.mjs 的 observeErrors 一直采集到旅程结束：预期 404
// 按完整 URL、状态码、资源类型精确放行；其余 console / pageerror / HTTP / requestfailed 均失败。
// 外部 CDN（jsDelivr 字体）在本机网络下可能被重置：由下面的分类策略单列统计，不计 FAIL；
// 本地资源（localhost）的加载失败仍然严格判失败。
const harness = makeHarness({
	envVar: "NICE_BOOKS_BASE_URL",
	defaultBase: "http://localhost:4321/nice-books/",
});
const baseUrl = harness.base;
const { check } = harness;
const mainScriptFile = (await readdir(resolve("dist/_astro"))).find((name) =>
	/^main(?:\.[^.]+)?\.js$/.test(name),
);
const mainScriptSource = mainScriptFile
	? await readFile(resolve("dist/_astro", mainScriptFile), "utf8")
	: "";
const coverFile =
	mainScriptSource.match(
		/import\(\s*[`"'](?:\.\/|\/nice-books\/_astro\/)?(cover(?:\.[^`"'./]+)?\.js)[`"']\s*\)/,
	)?.[1] ?? null;
const isCoverResource = (url) =>
	/\/cover(?:\.[^/]+)?\.js$/.test(new URL(url).pathname);
const invalidUrl = new URL("/nice-books/99/", baseUrl).href;

// 只按真实主机名识别 jsDelivr 字体 CDN；localhost 路径或查询串含同名字样不算外部资源。
function isJsDelivrRequest(url) {
	try {
		const { hostname } = new URL(url);
		return hostname === "jsdelivr.net" || hostname.endsWith(".jsdelivr.net");
	} catch {
		return false;
	}
}

function heroId() {
	return page.evaluate(() => {
		const el = document.querySelector("#nb-hero .hero-title a");
		const m = el?.getAttribute("href")?.match(/\/nice-books\/(\d+)\//);
		return m ? m[1] : null;
	});
}

async function runSwupStep(name, navigate) {
	try {
		return await navigate();
	} catch (error) {
		check(name, false, error?.message ?? String(error));
		throw error;
	}
}

async function openFirstArchiveBook(page) {
	const link = page.locator("#nb-archive-grid li > a").first();
	const href = await link.getAttribute("href");
	const title = (await link.locator("h3").textContent())?.trim();
	if (!href || !title) throw new Error("书库首张书卡缺少详情链接或书名");
	const destination = {
		url: new URL(href, baseUrl).href,
		selector: "article h1",
		text: title,
		timeout: 8000,
	};
	await proveSwupNavigation(page, {
		action: () => link.click(),
		...destination,
	});
	return destination;
}

function collectLocalPageErrors(page) {
	const errors = [];
	page.on("pageerror", (error) => errors.push(error.message));
	return errors;
}

async function openArchiveAttemptPage(context, url, renderFaults = 0) {
	const page = await context.newPage();
	const pageErrors = collectLocalPageErrors(page);
	if (renderFaults > 0) {
		await page.addInitScript((failures) => {
			const original = Object.getOwnPropertyDescriptor(
				Element.prototype,
				"innerHTML",
			);
			const fault = { remaining: failures, thrown: 0 };
			window.__nbArchiveRenderFault = fault;
			Object.defineProperty(Element.prototype, "innerHTML", {
				configurable: true,
				enumerable: original.enumerable,
				get: original.get,
				set(value) {
					original.set.call(this, value);
					if (
						this instanceof HTMLElement &&
						this.id === "nb-archive-grid" &&
						String(value).length > 0 &&
						fault.remaining > 0
					) {
						fault.remaining -= 1;
						fault.thrown += 1;
						throw new Error(
							"injected archive first-render failure",
						);
					}
				},
			});
		}, renderFaults);
	}
	await page.goto(url, { waitUntil: "domcontentloaded" });
	return { page, pageErrors };
}

async function proveCoverLazyLoad(context, url) {
	const page = await context.newPage();
	const resources = observeResources(page);
	try {
		const response = await page.goto(url, { waitUntil: "networkidle" });
		await page.waitForSelector("#nb-hero .hero-title", {
			timeout: 15000,
		});
		await page.waitForFunction(
			() => document.querySelectorAll("#nb-featured-grid > li").length === 6,
			null,
			{ timeout: 15000 },
		);
		const loadedCover = resources.names.filter(isCoverResource);
		check(
			"首页初始加载与初始随机重绘不请求完整书封生成器",
			Boolean(coverFile) &&
				response?.status() === 200 &&
				loadedCover.length === 0,
			JSON.stringify({ coverFile, loadedCover }),
		);
		const beforeAction = resources.names.filter(isCoverResource);
		await page.click("#nb-today-shuffle");
		await page.waitForFunction(
			() =>
				(document.querySelector("#nb-hero")?.textContent ?? "").includes(
					"本次已换 1 次",
				),
			null,
			{ timeout: 15000 },
		);
		const afterHeroAction = resources.names.filter(isCoverResource);
		const loadedBeforeGroup = afterHeroAction.length;
		await page.click("#nb-featured-shuffle");
		await page.waitForFunction(
			() =>
				document.querySelector("#nb-featured-shuffle")?.getAttribute(
					"aria-busy",
				) !== "true",
			null,
			{ timeout: 15000 },
		);
		const afterGroupAction = resources
			.names.filter(isCoverResource)
			.slice(loadedBeforeGroup);
		check(
			"首页换书或换组时才按需加载同一完整书封生成器",
			beforeAction.length === 0 &&
				afterHeroAction.length === 1 &&
				afterGroupAction.length === 0 &&
				new URL(afterHeroAction[0]).pathname.endsWith(`/${coverFile}`),
			JSON.stringify({
				coverFile,
				beforeAction,
				afterHeroAction,
				afterGroupAction,
			}),
		);
	} finally {
		resources.stop();
		await page.close();
	}
}

// Swup 自身可能在页面稳定时 replaceState；只在显式开启的动作窗口内计数。
async function observeArchiveHistory(page) {
	await page.evaluate(() => {
		if (window.__nbArchiveReplaceWrites) return;
		const original = history.replaceState.bind(history);
		window.__nbArchiveReplaceWrites = [];
		window.__nbArchiveTrackWrites = false;
		history.replaceState = (state, unused, url) => {
			const target = new URL(String(url), location.href);
			if (window.__nbArchiveTrackWrites)
				window.__nbArchiveReplaceWrites.push(target.href);
			return original(state, unused, url);
		};
	});
}

async function beginArchiveHistoryTracking(page) {
	await page.evaluate(() => {
		window.__nbArchiveReplaceWrites = [];
		window.__nbArchiveTrackWrites = true;
	});
}

async function readArchiveState(page) {
	return page.evaluate(() => {
		const params = new URL(location.href).searchParams;
		return {
			writes: window.__nbArchiveReplaceWrites?.length ?? 0,
			writeHrefs: [...(window.__nbArchiveReplaceWrites ?? [])],
			href: location.href,
			q: params.get("q"),
			tag: params.get("tag"),
			inputValue:
				document.querySelector("#nb-search-input")?.value ?? null,
			result:
				document.querySelector("#nb-result-line")?.textContent?.trim() ??
				"",
			visibleCards: document.querySelectorAll("#nb-archive-grid > li")
				.length,
			selectedTags: Array.from(
				document.querySelectorAll(
					'#nb-tag-filter button[aria-pressed="true"]',
				),
			).map((button) => button.getAttribute("data-tag")),
			errorVisible: Boolean(
				document.querySelector(
					"[data-nb-archive-error]:not([hidden])",
				),
			),
			controlsVisible: Boolean(
				document.querySelector("#nb-archive-controls")?.checkVisibility(),
			),
			guard:
				document.querySelector("#nb-books-main")?.dataset.nbInit ?? null,
		};
	});
}

async function readArchiveFailureState(page) {
	return page.evaluate(() => ({
		thrown: window.__nbArchiveRenderFault.thrown,
		cards: document.querySelectorAll("#nb-archive-grid > li").length,
		result:
			document.querySelector("#nb-result-line")?.textContent?.trim() ?? "",
		errorVisible: Boolean(
			document.querySelector("[data-nb-archive-error]:not([hidden])"),
		),
		controlsVisible: Boolean(
			document.querySelector("#nb-archive-controls")?.checkVisibility(),
		),
	}));
}

async function searchArchiveFromButton(page, query) {
	await beginArchiveHistoryTracking(page);
	await page.evaluate((value) => {
		const input = document.querySelector("#nb-search-input");
		if (!(input instanceof HTMLInputElement))
			throw new Error("缺少书库搜索输入框");
		input.value = value;
	}, query);
	await page.click("#nb-search-btn");
	await page.waitForFunction(
		() => (window.__nbArchiveReplaceWrites?.length ?? 0) > 0,
		null,
		{ timeout: 3000 },
	);
	return readArchiveState(page);
}

let page;
let browserErrors;
const browser = await harness.browser.launch(harness.launch);

let completed = false;
try {
	const context = await browser.newContext({
		viewport: { width: 1280, height: 900 },
	});
	page = await context.newPage();
	browserErrors = observeErrors(page, {
		expectedHttpErrors: [
			{ url: invalidUrl, status: 404, resourceType: "document" },
			{ url: invalidUrl, status: 404, resourceType: "fetch" },
		],
		classifyRequestFailure: ({ url }) =>
			isJsDelivrRequest(url) ? "external" : null,
	});

	await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
	await page.waitForSelector("#nb-hero .hero-title a", { timeout: 15000 });

	// --- 首页基础 ---
	check(
		"main 带 data-pagefind-ignore=all",
		(await page.locator('main[data-pagefind-ignore="all"]').count()) === 1,
	);
	check(
		"hero 容器 aria-live=polite",
		(await page.getAttribute("#nb-hero", "aria-live")) === "polite",
	);
	// 当前页导航高亮：44px 点击区不画边框，下划线只贴住内部文字层。
	const navActive = await page.evaluate(() => {
		const a = Array.from(
			document.querySelectorAll('nav[aria-label="站内导航"] a'),
		).find((x) => x.getAttribute("aria-current") === "page");
		const label = a?.querySelector(".nb-site-nav-label");
		const s = label ? getComputedStyle(label) : null;
		return s
			? { label: a.textContent.trim(), border: s.borderBottomColor }
			: null;
	});
	check(
		"当前页导航高亮（墨字+红下划线）",
		navActive?.label === "今日好书" &&
			navActive.border === "rgb(168, 67, 60)",
		JSON.stringify(navActive),
	);
	if (new URL(baseUrl).hostname === "localhost")
		await proveCoverLazyLoad(context, baseUrl);

	const ssrId = await page.getAttribute("#nb-hero", "data-ssr-book-id");
	const initialId = await heroId();
	check(
		"初始随机 ≠ SSR 兜底书",
		initialId !== ssrId,
		`ssr=${ssrId} initial=${initialId}`,
	);

	// 推荐组初始：6 卡、组内无重复、排除 SSR 组
	const gridIds = async () =>
		page.evaluate(() =>
			Array.from(
				document.querySelectorAll("#nb-featured-grid a[href]"),
			).map(
				(a) => a.getAttribute("href").match(/\/nice-books\/(\d+)\//)[1],
			),
		);
	const ssrGroup = (
		await page.getAttribute("#nb-featured-grid", "data-ssr-group-ids")
	).split(",");
	let currentGroup = await gridIds();
	check(
		"初始推荐组 6 本且组内无重复",
		currentGroup.length === 6 && new Set(currentGroup).size === 6,
		currentGroup.join(","),
	);
	check(
		"初始推荐组排除 SSR 组",
		currentGroup.every((id) => !ssrGroup.includes(id)),
	);

	// --- 今日好书换一换 ---
	// 按实际换书时序验证：按钮 loading 240ms → 卡片淡出 170ms → 换书 → 淡入；
	// 按钮解锁早于内容替换约 170ms，故以「内容实际变化」为等待条件。
	const beforeId = await heroId();
	// 计时起点必须落在页面内：page.click() 的可操作性等待、以及紧随其后的
	// 四次 getAttribute 往返都会被算进 Date.now() 的差值里 —— 本地约多算 40ms，
	// 远端能多算 400ms 以上，那就不是在量动画而是在量测试自己。
	await page.evaluate(() => {
		window.__swapT0 = 0;
		document.querySelector("#nb-today-shuffle").addEventListener(
			"click",
			() => {
				window.__swapT0 = performance.now();
			},
			{ capture: true, once: true },
		);
	});
	await page.click("#nb-today-shuffle");
	const loadingDisabled = await page.getAttribute(
		"#nb-today-shuffle",
		"disabled",
	);
	const ariaBusy = await page.getAttribute("#nb-today-shuffle", "aria-busy");
	const todayIntroBusy = await page.getAttribute(
		"#nb-intro-shuffle",
		"aria-busy",
	);
	const todayLabel = await page.textContent(
		"#nb-today-shuffle [data-nb-shuffle-label]",
	);
	check(
		"点击后两个今日入口同步 loading（disabled + aria-busy + 文案）",
		loadingDisabled !== null &&
			ariaBusy === "true" &&
			todayIntroBusy === "true" &&
			todayLabel === "换书中…",
	);
	await page.waitForFunction(
		(prev) => {
			const m = document
				.querySelector("#nb-hero .hero-title a")
				?.getAttribute("href")
				?.match(/\/nice-books\/(\d+)\//);
			return (
				m &&
				m[1] !== prev &&
				!document
					.querySelector("#nb-today-shuffle")
					.hasAttribute("aria-busy")
			);
		},
		beforeId,
		{ timeout: 5000 },
	);
	// 先取耗时再做其它跨进程调用，避免把往返算进动画窗口
	const swapElapsed = await page.evaluate(
		() => performance.now() - window.__swapT0,
	);
	const afterId = await heroId();
	check(
		"主书换书为真实双阶段时序（约 420ms）",
		swapElapsed >= 380 && swapElapsed <= 760,
		`${swapElapsed}ms`,
	);
	check(
		"换一换后书已变化且 ≠ 当前",
		afterId !== beforeId,
		`${beforeId} → ${afterId}`,
	);
	check(
		"按钮恢复可用（无 aria-busy/disabled）",
		(await page.getAttribute("#nb-today-shuffle", "aria-busy")) === null,
	);
	const countNote = await page.evaluate(() =>
		(document.querySelector("#nb-hero")?.textContent ?? "").includes(
			"本次已换 1 次",
		),
	);
	check("换书计数显示「本次已换 1 次」", countNote);

	// --- 站长推荐换一组 ---
	const oldGroup = currentGroup;
	// 直接派发事件，捕获同步进入 busy 的瞬时状态；Playwright click 可能
	// 等待按钮因 CSS 入场动画稳定后才返回，错过该观察窗口。
	const featureBusyState = await page.evaluate(() => {
		const button = document.querySelector("#nb-featured-shuffle");
		button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		return {
			busy: button?.getAttribute("aria-busy"),
			label: button?.querySelector("[data-nb-shuffle-label]")
				?.textContent,
		};
	});
	check(
		"推荐组入口独立进入 loading",
		featureBusyState.busy === "true" &&
			featureBusyState.label === "换一批中…",
	);
	await page.waitForTimeout(80);
	const featureMidBusy = await page.evaluate(() => ({
		busy: document
			.querySelector("#nb-featured-shuffle")
			?.getAttribute("aria-busy"),
		animations: document
			.querySelector("#nb-featured-grid")
			?.getAnimations({ subtree: true }).length,
	}));
	check(
		"推荐组 busy 覆盖真实卡片入场中段",
		featureMidBusy.busy === "true" && (featureMidBusy.animations ?? 0) > 0,
		JSON.stringify(featureMidBusy),
	);
	await page.waitForFunction(
		() =>
			!document
				.querySelector("#nb-featured-shuffle")
				.hasAttribute("aria-busy"),
		{ timeout: 3000 },
	);
	currentGroup = await gridIds();
	check(
		"换一组：6 本、组内无重复、与旧组无交集",
		currentGroup.length === 6 &&
			new Set(currentGroup).size === 6 &&
			currentGroup.every((id) => !oldGroup.includes(id)),
		`旧=${oldGroup.join(",")} 新=${currentGroup.join(",")}`,
	);
	const staggered = await page.evaluate(() => {
		const cards = Array.from(
			document.querySelectorAll("#nb-featured-grid .nb-stagger"),
		);
		return cards
			.slice(0, 2)
			.map((el) => getComputedStyle(el).animationDelay);
	});
	check(
		"级联入场（--d 递增 animation-delay）",
		staggered.length === 2 &&
			staggered[0] === "0.045s" &&
			staggered[1] === "0.09s",
		`delays=${staggered.join(",")}`,
	);

	// --- 连点防抖（loading 期间点击无效，不叠动画） ---
	await page.click("#nb-today-shuffle");
	await page.click("#nb-today-shuffle", { force: true }).catch(() => {});
	await page.waitForFunction(
		() =>
			!document
				.querySelector("#nb-today-shuffle")
				.hasAttribute("aria-busy"),
		{ timeout: 3000 },
	);
	// 第二次换组在 CSS 入场中切页，验证 before-swap 会取消后代动画并移除旧作用域。
	await page.evaluate(() => {
		const grid = document.querySelector("#nb-featured-grid");
		const button = document.querySelector("#nb-featured-shuffle");
		window.__nbOldFeaturedGrid = grid;
		window.__nbOldFeaturedButton = button;
		button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	});
	await page.waitForTimeout(30);
	await page.click('header a[href="/nice-books/archive/"]');
	await page.waitForURL(/\/nice-books\/archive\//, { timeout: 8000 });
	await page.waitForSelector("#nb-archive-grid li", { timeout: 8000 });
	const interruptedState = await page.evaluate(() => {
		const oldGrid = window.__nbOldFeaturedGrid;
		const oldButton = window.__nbOldFeaturedButton;
		return {
			oldDisconnected: oldGrid ? !oldGrid.isConnected : false,
			oldAnimations:
				oldGrid?.getAnimations({ subtree: true }).length ?? -1,
			oldBusy: oldButton?.getAttribute("aria-busy") ?? null,
		};
	});
	check(
		"切页中断取消推荐组后代动画并移除旧作用域",
		interruptedState.oldDisconnected &&
			interruptedState.oldAnimations === 0 &&
			interruptedState.oldBusy === null,
		JSON.stringify(interruptedState),
	);

	// --- reduced-motion ---
	const rmPage = await context.newPage();
	browserErrors.observe(rmPage);
	await rmPage.emulateMedia({ reducedMotion: "reduce" });
	await rmPage.goto(baseUrl, { waitUntil: "domcontentloaded" });
	await rmPage.waitForSelector("#nb-hero .hero-title a", { timeout: 15000 });
	const rmInitial = await rmPage.evaluate(() => {
		const m = document
			.querySelector("#nb-hero .hero-title a")
			?.getAttribute("href")
			?.match(/\/nice-books\/(\d+)\//);
		return m ? m[1] : null;
	});
	const rmDuration = await rmPage.evaluate(
		() =>
			getComputedStyle(document.querySelector("#nb-hero"))
				.transitionDuration,
	);
	check(
		"reduced-motion 下过渡时长归零",
		parseFloat(rmDuration) <= 0.01,
		`duration=${rmDuration}`,
	);
	await rmPage.click("#nb-today-shuffle");
	await rmPage.waitForFunction(
		(prev) => {
			const m = document
				.querySelector("#nb-hero .hero-title a")
				?.getAttribute("href")
				?.match(/\/nice-books\/(\d+)\//);
			return m && m[1] !== prev;
		},
		rmInitial,
		{ timeout: 5000 },
	);
	const rmId = await rmPage.evaluate(() => {
		const m = document
			.querySelector("#nb-hero .hero-title a")
			?.getAttribute("href")
			?.match(/\/nice-books\/(\d+)\//);
		return m ? m[1] : null;
	});
	check(
		"reduced-motion 下换一换仍生效（内容直接替换）",
		rmId !== null && rmId !== rmInitial,
		`${rmInitial} → ${rmId}`,
	);
	await rmPage.close();

	// --- 书库 /nice-books/archive/ ---
	const homeUrl = new URL("/nice-books/", baseUrl).href;
	const archiveUrl = new URL("/nice-books/archive/", baseUrl).href;
	const archiveDestination = {
		url: archiveUrl,
		selector: "#nb-books-main h1",
		text: "书库",
		timeout: 10000,
	};
	await page.goto(archiveUrl, { waitUntil: "domcontentloaded" });
	await page.waitForSelector("#nb-archive-grid li", { timeout: 15000 });

	const initialLine = await page.textContent("#nb-result-line");
	const archiveTotal = Number(
		initialLine?.match(/^共\s+(\d+)\s+本藏书/)?.[1] ?? NaN,
	);
	check(
		"书库 result-line 全量计数",
		Number.isInteger(archiveTotal) && archiveTotal >= 20,
		`actual="${initialLine}"`,
	);
	check(
		"书架视图每页 12 本",
		(await page.locator("#nb-archive-grid li").count()) === 12,
	);
	check(
		"SVG 兜底封面渲染",
		(await page
			.locator('#nb-archive-grid svg[viewBox="0 0 300 450"]')
			.count()) > 0,
	);
	// 同书兜底走真实渲染路径：独立页面拦截书库数据响应，只给一本测试书设置规范本地
	// 图片路径（/covers/…，不含部署基路径），让真实渲染器按数据写出图片书封；再中止
	// 该资源，由现有 document 级错误监听换成同一本书的程序化书封。断言只看外部可见
	// 结果：真实请求发出且被中止、承载该书封面的外壳最终只有同书 SVG、失败图片消失、
	// 独立页面重跑得到同一 SVG、临时页面与夹具清理干净。测试不手写任何 data-nb-*
	// 同书字段。本页不并入共享浏览器错误判定，只本地收集 pageerror。
	// 只走书库：详情页是纯 SSR 静态页，不请求 data.json，拦截到不了它。
	const coverFallbackBook = { id: "01", title: "百年孤独" };
	const coverFailurePath = "/covers/qa-failure.jpg";
	// 书封路径不含部署基路径，公开地址只加一次基路径——与页面实际请求一致。
	const coverFailureUrl = new URL(`.${coverFailurePath}`, baseUrl).href;
	const coverBookLabel = `《${coverFallbackBook.title}》封面`;
	const coverAborted = [];
	const coverPageSetup = async (coverPage) => {
		await coverPage.route("**/nice-books/data.json", async (route) => {
			const response = await route.fetch();
			const payload = await response.json();
			const entries = Array.isArray(payload) ? payload : payload?.books;
			if (!Array.isArray(entries))
				throw new Error("书库数据响应缺少书目数组");
			const target = entries.find(
				(book) => book?.id === coverFallbackBook.id,
			);
			if (!target) throw new Error(`书库数据里没有 ${coverFallbackBook.id}`);
			await route.fulfill({
				response,
				json: entries.map((book) =>
					book === target ? { ...book, coverUrl: coverFailurePath } : book,
				),
			});
		});
		await coverPage.route("**/nice-books/covers/qa-failure.jpg", (route) => {
			coverAborted.push(route.request().url());
			return route.abort();
		});
	};
	// 承载该书名封面的书封外壳：外壳内最终的封面内容与 SVG 原文。
	const coverRender = async (coverPage, label) => {
		await coverPage.waitForFunction(
			(target) =>
				Array.from(
					document.querySelectorAll(".nb-front-artwork"),
				).some(
					(shell) =>
						shell.querySelector('svg[viewBox="0 0 300 450"]')
							?.getAttribute("aria-label") === target,
				),
			label,
			{ timeout: 15000 },
		);
		return coverPage.evaluate((target) => {
			const shell = Array.from(
				document.querySelectorAll(".nb-front-artwork"),
			).find(
				(node) =>
					node.querySelector('svg[viewBox="0 0 300 450"]')
						?.getAttribute("aria-label") === target,
			);
			const svg = shell?.querySelector('svg[viewBox="0 0 300 450"]');
			return {
				coverImages: document.querySelectorAll("img[data-nb-cover]")
					.length,
				label: svg?.getAttribute("aria-label") ?? "",
				svg: svg?.outerHTML ?? "",
				text: svg?.textContent ?? "",
				shellText: shell?.textContent ?? "",
				fixtures: document.querySelectorAll(
					"[data-nb-cover-fallback-fixture]",
				).length,
			};
		}, label);
	};
	{
		const pagePath = new URL(archiveUrl).pathname;
		const coverErrors = [];
		const rerunErrors = [];
		const coverPage = await context.newPage();
		coverErrors.push(...collectLocalPageErrors(coverPage));
		await coverPageSetup(coverPage);
		const coverResources = observeResources(coverPage);
		await coverPage.goto(archiveUrl, { waitUntil: "domcontentloaded" });
		const coverBefore = coverResources.names.filter(isCoverResource);
		const first = await coverRender(coverPage, coverBookLabel);
		const coverAfter = coverResources.names.filter(isCoverResource);
		coverResources.stop();
		check(
			`书库首次绘制前没有加载完整书封模块（${pagePath}）`,
			Boolean(coverFile) &&
				!mainScriptSource.includes("data-nb-cover-book") &&
				coverBefore.length === 0,
			JSON.stringify({ coverFile, mainScriptFile, coverBefore }),
		);
		check(
			`书库首次绘制后才按需加载同一书封模块（${pagePath}）`,
			coverAfter.length === 1 &&
				new URL(coverAfter[0]).pathname.endsWith(`/${coverFile}`),
			JSON.stringify({ coverFile, coverAfter }),
		);
		check(
			`真实渲染器按数据请求规范本地图片书封并被中止（${pagePath}）`,
			coverAborted.includes(coverFailureUrl) &&
				first.coverImages === 0,
			JSON.stringify({
				aborted: coverAborted.length,
				abortedUrl: coverAborted[0] ?? null,
				coverImages: first.coverImages,
			}),
		);
		check(
			`图片加载失败后换成同书程序化书封（${pagePath}）`,
			first.coverImages === 0 &&
				first.label === coverBookLabel &&
				first.text.includes(coverFallbackBook.title) &&
				first.shellText.includes("加西亚·马尔克斯"),
			JSON.stringify({
				coverImages: first.coverImages,
				label: first.label,
			}),
		);
		await coverPage.close();
		const rerunPage = await context.newPage();
		rerunErrors.push(...collectLocalPageErrors(rerunPage));
		await coverPageSetup(rerunPage);
		await rerunPage.goto(archiveUrl, { waitUntil: "domcontentloaded" });
		const rerun = await coverRender(rerunPage, coverBookLabel);
		check(
			`同书兜底确定性：独立页面重跑得到同一 SVG（${pagePath}）`,
			rerun.coverImages === 0 &&
				rerun.label === first.label &&
				rerun.svg === first.svg &&
				rerun.svg.length > 0,
			JSON.stringify({
				firstLen: first.svg.length,
				rerunLen: rerun.svg.length,
				same: rerun.svg === first.svg,
			}),
		);
		await rerunPage.close();
		const openPages = context.pages().filter((item) => !item.isClosed())
			.length;
		check(
			`兜底验收页面与夹具清理（${pagePath}）`,
			first.fixtures === 0 &&
				rerun.fixtures === 0 &&
				coverErrors.length === 0 &&
				rerunErrors.length === 0 &&
				openPages === 1,
			JSON.stringify({
				fixtures: [first.fixtures, rerun.fixtures],
				openPages,
				errors: [...coverErrors, ...rerunErrors],
			}),
		);
	}

	// 书库数据失败后必须显示重试，且重试会解除错误初始化守卫并恢复渲染。
	const retryPage = await context.newPage();
	let failOnce = true;
	await retryPage.route("**/nice-books/data.json", async (route) => {
		if (failOnce) {
			failOnce = false;
			await route.fulfill({
				status: 503,
				contentType: "application/json",
				body: JSON.stringify({ error: "smoke" }),
			});
			return;
		}
		await route.continue();
	});
	await retryPage.goto(archiveUrl, { waitUntil: "domcontentloaded" });
	await retryPage.waitForSelector("[data-nb-archive-error]", {
		timeout: 5000,
	});
	check(
		"书库失败显示可操作重试",
		(await retryPage.locator("[data-nb-archive-retry]").count()) === 1,
	);
	await retryPage.click("[data-nb-archive-retry]");
	await retryPage.waitForSelector("#nb-archive-grid li", { timeout: 5000 });
	check(
		"书库重试解除错误守卫并恢复数据",
		(await retryPage.locator("#nb-archive-grid li").count()) === 12,
	);
	await retryPage.close();

	// 首次绘制在监听绑定后抛错：失败态清除半成品，重试后只保留一套监听。
	const { page: renderRetryPage, pageErrors: renderRetryErrors } =
		await openArchiveAttemptPage(context, archiveUrl, 1);
	try {
		await renderRetryPage.waitForSelector(
			"[data-nb-archive-error]:not([hidden])",
			{ timeout: 5000 },
		);
		const failedRender = await readArchiveFailureState(renderRetryPage);
		check(
			"首次绘制失败清除半成品结果",
			failedRender.thrown === 1 &&
				failedRender.cards === 0 &&
				failedRender.result === "" &&
				!failedRender.controlsVisible,
			JSON.stringify(failedRender),
		);
		await renderRetryPage.click("[data-nb-archive-retry]");
		await renderRetryPage.waitForSelector("#nb-archive-grid li", {
			timeout: 5000,
		});
		const recoveredRender = await readArchiveState(renderRetryPage);
		check(
			"首次绘制失败后重试恢复 12 本并还原控件",
			recoveredRender.visibleCards === 12 &&
				recoveredRender.controlsVisible &&
				!recoveredRender.errorVisible,
			JSON.stringify(recoveredRender),
		);
		await observeArchiveHistory(renderRetryPage);
		const retrySearch = await searchArchiveFromButton(renderRetryPage, "鲁迅");
		check(
			"首次绘制失败重试后一次搜索只写一次地址",
			retrySearch.writes === 1 &&
				retrySearch.q === "鲁迅" &&
				retrySearch.visibleCards === 1 &&
				retrySearch.result.includes("符合条件 1 本"),
			JSON.stringify(retrySearch),
		);
		check(
			"首次绘制失败重试后搜索无页面异常",
			renderRetryErrors.length === 0,
			renderRetryErrors.join(" | "),
		);
	} finally {
		await renderRetryPage.close();
	}

	// 连续两次绘制失败：每次失败都释放本次尝试，最终成功仍只有一套监听。
	const { page: repeatRetryPage, pageErrors: repeatRetryErrors } =
		await openArchiveAttemptPage(context, archiveUrl, 2);
	try {
		await observeArchiveHistory(repeatRetryPage);
		await repeatRetryPage.waitForSelector(
			"[data-nb-archive-error]:not([hidden])",
			{ timeout: 5000 },
		);
		const firstFailure = await readArchiveFailureState(repeatRetryPage);
		await repeatRetryPage.click("[data-nb-archive-retry]");
		await repeatRetryPage.waitForFunction(
			() =>
				window.__nbArchiveRenderFault.thrown === 2 &&
				document.querySelector("[data-nb-archive-error]")?.hidden ===
					false,
			null,
			{ timeout: 5000 },
		);
		const secondFailure = await readArchiveFailureState(repeatRetryPage);
		check(
			"连续两次绘制失败都清除半成品并保留重试",
			firstFailure.thrown === 1 &&
				firstFailure.cards === 0 &&
				firstFailure.result === "" &&
				firstFailure.errorVisible &&
				!firstFailure.controlsVisible &&
				secondFailure.thrown === 2 &&
				secondFailure.cards === 0 &&
				secondFailure.result === "" &&
				secondFailure.errorVisible &&
				!secondFailure.controlsVisible,
			JSON.stringify({ firstFailure, secondFailure }),
		);
		await repeatRetryPage.click("[data-nb-archive-retry]");
		await repeatRetryPage.waitForSelector("#nb-archive-grid li", {
			timeout: 5000,
		});
		const repeatRecovered = await readArchiveState(repeatRetryPage);
		check(
			"连续两次失败后重试恢复 12 本并解除错误态",
			repeatRecovered.visibleCards === 12 &&
				repeatRecovered.controlsVisible &&
				!repeatRecovered.errorVisible,
			JSON.stringify(repeatRecovered),
		);
		await beginArchiveHistoryTracking(repeatRetryPage);
		await repeatRetryPage.fill("#nb-search-input", "鲁迅");
		await repeatRetryPage.waitForFunction(
			() => window.__nbArchiveReplaceWrites.length > 0,
			null,
			{ timeout: 3000 },
		);
		await repeatRetryPage.waitForTimeout(240);
		const debouncedSearch = await readArchiveState(repeatRetryPage);
		check(
			"连续失败重试后输入防抖只写一次地址",
			debouncedSearch.writes === 1 &&
				debouncedSearch.q === "鲁迅" &&
				debouncedSearch.visibleCards === 1 &&
				debouncedSearch.result.includes("符合条件 1 本"),
			JSON.stringify(debouncedSearch),
		);
		await beginArchiveHistoryTracking(repeatRetryPage);
		await repeatRetryPage.evaluate(() => {
			const input = document.querySelector("#nb-search-input");
			input.value = "魔幻";
		});
		await repeatRetryPage.focus("#nb-search-input");
		await repeatRetryPage.keyboard.press("Enter");
		await repeatRetryPage.waitForFunction(
			() => window.__nbArchiveReplaceWrites.length > 0,
			null,
			{ timeout: 3000 },
		);
		const enterSearch = await readArchiveState(repeatRetryPage);
		check(
			"连续失败重试后回车搜索只写一次地址",
			enterSearch.writes === 1 &&
				enterSearch.q === "魔幻" &&
				enterSearch.visibleCards >= 1 &&
				enterSearch.result.includes("符合条件"),
			JSON.stringify(enterSearch),
		);
		check(
			"连续失败重试后搜索无页面异常",
			repeatRetryErrors.length === 0,
			repeatRetryErrors.join(" | "),
		);
	} finally {
		await repeatRetryPage.close();
	}

	// 失败态的输入残留不继承：重试只按当前地址恢复搜索词与标签。
	const queryRetryUrl = new URL(archiveUrl);
	queryRetryUrl.searchParams.set("tag", "文学");
	queryRetryUrl.searchParams.set("q", "马尔克斯");
	const { page: queryRetryPage, pageErrors: queryRetryErrors } =
		await openArchiveAttemptPage(context, queryRetryUrl.href, 1);
	try {
		await queryRetryPage.waitForSelector(
			"[data-nb-archive-error]:not([hidden])",
			{ timeout: 5000 },
		);
		await observeArchiveHistory(queryRetryPage);
		await queryRetryPage.waitForTimeout(250);
		await beginArchiveHistoryTracking(queryRetryPage);
		await queryRetryPage.evaluate(() => {
			const input = document.querySelector("#nb-search-input");
			input.value = "鲁迅";
			input.dispatchEvent(new Event("input", { bubbles: true }));
		});
		await queryRetryPage.waitForTimeout(300);
		const afterFailedTyping = await readArchiveState(queryRetryPage);
		check(
			"失败态输入不触发旧监听或改写地址",
			afterFailedTyping.writes === 0 &&
				afterFailedTyping.q === "马尔克斯" &&
				afterFailedTyping.tag === "文学" &&
				afterFailedTyping.visibleCards === 0 &&
				afterFailedTyping.errorVisible &&
				!afterFailedTyping.controlsVisible,
			JSON.stringify(afterFailedTyping),
		);
		await queryRetryPage.click("[data-nb-archive-retry]");
		await queryRetryPage.waitForSelector("#nb-archive-grid li", {
			timeout: 5000,
		});
		const restoredQuery = await readArchiveState(queryRetryPage);
		check(
			"重试按当前地址恢复搜索词与标签",
			restoredQuery.writes === 0 &&
				restoredQuery.q === "马尔克斯" &&
				restoredQuery.tag === "文学" &&
				restoredQuery.inputValue === "马尔克斯" &&
				restoredQuery.visibleCards === 2 &&
				restoredQuery.result.includes("符合条件 2 本") &&
				restoredQuery.selectedTags.includes("文学") &&
				restoredQuery.controlsVisible &&
				!restoredQuery.errorVisible,
			JSON.stringify(restoredQuery),
		);
		check(
			"带筛选地址重试无页面异常",
			queryRetryErrors.length === 0,
			queryRetryErrors.join(" | "),
		);
	} finally {
		await queryRetryPage.close();
	}

	// 失败后不重试直接离页：旧 DOM 上残留的引用也不能再改写当前地址。
	const { page: leaveRetryPage, pageErrors: leaveRetryErrors } =
		await openArchiveAttemptPage(context, archiveUrl, 1);
	try {
		await leaveRetryPage.waitForSelector(
			"[data-nb-archive-error]:not([hidden])",
			{ timeout: 5000 },
		);
		await observeArchiveHistory(leaveRetryPage);
		await leaveRetryPage.evaluate(() => {
			window.__nbDetachedArchive = {
				input: document.querySelector("#nb-search-input"),
				button: document.querySelector("#nb-search-btn"),
			};
		});
		await runSwupStep("书库绘制失败后经 Swup 离开", () =>
			proveSwupNavigation(leaveRetryPage, {
				action: () =>
					leaveRetryPage.click('header a[data-nb-nav="home"]'),
				url: homeUrl,
				selector: "#nb-hero .hero-title a",
				timeout: 10000,
			}),
		);
		const afterLeave = await leaveRetryPage.evaluate(async () => {
			window.__nbArchiveReplaceWrites = [];
			window.__nbArchiveTrackWrites = true;
			const { input, button } = window.__nbDetachedArchive;
			input.value = "鲁迅";
			button.click();
			await new Promise((resolve) => setTimeout(resolve, 220));
			return {
				detached: !input.isConnected,
				writes: window.__nbArchiveReplaceWrites.length,
				href: location.href,
			};
		});
		check(
			"失败后直接离页，旧书库引用不再写地址",
			afterLeave.detached &&
				afterLeave.writes === 0 &&
				afterLeave.href === homeUrl &&
				leaveRetryErrors.length === 0,
			JSON.stringify({ ...afterLeave, errors: leaveRetryErrors }),
		);
		await runSwupStep("书库失败离页后经 Swup 重新进入", () =>
			proveSwupNavigation(leaveRetryPage, {
				action: () =>
					leaveRetryPage.click('header a[data-nb-nav="archive"]'),
				...archiveDestination,
			}),
		);
		await leaveRetryPage.waitForSelector("#nb-archive-grid li", {
			timeout: 10000,
		});
		await beginArchiveHistoryTracking(leaveRetryPage);
		const reentered = await readArchiveState(leaveRetryPage);
		check(
			"失败离页后重新进入书库正常初始化",
			reentered.visibleCards === 12 &&
				reentered.controlsVisible &&
				!reentered.errorVisible &&
				reentered.writes === 0 &&
				Boolean(reentered.guard),
			JSON.stringify(reentered),
		);
		const reentrySearch = await searchArchiveFromButton(
			leaveRetryPage,
			"鲁迅",
		);
		check(
			"失败离页重进后一次搜索只写一次地址",
			reentrySearch.writes === 1 &&
				reentrySearch.q === "鲁迅" &&
				reentrySearch.visibleCards === 1 &&
				reentrySearch.result.includes("符合条件 1 本") &&
				leaveRetryErrors.length === 0,
			JSON.stringify({ ...reentrySearch, errors: leaveRetryErrors }),
		);
	} finally {
		await leaveRetryPage.close();
	}

	// 失败后重试请求尚未完成时离页：取消请求，不恢复错误态，也不残留监听。
	const { page: pendingRetryPage, pageErrors: pendingRetryErrors } =
		await openArchiveAttemptPage(context, archiveUrl, 1);
	let releaseRetryRequest = () => {};
	const retryRequestGate = new Promise((resolve) => {
		releaseRetryRequest = resolve;
	});
	let pendingRetryRequests = 0;
	const dataUrl = new URL("/nice-books/data.json", baseUrl).href;
	try {
		await pendingRetryPage.waitForSelector(
			"[data-nb-archive-error]:not([hidden])",
			{ timeout: 5000 },
		);
		await observeArchiveHistory(pendingRetryPage);
		await pendingRetryPage.evaluate(() => {
			window.__nbDetachedArchive = {
				input: document.querySelector("#nb-search-input"),
				button: document.querySelector("#nb-search-btn"),
				error: document.querySelector("[data-nb-archive-error]"),
			};
		});
		const failedRetryRequest = pendingRetryPage
			.waitForEvent("requestfailed", {
				predicate: (request) => request.url() === dataUrl,
				timeout: 4000,
			})
			.catch((error) => ({ error }));
		await pendingRetryPage.route("**/nice-books/data.json", async (route) => {
			pendingRetryRequests += 1;
			if (pendingRetryRequests === 1) {
				await retryRequestGate;
				try {
					await route.continue();
				} catch {
					// 离页释放已中止请求，拦截上下文可能随之失效。
				}
				return;
			}
			await route.continue();
		});
		await pendingRetryPage.click("[data-nb-archive-retry]");
		for (let i = 0; i < 40 && pendingRetryRequests === 0; i += 1)
			await pendingRetryPage.waitForTimeout(25);
		if (pendingRetryRequests !== 1)
			throw new Error(`重试请求未进入拦截：${pendingRetryRequests}`);
		const pending = await readArchiveState(pendingRetryPage);
		check(
			"重试请求进行中隐藏错误入口且不恢复旧内容",
			pending.writes === 0 &&
				pending.visibleCards === 0 &&
				!pending.controlsVisible &&
				!pending.errorVisible &&
				Boolean(pending.guard),
			JSON.stringify(pending),
		);
		await runSwupStep("书库重试请求未完成时经 Swup 离页", () =>
			proveSwupNavigation(pendingRetryPage, {
				action: () =>
					pendingRetryPage.click('header a[data-nb-nav="home"]'),
				url: homeUrl,
				selector: "#nb-hero .hero-title a",
				timeout: 10000,
			}),
		);
		releaseRetryRequest();
		const failedRequest = await failedRetryRequest;
		const failureText = failedRequest?.failure?.()?.errorText ?? null;
		const pendingAfterLeave = await pendingRetryPage.evaluate(async () => {
			window.__nbArchiveReplaceWrites = [];
			window.__nbArchiveTrackWrites = true;
			const { input, button, error } = window.__nbDetachedArchive;
			input.value = "鲁迅";
			button.click();
			await new Promise((resolve) => setTimeout(resolve, 220));
			return {
				detached: !input.isConnected,
				errorStillHidden: error.hidden,
				writes: window.__nbArchiveReplaceWrites.length,
				href: location.href,
			};
		});
		check(
			"重试请求中离页取消请求且不写旧状态",
			failureText?.includes("ERR_ABORTED") &&
				pendingAfterLeave.detached &&
				pendingAfterLeave.errorStillHidden &&
				pendingAfterLeave.writes === 0 &&
				pendingAfterLeave.href === homeUrl &&
				pendingRetryErrors.length === 0,
			JSON.stringify({
				failureText,
				...pendingAfterLeave,
				errors: pendingRetryErrors,
			}),
		);
		await runSwupStep("书库重试离页后经 Swup 重新进入", () =>
			proveSwupNavigation(pendingRetryPage, {
				action: () =>
					pendingRetryPage.click('header a[data-nb-nav="archive"]'),
				...archiveDestination,
			}),
		);
		await pendingRetryPage.waitForSelector("#nb-archive-grid li", {
			timeout: 10000,
		});
		await beginArchiveHistoryTracking(pendingRetryPage);
		const pendingReentered = await readArchiveState(pendingRetryPage);
		check(
			"重试中离页后重新进入书库正常初始化",
			pendingReentered.visibleCards === 12 &&
				pendingReentered.controlsVisible &&
				!pendingReentered.errorVisible &&
				pendingReentered.writes === 0 &&
				Boolean(pendingReentered.guard),
			JSON.stringify(pendingReentered),
		);
		const pendingReentrySearch = await searchArchiveFromButton(
			pendingRetryPage,
			"鲁迅",
		);
		check(
			"重试中离页重进后一次搜索只写一次地址",
			pendingReentrySearch.writes === 1 &&
				pendingReentrySearch.q === "鲁迅" &&
				pendingReentrySearch.visibleCards === 1 &&
				pendingReentrySearch.result.includes("符合条件 1 本") &&
				pendingRetryErrors.length === 0,
			JSON.stringify({
				...pendingReentrySearch,
				errors: pendingRetryErrors,
			}),
		);
	} finally {
		releaseRetryRequest();
		await pendingRetryPage.close();
	}

	// 六字段搜索：description 词 + recommendationReason 词（比原型多出的两字段，决策 #3）
	const searchAndCount = async (word) => {
		await page.fill("#nb-search-input", word);
		await page.waitForFunction(
			(w) =>
				(
					document.querySelector("#nb-result-line")?.textContent ?? ""
				).includes("符合条件"),
			word,
			{ timeout: 3000 },
		);
		return {
			line: await page.textContent("#nb-result-line"),
			count: await page.locator("#nb-archive-grid li:visible").count(),
		};
	};
	const byDesc = await searchAndCount("魔幻");
	check("搜索命中 description 字段", byDesc.count >= 1, byDesc.line ?? "");
	const byReason = await searchAndCount("毒舌");
	check(
		"搜索命中 recommendationReason 字段",
		byReason.count >= 1,
		byReason.line ?? "",
	);
	check("搜索后 URL 写回 ?q=", page.url().includes("q="), page.url());

	// ?tag= 直达 + 与搜索叠加（马尔克斯两本的公共标签是「文学」）
	await page.goto(`${archiveUrl}?tag=${encodeURIComponent("科幻")}`, {
		waitUntil: "domcontentloaded",
	});
	await page.waitForSelector("#nb-archive-grid li", { timeout: 15000 });
	const tagCount = await page.locator("#nb-archive-grid li").count();
	const tagLine = await page.textContent("#nb-result-line");
	const expectedTagCount = Number(
		tagLine?.match(/符合条件\s+(\d+)\s+本/)?.[1] ?? NaN,
	);
	check(
		"?tag= 直达筛选",
		Number.isInteger(expectedTagCount) && tagCount === expectedTagCount,
		`科幻=${tagCount} 本`,
	);
	// 选中药丸必须是墨底反白（bg-transparent 与 bg-nb-ink 同存会被 Tailwind 源顺序覆盖 → 视觉空白）
	const selectedPill = await page.evaluate(() => {
		const b = Array.from(
			document.querySelectorAll("#nb-tag-filter button"),
		).find((x) => x.getAttribute("data-tag") === "科幻");
		const s = b ? getComputedStyle(b) : null;
		return s
			? {
					color: s.color,
					bg: s.backgroundColor,
					ariaPressed: b?.getAttribute("aria-pressed"),
				}
			: null;
	});
	check(
		"选中药丸墨底反白",
		selectedPill?.bg === "rgb(45, 40, 32)" &&
			selectedPill?.color === "rgb(245, 240, 228)" &&
			selectedPill?.ariaPressed === "true",
		JSON.stringify(selectedPill),
	);
	await page.goto(`${archiveUrl}?tag=${encodeURIComponent("文学")}`, {
		waitUntil: "domcontentloaded",
	});
	await page.waitForSelector("#nb-archive-grid li", { timeout: 15000 });
	await page.locator('#nb-tag-filter button[data-tag="文学"]').focus();
	await page.keyboard.press("Enter");
	await page.waitForTimeout(250);
	const tagKeyboardState = await page.evaluate(() => {
		const button = document.activeElement;
		return {
			focused: button?.getAttribute("data-tag") === "文学",
			ariaPressed: button?.getAttribute("aria-pressed"),
		};
	});
	await page.fill("#nb-search-input", "马尔克斯");
	await page.waitForFunction(
		() =>
			(
				document.querySelector("#nb-result-line")?.textContent ?? ""
			).includes("符合条件 2 本"),
		null,
		{ timeout: 3000 },
	);
	check(
		"标签与搜索叠加为 AND",
		(await page.locator("#nb-archive-grid li").count()) === 2 &&
			tagKeyboardState.focused &&
			tagKeyboardState.ariaPressed === "true",
		JSON.stringify(tagKeyboardState),
	);

	// 双视图切换
	await page.click("#nb-view-list");
	await page.waitForSelector("#nb-archive-list li", { timeout: 3000 });
	check(
		"列表视图激活且书架隐藏",
		(await page.locator("#nb-archive-list").isVisible()) === true &&
			(await page.locator("#nb-archive-grid").isVisible()) === false,
	);
	check(
		"视图切换 aria-pressed 同步",
		(await page.getAttribute("#nb-view-list", "aria-pressed")) === "true" &&
			(await page.getAttribute("#nb-view-grid", "aria-pressed")) ===
				"false",
	);
	await page.click("#nb-view-grid");
	await page.waitForSelector("#nb-archive-grid li", { timeout: 3000 });

	// 载入更多 / 收起：按钮是异步交互，首次点击必须先进入可感知 loading。
	await page.goto(archiveUrl, { waitUntil: "domcontentloaded" });
	await page.waitForSelector("#nb-archive-grid li", { timeout: 15000 });
	const archiveLoadButton = () =>
		page.locator("#nb-btn-more:visible, #nb-btn-collapse:visible").first();
	const dispatchArchiveLoad = () =>
		page.evaluate(() => {
			const button = document.querySelector(
				"#nb-btn-more:not([hidden]), #nb-btn-collapse:not([hidden])",
			);
			button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
			return button
				? {
						disabled: button.disabled,
						busy: button.getAttribute("aria-busy"),
						label: button.textContent?.trim() ?? "",
					}
				: null;
		});
	const initialLoad = await page.evaluate(() => {
		const button = document.querySelector(
			"#nb-btn-more:not([hidden]), #nb-btn-collapse:not([hidden])",
		);
		button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		const state = button
			? {
					disabled: button.disabled,
					busy: button.getAttribute("aria-busy"),
					label: button.textContent?.trim() ?? "",
					count: document.querySelectorAll("#nb-archive-grid li")
						.length,
				}
			: null;
		// Dispatch synchronously against the same trigger so the test observes
		// the actionBusy guard instead of accidentally clicking the post-load
		// collapse control after the zero-delay task has rendered.
		button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		return state;
	});
	check(
		"书库首次载入期间显示 disabled + aria-busy + 载入中",
		initialLoad?.disabled === true &&
			initialLoad.busy === "true" &&
			initialLoad.label.includes("加载中"),
		JSON.stringify(initialLoad),
	);
	// loading 期间的重复点击不得并发追加或跳过中间状态。
	check(
		"书库载入中重复点击不提前追加书目",
		initialLoad?.count === 12,
		JSON.stringify(initialLoad),
	);
	await page.waitForFunction(
		() => document.querySelectorAll("#nb-archive-grid li").length > 12,
		null,
		{ timeout: 5000 },
	);
	await page.waitForFunction(
		() =>
			!document.querySelector(
				"#nb-btn-more[aria-busy], #nb-btn-collapse[aria-busy]",
			),
		null,
		{ timeout: 5000 },
	);
	// 反复点击直到数据集全部出现，每次推进由 LOAD_STEP=10 控制。
	const loadLimit = Math.ceil(Math.max(0, archiveTotal - 12) / 10) + 2;
	for (let attempt = 0; attempt < loadLimit; attempt += 1) {
		if (
			(await page.locator("#nb-archive-grid li").count()) === archiveTotal
		)
			break;
		const button = archiveLoadButton();
		if (!(await button.count()) || !(await button.isVisible())) break;
		const state = await dispatchArchiveLoad();
		check(
			`书库第 ${attempt + 2} 次载入有 loading 状态`,
			state?.disabled === true &&
				state.busy === "true" &&
				state.label.includes("加载中"),
			JSON.stringify(state),
		);
		await page.waitForFunction(
			() =>
				!document.querySelector(
					"#nb-btn-more[aria-busy], #nb-btn-collapse[aria-busy]",
				),
			null,
			{ timeout: 5000 },
		);
	}
	await page.waitForFunction(
		(total) =>
			document.querySelectorAll("#nb-archive-grid li").length === total,
		archiveTotal,
		{ timeout: 3000 },
	);
	check(
		"重复载入补足全量书目",
		(await page.locator("#nb-archive-grid li").count()) === archiveTotal,
	);
	check(
		"到底结语显示",
		((await page.textContent("#nb-the-end")) ?? "").includes(
			`已经到底啦 · 共 ${archiveTotal} 本`,
		),
	);
	const collapse = page.locator("#nb-btn-collapse:visible");
	check(
		"全量后显示收起控件",
		(await collapse.count()) === 1 &&
			(await collapse.textContent())?.includes("收起") === true,
	);
	const collapseState = await page.evaluate(() => {
		const button = document.querySelector("#nb-btn-collapse:not([hidden])");
		button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		return button
			? {
					disabled: button.disabled,
					busy: button.getAttribute("aria-busy"),
					label: button.textContent?.trim() ?? "",
				}
			: null;
	});
	check(
		"收起期间同样显示 disabled + aria-busy + 加载中",
		collapseState?.disabled === true &&
			collapseState.busy === "true" &&
			collapseState.label.includes("加载中"),
		JSON.stringify(collapseState),
	);
	await page.waitForFunction(
		() =>
			document.querySelectorAll("#nb-archive-grid li").length === 12 &&
			!document.querySelector("#nb-btn-collapse[aria-busy]"),
		null,
		{ timeout: 5000 },
	);
	check(
		"收起后恢复默认 12 本",
		(await page.locator("#nb-archive-grid li").count()) === 12,
	);
	const expandAgain = archiveLoadButton();
	check(
		"收起后重新显示载入更多",
		(await expandAgain.count()) === 1 &&
			(await expandAgain.textContent())?.includes("载入") === true,
	);
	await expandAgain.click();
	await page.waitForFunction(
		() => document.querySelectorAll("#nb-archive-grid li").length > 12,
		null,
		{ timeout: 5000 },
	);
	for (let attempt = 0; attempt < loadLimit; attempt += 1) {
		if ((await page.locator("#nb-archive-grid li").count()) >= archiveTotal)
			break;
		const more = archiveLoadButton();
		if (!(await more.count()) || !(await more.isVisible())) break;
		await more.click();
		await page.waitForFunction(
			() =>
				!document.querySelector(
					"#nb-btn-more[aria-busy], #nb-btn-collapse[aria-busy]",
				),
			null,
			{ timeout: 5000 },
		);
	}
	check(
		"重新展开再次到达全量书目",
		(await page.locator("#nb-archive-grid li").count()) === archiveTotal,
	);
	check(
		"重新展开后收起控件再次可用",
		(await page.locator("#nb-btn-collapse:visible").count()) === 1,
	);

	// 使用当前数据集的小说筛选结果验证单次最多追加 10 本。
	await page.fill("#nb-search-input", "小说");
	await page.waitForFunction(
		() =>
			/符合条件\s+\d+\s+本/.test(
				document.querySelector("#nb-result-line")?.textContent ?? "",
			),
		null,
		{ timeout: 3000 },
	);
	const filteredLine = await page.textContent("#nb-result-line");
	const filteredTotal = Number(
		filteredLine?.match(/符合条件\s+(\d+)\s+本/)?.[1] ?? NaN,
	);
	const filteredBefore = await page.locator("#nb-archive-grid li").count();
	check(
		"筛选结果载入前保留默认 12 本",
		Number.isInteger(filteredTotal) &&
			filteredTotal > 12 &&
			filteredBefore === 12,
	);
	const filteredLoad = await dispatchArchiveLoad();
	check(
		"筛选结果载入期间仍显示 loading",
		filteredLoad?.disabled === true &&
			filteredLoad.busy === "true" &&
			filteredLoad.label.includes("加载中"),
		JSON.stringify(filteredLoad),
	);
	await page.waitForFunction(
		(expected) =>
			document.querySelectorAll("#nb-archive-grid li").length ===
				expected && !document.querySelector("#nb-btn-more[aria-busy]"),
		Math.min(filteredTotal, filteredBefore + 10),
		{ timeout: 5000 },
	);
	const filteredAfter = await page.locator("#nb-archive-grid li").count();
	check(
		"单次载入最多追加 10 本并推进筛选结果",
		filteredAfter - filteredBefore <= 10 &&
			filteredAfter === Math.min(filteredTotal, filteredBefore + 10),
	);

	// 空状态与清除
	await page.fill("#nb-search-input", "不存在的书名XYZ");
	await page.waitForSelector("#nb-empty-state:not([hidden])", {
		timeout: 3000,
	});
	check("空状态显示", await page.locator("#nb-empty-state").isVisible());
	await page.click("#nb-btn-clear");
	await page.waitForFunction(
		() => document.querySelectorAll("#nb-archive-grid li").length === 12,
		null,
		{ timeout: 3000 },
	);
	check(
		"清除后恢复全量分页",
		(await page.inputValue("#nb-search-input")) === "",
	);

	// 「/」快捷键聚焦
	await page.keyboard.press("/");
	const focused = await page.evaluate(
		() => document.activeElement?.id === "nb-search-input",
	);
	check("「/」快捷键聚焦搜索框", focused);

	// --- 详情 /nice-books/:id/ ---
	await page.goto(new URL("/nice-books/01/", baseUrl).href, {
		waitUntil: "domcontentloaded",
	});
	await page.waitForSelector("article .detail-title, article h1", {
		timeout: 15000,
	});
	check(
		"详情页 title 格式",
		(await page.title()) === "《百年孤独》 · Nice Books 每日好书",
		await page.title(),
	);
	check(
		"详情页 h1 渲染书名",
		((await page.textContent("article h1")) ?? "").trim() === "百年孤独",
	);
	const bodyText = await page.evaluate(
		() => document.querySelector("main")?.textContent ?? "",
	);
	check(
		"详情页全字段渲染（作者/出版社/版次/简介/荐语）",
		bodyText.includes("加西亚·马尔克斯") &&
			bodyText.includes("范晔 译") &&
			bodyText.includes("南海出版公司") &&
			bodyText.includes("第一版 · 2011 年") &&
			bodyText.includes("布恩迪亚家族") &&
			bodyText.includes("站长荐语") &&
			bodyText.includes("大学宿舍"),
	);
	const canonical = await page
		.locator('link[rel="canonical"]')
		.getAttribute("href");
	const ogTitle = await page
		.locator('meta[property="og:title"]')
		.getAttribute("content");
	check(
		"详情页 canonical/og 齐备",
		canonical?.endsWith("/nice-books/01/") === true &&
			ogTitle === "《百年孤独》 · Nice Books 每日好书",
		`canonical=${canonical}`,
	);
	const shelfHrefs = await page.evaluate(() =>
		Array.from(
			document.querySelectorAll(
				'section[aria-labelledby="nb-related-title"] a[href^="/nice-books/"]',
			),
		).map((a) => a.getAttribute("href")),
	);
	const shelfIds = shelfHrefs
		.map((h) => h?.match(/\/nice-books\/(\d+)\//)?.[1])
		.filter((id) => id && /^\d{2}$/.test(id));
	// 共享标签语义由单测 getSameShelf 契约锁定，此处只断言结构
	check(
		"同架图书 ≤4 且不含自身",
		shelfIds.length > 0 && shelfIds.length <= 4 && !shelfIds.includes("01"),
		`ids=${shelfIds.join(",")}`,
	);
	check(
		"标签可点回书库带参",
		(await page
			.locator('dl a[href^="/nice-books/archive/?tag="]')
			.count()) > 0,
	);

	// 预期的 404 由旅程开始时声明的精确例外放行，错误判定继续收集到结束。
	const resp404 = await page.goto(invalidUrl, {
		waitUntil: "domcontentloaded",
	});
	check(
		"无效 id 落站级 404",
		resp404?.status() === 404,
		`status=${resp404?.status()}`,
	);

	// --- Swup 切页链路（主提示词 §39）---
	await page.goto(archiveUrl, { waitUntil: "domcontentloaded" });
	await page.waitForSelector("#nb-archive-grid li", { timeout: 15000 });
	const openDetailStep = "书库→详情经 Swup 显示所选书籍";
	const firstDetail = await runSwupStep(openDetailStep, () =>
		openFirstArchiveBook(page),
	);
	check(openDetailStep, true, firstDetail.text);

	await runSwupStep("详情→书库经 Swup 切页", () =>
		proveSwupNavigation(page, {
			action: () => page.click('header a[href="/nice-books/archive/"]'),
			...archiveDestination,
		}),
	);
	await page.waitForSelector("#nb-archive-grid li", { timeout: 8000 });
	await page.fill("#nb-search-input", "鲁迅");
	await page.waitForFunction(
		() =>
			(
				document.querySelector("#nb-result-line")?.textContent ?? ""
			).includes("符合条件"),
		null,
		{ timeout: 4000 },
	);
	check(
		"swup 返回书库后搜索仍可用（脚本重跑正常）",
		(await page.locator("#nb-archive-grid li").count()) >= 1,
	);

	const backToDetailStep = "浏览器后退经 Swup 恢复详情";
	await runSwupStep(backToDetailStep, () =>
		proveSwupNavigation(page, {
			action: () => page.goBack({ waitUntil: "domcontentloaded" }),
			...firstDetail,
		}),
	);
	check(backToDetailStep, true, firstDetail.text);

	// 重复进入后换一换无重复绑定（计数应严格 +1）
	await page.goto(new URL("/nice-books/", baseUrl).href, {
		waitUntil: "domcontentloaded",
	});
	await page.waitForSelector("#nb-hero .hero-title a", { timeout: 15000 });
	await page.click("#nb-today-shuffle");
	await page.waitForFunction(
		() =>
			(document.querySelector("#nb-hero")?.textContent ?? "").includes(
				"本次已换 1 次",
			),
		null,
		{ timeout: 5000 },
	);
	check("重复进入后换一换计数严格为 1（无重复绑定）", true);

	// --- swup 首次进入书库 + 搜索按钮（2026-09-06 书库空数据事故回归）---
	await page.goto(new URL("/nice-books/", baseUrl).href, {
		waitUntil: "domcontentloaded",
	});
	await page.waitForSelector("#nb-hero .nb-book3d", { timeout: 15000 });
	await runSwupStep("首页经 Swup 进入书库", () =>
		proveSwupNavigation(page, {
			action: () => page.click('header a[href="/nice-books/archive/"]'),
			...archiveDestination,
		}),
	);
	await page.waitForSelector("#nb-archive-grid li", { timeout: 10000 });
	check(
		"swup 首次进入书库即渲染书目（共享 main.ts 入口）",
		(await page.locator("#nb-archive-grid li").count()) === 12,
	);
	// swup 切页后页眉高亮应立刻迁移到「书库」（页眉在容器外，靠 syncHeaderNav 重算）
	await page.waitForTimeout(400);
	const navAfterSwup = await page.evaluate(() => {
		const a = document.querySelector(
			'nav[aria-label="站内导航"] a[aria-current="page"]',
		);
		const label = a?.querySelector(".nb-site-nav-label");
		return a
			? {
					label: a.textContent.trim(),
					border: label
						? getComputedStyle(label).borderBottomColor
						: null,
				}
			: null;
	});
	check(
		"swup 切页后高亮立即迁移（书库墨字+红下划线）",
		navAfterSwup?.label === "书库" &&
			navAfterSwup.border === "rgb(168, 67, 60)",
		JSON.stringify(navAfterSwup),
	);
	await page.fill("#nb-search-input", "鲁迅");
	await page.click("#nb-search-btn");
	await page.waitForFunction(
		() =>
			(
				document.querySelector("#nb-result-line")?.textContent ?? ""
			).includes("符合条件"),
		null,
		{ timeout: 4000 },
	);
	check(
		"搜索按钮立即过滤",
		(await page.locator("#nb-archive-grid li").count()) === 1,
	);
	// 搜索写入查询参数，后退仍按 Swup 原有历史记录回到未筛选的书库地址。
	await runSwupStep("筛选后书库→详情经 Swup 切页", () =>
		openFirstArchiveBook(page),
	);
	await runSwupStep("搜索后 goBack 经 Swup 返回书库", () =>
		proveSwupNavigation(page, {
			action: () => page.goBack({ waitUntil: "domcontentloaded" }),
			...archiveDestination,
		}),
	);
	await page.waitForSelector("#nb-archive-grid li", { timeout: 10000 });
	check(
		"搜索后 goBack 回书库仍渲染书目",
		(await page.locator("#nb-archive-grid li").count()) === 12,
	);

	completed = true;
} finally {
	if (browserErrors) {
		const verdict = browserErrors.judge();
		check(
			"全程无浏览器错误",
			verdict.ok,
			verdict.failures
				.map((failure) => failure.message)
				.join(" | ")
				.slice(0, 300),
		);
		console.log(
			`外部 CDN 失败 ${verdict.externalFailures.length} 项（jsDelivr 字体，本机网络抖动，不计 FAIL）`,
		);
	}
	const { total, failed } = harness.summary();
	console.log(
		`\n${total - failed.length}/${total} checks passed${completed ? "" : " (stopped early)"}`,
	);
	if (failed.length > 0) process.exitCode = 1;
	await browser.close();
}
