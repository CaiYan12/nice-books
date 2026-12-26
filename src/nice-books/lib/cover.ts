/**
 * 书封模块：书封路径判断与地址解析的唯一实现，以及四个独立构图的确定性程序书封。
 * 路径与身份契约见 GLOSSARY.md「书封路径」「同书信息」「同书兜底」：
 * coverUrl 只保存不含部署基路径的站内本地路径；图片书封的标记、同书信息载荷
 * 的写出与读取校验也归这里，渲染层只嵌入产物。
 */
import type { CoverIdentity } from "../types";
import { coverFamilyForId, type CoverFamily } from "./display";
import { escapeMarkup as escapeXml } from "./escape-markup";
import { resolveCoverUrl } from "./cover-path";
import {
	coverFrameMarkup,
	coverMotifMarkup,
	coverPaletteFor,
	coverTitleMarkup,
	type Palette,
} from "./cover-art";

export { COVER_FAMILY_BY_ID, coverFamilyForId } from "./display";
export type { CoverFamily } from "./display";
export type { CoverIdentity } from "../types";

/** 书封内部所需的图片地址；同书信息本身仍不携带 coverUrl。 */
export type CoverUrlInput = string | null;

/** 客户端书卡只学习这个小接口，内部 SVG 生成保持在按需 chunk。 */
export interface CoverHTML {
	inner(book: CoverIdentity, coverUrl: CoverUrlInput): string;
	shellColorStyle(book: CoverIdentity): string;
}

/** 图片书封的结构化载荷属性名（与共享标记 data-nb-cover 成对出现）。 */
export const COVER_PAYLOAD_ATTRIBUTE = "data-nb-cover-book";

/**
 * 同书信息 → `data-nb-cover-book` 属性值：恰好五项、无版本号；
 * 同时完成 JSON 序列化与 HTML 属性转义。
 */
export function encodeCoverIdentity(book: CoverIdentity): string {
	return escapeXml(
		JSON.stringify({
			id: book.id,
			title: book.title,
			author: book.author,
			publisher: book.publisher,
			year: book.year,
		}),
	);
}

function isNonBlankString(value: unknown): boolean {
	return typeof value === "string" && value.trim().length > 0;
}

/**
 * 同书信息的合法年份区间：书籍首版年份是四位数公历年份，0、负数、小数与
 * 超出区间的值都说明载荷被篡改或写错，不兜底。
 */
export const YEAR_MIN = 1000;
export const YEAR_MAX = 3000;

function isPlausibleYear(value: unknown): value is number {
	return (
		typeof value === "number" &&
		Number.isInteger(value) &&
		value >= YEAR_MIN &&
		value <= YEAR_MAX
	);
}

/**
 * `data-nb-cover-book` 属性值 → 同书信息；不是有效同书信息时返回 null。
 * 五项逐项校验：id/title/publisher 去空白后非空、author 为非空且元素去空白后非空的
 * 字符串数组、year 为 1000–3000 之间的整数。通过校验即直接返回同书信息，
 * 调用方无需再次解析。
 */
export function readCoverIdentity(encoded: unknown): CoverIdentity | null {
	if (typeof encoded !== "string") return null;
	let parsed: unknown;
	try {
		parsed = JSON.parse(encoded);
	} catch {
		return null;
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
		return null;
	const identity = parsed as Record<string, unknown>;
	if (
		!isNonBlankString(identity.id) ||
		!isNonBlankString(identity.title) ||
		!isNonBlankString(identity.publisher) ||
		!Array.isArray(identity.author) ||
		identity.author.length === 0 ||
		!identity.author.every(isNonBlankString) ||
		!isPlausibleYear(identity.year)
	) {
		return null;
	}
	// 只取五项：载荷里的其他字段不进入同书信息。校验已收窄到 string / string[] / number。
	const { id, title, author, publisher, year } = identity as {
		id: string;
		title: string;
		author: string[];
		publisher: string;
		year: number;
	};
	return { id, title, author, publisher, year };
}

function paletteFor(book: CoverIdentity): Palette {
	return coverPaletteFor(book);
}

/** 让伪 3D 后封与书脊继承程序封面的主色。 */
export function coverShellColor(book: CoverIdentity): string {
	return paletteFor(book).bg;
}

/** 渲染器在客户端重绘时使用：封面内部与程序化外壳颜色同源。 */
export const coverHTML: CoverHTML = {
	inner(book, coverUrl) {
		return coverUrl
			? coverImageHTML(book, resolveCoverUrl(coverUrl))
			: generateCoverSvg(book);
	},
	shellColorStyle(book) {
		return `--book-cover-color:${coverShellColor(book)}`;
	},
};

export function generateCoverSvg(book: CoverIdentity): string {
	const family = coverFamilyForId(book.id);
	const p = paletteFor(book);
	const title = book.title;
	const authorLine = book.author.join(" · ");
	const bottom = `${book.publisher} · ${book.year}`;
	const parts = [
		`<rect x="0" y="0" width="300" height="450" fill="${p.bg}"/>`,
		coverFrameMarkup(family, p),
		coverMotifMarkup(family, p),
		coverTitleMarkup(family, title, p),
		`<line x1="112" y1="350" x2="188" y2="350" stroke="${p.accent}" stroke-width="2" opacity=".85"/>`,
		`<text x="150" y="378" class="cv-meta cv-author" font-size="13.5" fill="${p.fg}" opacity="1" text-anchor="middle">${escapeXml(authorLine)}</text>`,
		`<text x="150" y="414" class="cv-meta cv-imprint" font-size="13" letter-spacing=".5" fill="${p.fg}" opacity="1" text-anchor="middle">${escapeXml(bottom.length > 20 ? book.publisher : bottom)}</text>`,
	].join("");
	return `<svg viewBox="0 0 300 450" role="img" aria-label="《${escapeXml(title)}》封面">${parts}</svg>`;
}

/**
 * 图片书封标记：共享标记 `data-nb-cover` 加单一结构化载荷 `data-nb-cover-book`。
 * 图片地址由调用方给出（已解析的公开地址），这里只负责标记与转义。
 */
export function coverImageHTML(book: CoverIdentity, src: string): string {
	return (
		`<img src="${escapeXml(src)}" alt="《${escapeXml(book.title)}》封面" width="300" height="450" loading="lazy" decoding="async" class="h-full w-full object-contain"` +
		` data-nb-cover ${COVER_PAYLOAD_ATTRIBUTE}="${encodeCoverIdentity(book)}">`
	);
}

/** 读取被标记元素的单个 HTML 属性（浏览器解码后的值）。 */
export type CoverAttributeReader = (name: string) => string | null;

/**
 * 同书兜底：从失败图片读出有效载荷并重建原书程序化书封。
 * 载荷缺失或无效时返回 null——监听器据此保持失败图片原样，不猜测、不借用其他书。
 */
export function coverSvgFromImage(read: CoverAttributeReader): string | null {
	if (read("data-nb-cover") === null) return null;
	const identity = readCoverIdentity(read(COVER_PAYLOAD_ATTRIBUTE));
	if (identity === null) return null;
	return generateCoverSvg(identity);
}
