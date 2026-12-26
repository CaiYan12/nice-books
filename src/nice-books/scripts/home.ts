/**
 * /nice-books/ 首页交互（契约：访问级随机；新 ≠ 当前；推荐组整组替换去重）。
 * 主书使用按需加载的 GSAP 双阶段时间线；其余反馈由 CSS/WAAPI 负责。
 */

import { pickOne, sampleUnique } from "../lib/random";
import {
	bindShuffle,
	homeCoverLoaded,
	loadHomeCover,
	prefersReducedMotion,
	readHomeCards,
	registerPageCleanup,
	qs,
} from "./shared";
import {
	cardShellFor,
	heroFor,
	type HomeCardRecord,
} from "../lib/home-cards";

const FEATURED_COUNT = 6;
const HERO_ROTATION = -1.4;
type Gsap = (typeof import("gsap"))["gsap"];

const cardPool = (cards: readonly HomeCardRecord[]): HomeCardRecord[] =>
	cards.slice();

const featuredPool = (cards: readonly HomeCardRecord[]): HomeCardRecord[] =>
	cards.filter((card) => card.f);

function heroParts(root: HTMLElement): {
	book: HTMLElement | null;
	copy: HTMLElement | null;
	title: HTMLElement | null;
	note: HTMLElement | null;
} {
	const copy =
		qs<HTMLElement>(".nb-hero-copy", root) ??
		qs<HTMLElement>("article > div", root);
	return {
		book:
			qs<HTMLElement>(".nb-hero-book", root) ??
			qs<HTMLElement>("article > a", root) ??
			qs<HTMLElement>(".nb-book3d", root),
		copy,
		title: qs<HTMLElement>(".hero-title", root),
		note:
			qs<HTMLElement>(".nb-note", root) ??
			(copy ? qs<HTMLElement>("aside", copy) : null),
	};
}

function loadGsap(): Promise<Gsap> {
	return import("gsap").then((module) => module.gsap ?? module.default);
}

export async function initHome(): Promise<void> {
	const main = qs<HTMLElement>("#nb-books-main");
	if (!main || main.dataset.nbInit) return;
	const heroCandidate = qs<HTMLElement>("#nb-hero", main);
	const gridCandidate = qs<HTMLElement>("#nb-featured-grid", main);
	if (!heroCandidate || !gridCandidate) return;
	const heroWrap = heroCandidate;
	const grid = gridCandidate;
	const cards = await readHomeCards(main);
	if (!cards || main.dataset.nbInit) return;
	(window as Window & { __nbCoverLoaded?: () => boolean }).__nbCoverLoaded =
		homeCoverLoaded;
	main.dataset.nbInit = "1";

	const abort = new AbortController();
	let disposed = false;
	let heroRun = 0;
	let heroContext: ReturnType<Gsap["context"]> | null = null;
	let heroTimeline: ReturnType<Gsap["timeline"]> | null = null;
	let resolveHeroSwap: (() => void) | null = null;
	let gsapPromise: Promise<Gsap> | null = null;
	let groupRun = 0;
	let groupAnimations: Animation[] = [];

	const ssrBookId = heroWrap.dataset.ssrBookId ?? null;
	const ssrGroupIds = cards.groupIds;
	let currentId: string | null = ssrBookId;
	let swapCount = 0;
	let group: string[] = ssrGroupIds;
	let firstShuffle = true;
	const homeCards = cardPool(cards.cards);
	const featuredCards = featuredPool(cards.cards);

	function cardFor(bookId: string): HomeCardRecord | null {
		return homeCards.find((card) => card.id === bookId) ?? null;
	}

	function renderHero(bookId: string): void {
		const card = cardFor(bookId);
		if (!card || disposed) return;
		heroWrap.innerHTML = heroFor(card, swapCount);
		currentId = card.id;
	}

	function stopHeroMotion(): void {
		heroRun += 1;
		heroTimeline?.kill();
		heroTimeline = null;
		heroContext?.revert();
		heroContext = null;
		resolveHeroSwap?.();
		resolveHeroSwap = null;
	}

	function finishContext(context: ReturnType<Gsap["context"]>): void {
		if (heroContext === context) {
			heroContext = null;
			heroTimeline = null;
		}
		context.revert();
	}

	function playHeroIntro(gsap: Gsap): void {
		if (disposed) return;
		const token = heroRun;
		const parts = heroParts(heroWrap);
		const targets = [parts.book, parts.copy].filter(
			(el): el is HTMLElement => el !== null,
		);
		if (targets.length === 0 || prefersReducedMotion()) return;
		const context = gsap.context(() => {
			if (parts.book) gsap.set(parts.book, { transition: "none" });
			heroTimeline = gsap.timeline({
				onComplete: () => {
					if (token === heroRun && !disposed) finishContext(context);
				},
			});
			heroTimeline.fromTo(
				parts.book,
				{ autoAlpha: 0, y: 16, rotation: -2 },
				{
					autoAlpha: 1,
					y: 0,
					rotation: HERO_ROTATION,
					duration: 0.32,
					ease: "power3.out",
				},
			);
			if (parts.copy) {
				heroTimeline.fromTo(
					parts.copy,
					{ autoAlpha: 0, y: 10 },
					{ autoAlpha: 1, y: 0, duration: 0.26, ease: "power3.out" },
					"-=0.2",
				);
			}
			if (parts.note) {
				heroTimeline.fromTo(
					parts.note,
					{ autoAlpha: 0, y: 8 },
					{ autoAlpha: 1, y: 0, duration: 0.18, ease: "power3.out" },
					"-=0.12",
				);
			}
		}, heroWrap);
		heroContext = context;
	}

	function swapHero(bookId: string, gsap: Gsap): Promise<void> {
		const oldParts = heroParts(heroWrap);
		stopHeroMotion();
		const token = ++heroRun;
		return new Promise((resolve) => {
			resolveHeroSwap = resolve;
			const oldContext = gsap.context(() => {
				if (oldParts.book)
					gsap.set(oldParts.book, { transition: "none" });
				heroTimeline = gsap.timeline({
					onComplete: () => {
						oldContext.revert();
						if (disposed || token !== heroRun) {
							resolveHeroSwap = null;
							resolve();
							return;
						}
						renderHero(bookId);
						const nextParts = heroParts(heroWrap);
						const nextContext = gsap.context(() => {
							if (nextParts.book)
								gsap.set(nextParts.book, {
									transition: "none",
								});
							heroTimeline = gsap.timeline({
								onComplete: () => {
									finishContext(nextContext);
									resolveHeroSwap = null;
									resolve();
								},
							});
							heroTimeline.fromTo(
								nextParts.book,
								{ autoAlpha: 0, y: -16, rotation: 2 },
								{
									autoAlpha: 1,
									y: 0,
									rotation: HERO_ROTATION,
									duration: 0.24,
									ease: "power3.out",
								},
							);
							if (nextParts.copy) {
								heroTimeline.fromTo(
									nextParts.copy,
									{ autoAlpha: 0, x: -10 },
									{
										autoAlpha: 1,
										x: 0,
										duration: 0.22,
										ease: "power3.out",
									},
									0.02,
								);
							}
							if (nextParts.note) {
								heroTimeline.fromTo(
									nextParts.note,
									{ autoAlpha: 0, y: 8 },
									{
										autoAlpha: 1,
										y: 0,
										duration: 0.18,
										ease: "power3.out",
									},
									0.06,
								);
							}
						}, heroWrap);
						heroContext = nextContext;
					},
				});
				if (oldParts.book)
					heroTimeline.to(oldParts.book, {
						autoAlpha: 0,
						y: -12,
						rotation: -2,
						duration: 0.18,
						ease: "power2.out",
					});
				if (oldParts.copy)
					heroTimeline.to(
						oldParts.copy,
						{
							autoAlpha: 0,
							x: 8,
							duration: 0.18,
							ease: "power2.out",
						},
						"<",
					);
			}, heroWrap);
			heroContext = oldContext;
		});
	}

	function getGsap(): Promise<Gsap> {
		gsapPromise ??= loadGsap();
		return gsapPromise;
	}

	let swapping = false;
	async function shuffleHero(): Promise<void> {
		if (swapping || disposed) return;
		swapping = true;
		// 首次换书的文字更新早于 GSAP 收尾；从点击起就预取同一书封模块。
		const coverReady = loadHomeCover().catch(() => null);
		const next = firstShuffle
			? homeCards.find((card) => card.id !== ssrBookId)!
			: pickOne(homeCards, currentId);
		firstShuffle = false;
		swapCount += 1;
		try {
			if (prefersReducedMotion()) {
				renderHero(next.id);
				const token = heroRun;
				void loadHomeCover().then(
					() => {
						if (!disposed && token === heroRun) renderHero(next.id);
					},
					() => undefined,
				);
				return;
			}
			const [gsap] = await Promise.all([getGsap(), coverReady]);
			if (!disposed) await swapHero(next.id, gsap);
		} catch (error) {
			console.warn("[nice-books] 主书动效不可用，直接替换：", error);
			if (!disposed) renderHero(next.id);
		} finally {
			swapping = false;
		}
	}

	async function renderGroup(
		groupIds: string[],
		spread: boolean,
	): Promise<void> {
		const run = groupRun;
		if (disposed || abort.signal.aborted || run !== groupRun) return;
		grid.innerHTML = groupIds
			.map((id, i) => {
				const card = cardFor(id);
				if (!card) return "";
				return cardShellFor(card, spread && i > 0 ? i * 45 : undefined);
			})
			.join("");
		group = groupIds;
	}

	async function shuffleGroup(): Promise<void> {
		const token = ++groupRun;
		for (const animation of grid.getAnimations({ subtree: true }))
			animation.cancel();
		groupAnimations = [];
		const next = sampleUnique(featuredCards, FEATURED_COUNT, group);
		if (prefersReducedMotion()) {
			await renderGroup(
				next.map((b) => b.id),
				false,
			);
			return;
		}
		const oldCards = Array.from(grid.children).filter(
			(child): child is HTMLElement => child instanceof HTMLElement,
		);
		groupAnimations = oldCards.map((card) =>
			card.animate(
				[
					{ opacity: 1, transform: "translateY(0)" },
					{ opacity: 0, transform: "translateY(-4px)" },
				],
				{
					duration: 120,
					easing: "cubic-bezier(0.23, 1, 0.32, 1)",
					fill: "forwards",
				},
			),
		);
		await Promise.allSettled(
			groupAnimations.map((animation) => animation.finished),
		);
		if (disposed || token !== groupRun) return;
		// 只重绘卡片内容与延迟；保留旧节点的入场动画，避免首卡重播。
		next.forEach((record, index) => {
			const current = grid.children[index];
			const nextMarkup = cardShellFor(
				record,
				index > 0 ? index * 45 : undefined,
			);
			if (!current) {
				grid.insertAdjacentHTML("beforeend", nextMarkup);
				return;
			}
			const parser = new DOMParser().parseFromString(
				nextMarkup,
				"text/html",
			);
			const replacement = parser.querySelector("li");
			if (!replacement) return;
			current.className = replacement.className;
			(current as HTMLElement).style.setProperty(
				"--d",
				replacement.style.getPropertyValue("--d"),
			);
			if (current.innerHTML !== replacement.innerHTML) {
				current.innerHTML = replacement.innerHTML;
			}
		});
		group = next.map((b) => b.id);
		if (disposed || token !== groupRun) return;
		groupAnimations = grid.getAnimations({ subtree: true });
		await Promise.allSettled(
			groupAnimations.map((animation) => animation.finished),
		);
		groupAnimations = [];
	}

	const first = pickOne(homeCards, ssrBookId);
	renderHero(first.id);
	void renderGroup(
		sampleUnique(featuredCards, FEATURED_COUNT, ssrGroupIds).map(
			(b) => b.id,
		),
		true,
	)
		.then(() => {
			if (disposed) return;
			groupAnimations = grid.getAnimations({ subtree: true });
		})
		.catch((error) => {
			if (!disposed)
				console.error("[nice-books] 推荐组重绘失败：", error);
		});

	// 预热 chunk，首次点击无需附加人为等待；首入编排总时长约 430ms。
	void getGsap()
		.then((gsap) => playHeroIntro(gsap))
		.catch(() => undefined);
	const todayButtons = [
		qs<HTMLButtonElement>("#nb-today-shuffle", main),
		qs<HTMLButtonElement>("#nb-intro-shuffle", main),
	];
	bindShuffle(todayButtons, shuffleHero, {
		loadingText: "换书中…",
		signal: abort.signal,
	});
	bindShuffle(
		[qs<HTMLButtonElement>("#nb-featured-shuffle", main)],
		shuffleGroup,
		{ loadingText: "换一批中…", signal: abort.signal },
	);

	registerPageCleanup(() => {
		disposed = true;
		abort.abort();
		groupRun += 1;
		for (const animation of grid.getAnimations({ subtree: true }))
			animation.cancel();
		for (const animation of groupAnimations) animation.cancel();
		groupAnimations = [];
		stopHeroMotion();
		delete main.dataset.nbInit;
	});
}
