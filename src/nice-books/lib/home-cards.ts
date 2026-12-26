/** 首页卡片载荷：去重后的书目字段、封面数据与推荐组 ID。 */
import type { Book, CoverIdentity } from "../types";
import type { HomeCoverArt, HomePayloadCodec } from "./home-cover";
import { bookCardHTML, heroCardHTML, type CoverHTML } from "./render";

export type { HomeCoverArt } from "./home-cover";

export const HOME_CARDS_ATTRIBUTE = "data-nb-home-cards";

export interface HomeCardRecord {
	id: string;
	t: string;
	a: string[];
	p: string;
	y: number;
	e: string;
	d: string;
	r: string;
	f: boolean;
	g: string[];
	c: HomeCoverArt;
}

export interface HomeCardPayload {
	cards: HomeCardRecord[];
	groupIds: string[];
}

export function cardShellFor(record: HomeCardRecord, delayMs?: number): string {
	return bookCardHTML(bookFor(record), coverFor(record), delayMs);
}

export function heroFor(record: HomeCardRecord, swapCount = 0): string {
	return heroCardHTML(bookFor(record), coverFor(record), swapCount);
}

function bookFor(record: HomeCardRecord): Book {
	return {
		id: record.id,
		title: record.t,
		author: record.a,
		publisher: record.p,
		firstEdition: { year: record.y, edition: record.e },
		coverUrl: null,
		description: record.d,
		recommendationReason: record.r,
		excerpts: [],
		tags: record.g,
		featured: record.f,
	};
}

function coverFor(record: HomeCardRecord): CoverHTML {
	const art = record.c;
	return {
		inner: () =>
			`<svg viewBox="0 0 300 450" role="img" aria-label="《${escapeMarkup(record.t)}》封面"><rect x="0" y="0" width="300" height="450" fill="${art.k}"/>${art.b}${art.t}<line x1="112" y1="350" x2="188" y2="350" stroke="${art.a}" stroke-width="2" opacity=".85"/><text x="150" y="378" class="cv-meta cv-author" font-size="13.5" fill="${art.g}" opacity="1" text-anchor="middle">${escapeMarkup(record.a.join(" · "))}</text><text x="150" y="414" class="cv-meta cv-imprint" font-size="13" letter-spacing=".5" fill="${art.g}" opacity="1" text-anchor="middle">${escapeMarkup(`${record.p} · ${record.y}`)}</text></svg>`,
		shellColorStyle: () => `--book-cover-color:${art.k}`,
	};
}

export function homeCardsFor(
	books: readonly Book[],
	art: (book: CoverIdentity) => HomeCoverArt,
): HomeCardPayload {
	return {
		cards: books.map((book) => {
			const source = art({
				id: book.id,
				title: book.title,
				author: book.author,
				publisher: book.publisher,
				year: book.firstEdition.year,
			});
			return {
				id: book.id,
				t: book.title,
				a: book.author,
				p: book.publisher,
				y: book.firstEdition.year,
				e: book.firstEdition.edition,
				d: book.description,
				r: book.recommendationReason,
				f: book.featured,
				g: book.tags,
				c: source,
			};
		}),
		groupIds: books
			.filter((book) => book.featured)
			.slice(0, 6)
			.map((book) => book.id),
	};
}

export function homeCardsScript(
	payload: HomeCardPayload,
	codec: HomePayloadCodec,
): string {
	const data = JSON.stringify(payload);
	const base64 = codec.encode(data);
	return `<script type="application/json" data-nb-home-cards data-encoding="gzip-base64">${base64}</script>`;
}

export async function decodeHomeCards(
	node: HTMLElement,
	codec: HomePayloadCodec,
): Promise<HomeCardPayload | null> {
	if (node.getAttribute("data-encoding") !== "gzip-base64") return null;
	try {
		return readHomeCards(await codec.decode(node.textContent?.trim() ?? ""));
	} catch {
		return null;
	}
}

export function readHomeCards(text: string): HomeCardPayload | null {
	let payload: unknown;
	try {
		payload = JSON.parse(text);
	} catch {
		return null;
	}
	if (typeof payload !== "object" || payload === null) return null;
	const data = payload as Partial<HomeCardPayload>;
	if (
		!Array.isArray(data.cards) ||
		!Array.isArray(data.groupIds) ||
		!data.groupIds.every((id) => typeof id === "string")
	)
		return null;
	const ids = new Set<string>();
	for (const card of data.cards) {
		if (
			typeof card !== "object" ||
			card === null ||
			typeof card.id !== "string" ||
			!card.id ||
			typeof card.t !== "string" ||
			!card.t ||
			!Array.isArray(card.a) ||
			card.a.length === 0 ||
			!card.a.every((author) => typeof author === "string") ||
			typeof card.p !== "string" ||
			typeof card.y !== "number" ||
			typeof card.e !== "string" ||
			typeof card.d !== "string" ||
			!card.d ||
			typeof card.r !== "string" ||
			!card.r ||
			typeof card.f !== "boolean" ||
			!Array.isArray(card.g) ||
			!card.g.every((tag) => typeof tag === "string") ||
			typeof card.c !== "object" ||
			card.c === null ||
			typeof card.c.k !== "string" ||
			typeof card.c.g !== "string" ||
			typeof card.c.a !== "string" ||
			typeof card.c.b !== "string" ||
			typeof card.c.t !== "string" ||
			!card.c.t ||
			ids.has(card.id)
		)
			return null;
		ids.add(card.id);
	}
	return data as HomeCardPayload;
}

function escapeMarkup(value: string): string {
	return String(value ?? "")
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}
