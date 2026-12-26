/**
 * 首页卡片载荷：服务端保存每本书的完整首页标记和复用模板。
 * 浏览器只消费字符串；书封生成器仍在用户操作或图片失败时另行加载。
 */
import type { Book } from "../types";
import { bookCardHTML, heroCardHTML } from "./render";
import type { CoverHTML } from "./cover";

export interface HomeCardRecord {
	id: string;
	/** 首页初始、首次随机与后续换书需要的完整 Hero。 */
	hero: string;
	/** 推荐组整组替换需要的完整卡片外壳。 */
	card: string;
}

export const HOME_CARDS_ATTRIBUTE = "data-nb-home-cards";

export function heroCardFor(book: Book, cover: CoverHTML): string {
	return heroCardHTML(book, cover);
}

export function stampRecommendationCount(
	hero: string,
	swapCount: number,
): string {
	if (swapCount === 0) return hero;
	const marker =
		'<span class="opacity-80">· 本次已换 0 次</span>';
	const replacement = `<span class="opacity-80">· 本次已换 ${swapCount} 次</span>`;
	return hero.includes(marker)
		? hero.replace(marker, replacement)
		: hero.replace(/<\/p>/, ` ${replacement}</p>`);
}

export function setCardDelay(card: string, index: number): string {
	if (index === 0) return card;
	return card.replace(
		/(<li\b[^>]*)(>)/,
		(_match: string, opening: string, closing: string) =>
			opening.includes("nb-stagger")
				? _match
				: `${opening} nb-stagger" style="--d:${index * 45}ms"${closing}`,
	);
}

export function readHomeCards(text: string): HomeCardRecord[] | null {
	const source = text.startsWith("&") ? decodeEntities(text) : text;
	let payload: unknown;
	try {
		payload = JSON.parse(source);
	} catch {
		return null;
	}
	if (typeof payload !== "object" || payload === null) return null;
	const entries = (payload as { cards?: unknown }).cards;
	if (!Array.isArray(entries)) return null;
	const cards: HomeCardRecord[] = [];
	const ids = new Set<string>();
	for (const entry of entries) {
		if (typeof entry !== "object" || entry === null) return null;
		const { id, hero, card } = entry as Record<string, unknown>;
		if (
			typeof id !== "string" ||
			typeof hero !== "string" ||
			!hero ||
			typeof card !== "string" ||
			!card ||
			ids.has(id)
		)
			return null;
		ids.add(id);
		cards.push({ id, hero, card });
	}
	return cards;
}

function decodeEntities(value: string): string {
	return value
		.replace(/&#39;/g, "'")
		.replace(/&quot;/g, '"')
		.replace(/&gt;/g, ">")
		.replace(/&lt;/g, "<")
		.replace(/&amp;/g, "&");
}

export function homeCardsFor(
	books: readonly Book[],
	cover: CoverHTML,
): readonly HomeCardRecord[] {
	return books.map((book) => ({
		id: book.id,
		hero: heroCardFor(book, cover),
		card: bookCardHTML(book, cover),
	}));
}

/** 把载荷放入首页；浏览器不会执行 application/json。 */
export function homeCardsScript(cards: readonly HomeCardRecord[]): string {
	const payload = JSON.stringify({ cards });
	const escaped = payload
		.replaceAll("<", "\\u003c")
		.replaceAll("&", "\\u0026");
	return `<script type="application/json" ${HOME_CARDS_ATTRIBUTE}>${escaped}</script>`;
}
