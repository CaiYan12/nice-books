/**
 * Nice Books 客户端共享工具。
 * 约定（应对 swup）：页面初始化 =「模块顶层直接 init + astro:page-load 重跑
 * + main 内 dataset 守卫 + 目标元素缺失早退」；document 级监听只在模块
 * 顶层注册一次，handler 内自行检查元素存在。
 */

import { siteConfig } from "../../config";
import { decodeHomeCards, type HomeCardPayload } from "../lib/home-cards";

export function qs<T extends Element = HTMLElement>(
	sel: string,
	root: ParentNode = document,
): T | null {
	return root.querySelector<T>(sel);
}

export function qsa<T extends Element = Element>(
	sel: string,
	root: ParentNode = document,
): T[] {
	return Array.from(root.querySelectorAll<T>(sel));
}

/* ---------- 页眉导航高亮（swup 切页后由 main.ts 的 init 周期调用）----------
 * 页眉在 swup 容器外不随切页替换，高亮必须客户端重算。
 * 色类互斥拼接（Tailwind 冲突教训 ×3）。类常量由 SiteHeader.astro 共用。 */
export const NAV_BASE =
	"nb-site-nav-link inline-flex min-h-11 items-center text-[14px] no-underline transition-colors duration-150 max-[640px]:text-[13px]";
export const NAV_ACTIVE = "text-nb-ink";
export const NAV_IDLE = "text-nb-ink-soft hover:text-nb-blue";

export function syncHeaderNav(): void {
	const path = window.location.pathname;
	const projectPath = path.startsWith(`${siteConfig.basePath}/`)
		? path.slice(siteConfig.basePath.length + 1)
		: null;
	// 详情页归入「书库」高亮分支；项目路径之外及独立 404 不高亮。
	const current = document.querySelector("[data-nb-not-found]")
		? null
		: projectPath === ""
			? "home"
			: projectPath === "archive/" || /^\d+\/?$/.test(projectPath ?? "")
				? "archive"
				: null;
	qs('nav[aria-label="站内导航"]')
		?.querySelectorAll<HTMLAnchorElement>("a[data-nb-nav]")
		.forEach((a) => {
			const key = a.dataset.nbNav;
			if (key === "external") return;
			const isActive = key !== null && key === current;
			a.className = `${NAV_BASE} ${isActive ? NAV_ACTIVE : NAV_IDLE}`;
			if (isActive) a.setAttribute("aria-current", "page");
			else a.removeAttribute("aria-current");
		});
}

/**
 * 减少动效判定：**转发**站内唯一判定点，不再自带一份实现（票 #134/T7 收敛）。
 *
 * 原先这里有一份逐字相同的本地副本（连同 home.ts 三处直接写的 matchMedia 查询），
 * 判定点一旦分裂，改语义（比如加监听）就会漏掉某几处。保留这个导出名只是为了
 * 让既有调用方（archive.ts）的导入路径不变。
 */
export { prefersReducedMotion } from "../../utils/runtime/reduced-motion";

export { esc } from "../lib/render";

let coverHTMLRequest: Promise<import("../lib/cover").CoverHTML> | null =
	null;
let homeCoverRequest: Promise<import("../lib/cover").CoverHTML> | null = null;

/** 首次首页换书或书库重绘时取书封构造器；失败兜底复用同一份动态模块。 */
export function loadCoverHTML(): Promise<import("../lib/cover").CoverHTML> {
	coverHTMLRequest ??= import("../lib/cover").then(
		(module) => module.coverHTML,
		(error) => {
			coverHTMLRequest = null;
			throw error;
		},
	);
	return coverHTMLRequest;
}

/** 首页换书从同一模块取得图片兜底与封面外壳颜色。 */
export function loadHomeCover(): Promise<import("../lib/cover").CoverHTML> {
	homeCoverRequest ??= loadCoverHTML().catch((error) => {
		homeCoverRequest = null;
		throw error;
	});
	return homeCoverRequest;
}

export function homeCoverLoaded(): boolean {
	return homeCoverRequest !== null;
}

/** 只读测试探针：不预取模块，只报告是否已被页面实际加载。 */
export function coverModuleLoaded(): boolean {
	return coverHTMLRequest !== null;
}

export type HomeCard = HomeCardPayload["cards"][number];
export type HomeCards = HomeCardPayload;

const HOME_CARD_ATTRIBUTE = "data-nb-home-cards";

/**
 * 读取首页服务端卡片。解析失败返回 null，由调用方保留服务端初始内容，
 * 而不是用不完整模板破坏页面。
 */
export async function readHomeCards(main: HTMLElement): Promise<HomeCards | null> {
	const node = qs<HTMLScriptElement>(`[${HOME_CARD_ATTRIBUTE}]`, main);
	if (!node) return null;
	return decodeHomeCards(node, browserGzipCodec);
}

const browserGzipCodec = {
	encode: (value: string) => value,
	async decode(value: string): Promise<string> {
		const binary = atob(value);
		const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
		const stream = new Blob([bytes])
			.stream()
			.pipeThrough(new DecompressionStream("gzip"));
		return new Response(stream).text();
	},
};

/* 当前 Swup 页面注册的资源清理器。astro:before-swap 在 main 被替换前触发，
 * 所有 books 页面脚本都通过这里取消请求、计时器与动画。 */
const pageCleanups = new Set<() => void>();
let pageCleanupBound = false;

function ensurePageCleanupListener(): void {
	if (pageCleanupBound) return;
	pageCleanupBound = true;
	document.addEventListener("astro:before-swap", () => {
		const cleanups = Array.from(pageCleanups);
		pageCleanups.clear();
		for (const cleanup of cleanups) cleanup();
	});
}

export function registerPageCleanup(cleanup: () => void): () => void {
	ensurePageCleanupListener();
	pageCleanups.add(cleanup);
	return () => pageCleanups.delete(cleanup);
}

function ensureShuffleLabel(btn: HTMLButtonElement): HTMLElement {
	const current = btn.querySelector<HTMLElement>("[data-nb-shuffle-label]");
	if (current) return current;
	const label = document.createElement("span");
	label.dataset.nbShuffleLabel = "";
	label.textContent =
		Array.from(btn.childNodes)
			.filter((node) => node.nodeType === Node.TEXT_NODE)
			.map((node) => node.textContent ?? "")
			.join("")
			.trim() || "换一换";
	for (const node of Array.from(btn.childNodes)) {
		if (node.nodeType === Node.TEXT_NODE) node.remove();
	}
	btn.append(label);
	return label;
}

function setShuffleBusy(
	buttons: HTMLButtonElement[],
	busy: boolean,
	loadingText: string,
): void {
	for (const btn of buttons) {
		const label = ensureShuffleLabel(btn);
		btn.disabled = busy;
		btn.classList.toggle("is-loading", busy);
		if (busy) {
			btn.setAttribute("aria-busy", "true");
			label.textContent = loadingText;
		} else {
			btn.removeAttribute("aria-busy");
			label.textContent = "换一换";
		}
	}
}

/**
 * 绑定一个独立的换书/换组忙碌组。替换函数立即开始，动画或请求完成后
 * 通过 finally 恢复按钮，避免人为延迟掩盖真实交互时序。
 */
export function bindShuffle(
	btns: Array<HTMLButtonElement | null>,
	fire: () => void | Promise<void>,
	opts?: { loadingText?: string; signal?: AbortSignal },
): void {
	const buttons = btns.filter(
		(btn): btn is HTMLButtonElement => btn !== null,
	);
	if (buttons.length === 0) return;
	const loadingText = opts?.loadingText ?? "换一换";
	for (const btn of buttons) ensureShuffleLabel(btn);
	let busy = false;
	const run = () => {
		if (busy) return;
		busy = true;
		setShuffleBusy(buttons, true, loadingText);
		Promise.resolve()
			.then(() => fire())
			.catch((error) => {
				console.error("[nice-books] 换一换失败：", error);
			})
			.finally(() => {
				busy = false;
				setShuffleBusy(buttons, false, loadingText);
			});
	};
	for (const btn of buttons) {
		btn.addEventListener("click", run, { signal: opts?.signal });
	}
}

/**
 * 同书兜底（GLOSSARY.md「同书兜底」）：捕获阶段监听 img error，只识别共享标记
 * data-nb-cover，并把读取载荷、校验与重建全部委托给书封模块；这里不读同书字段、
 * 不拼生成参数。兜底能力只在首次图片失败时动态导入，页面初始化不承担该成本。
 * document 级监听只在模块顶层注册（本模块被页面脚本导入一次即注册一次）。
 */
let coverFallbackBound = false;
export function bindCoverFallback(): void {
	if (coverFallbackBound) return;
	coverFallbackBound = true;
	document.addEventListener(
		"error",
		(event) => {
			const target = event.target;
			if (
				!(target instanceof HTMLImageElement) ||
				!target.hasAttribute("data-nb-cover")
			)
				return;
			// 惰性导入：只有真正发生图片失败才加载兜底能力。
			void import("../lib/cover").then(({ coverSvgFromImage }) => {
				if (!target.isConnected) return;
				const svg = coverSvgFromImage((name) => target.getAttribute(name));
				if (svg === null) return;
				target.outerHTML = svg;
			});
		},
		true,
	);
}
