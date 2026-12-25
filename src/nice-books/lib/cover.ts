/**
 * 书封模块：书封路径判断与地址解析的唯一实现，以及四个独立构图的确定性程序书封。
 * 路径与身份契约见 GLOSSARY.md「书封路径」「同书信息」「同书兜底」：
 * coverUrl 只保存不含部署基路径的站内本地路径；图片书封的标记、同书信息载荷
 * 的写出与读取校验也归这里，渲染层只嵌入产物。
 */
import type { CoverIdentity } from "../types";
import { siteConfig, sitePath } from "../../config";
import { coverFamilyForId, type CoverFamily } from "./display";
import { escapeMarkup as escapeXml } from "./escape-markup";

export { COVER_FAMILY_BY_ID, coverFamilyForId } from "./display";
export type { CoverFamily } from "./display";
export type { CoverIdentity } from "../types";

/**
 * 书封路径判断：唯一实现，书目校验、渲染与测试共用。
 * 合法值仅为 null，或非空字符串且以单个 / 开头、不以 // 开头、
 * 不带当前部署基路径（`siteConfig.basePath`）。只判断字符串约定，不访问文件系统。
 */
export function isCoverPath(value: unknown): boolean {
	if (value === null) return true;
	return coverPathProblem(value) === null;
}

function coverPathProblem(value: unknown): string | null {
	if (typeof value !== "string") return "必须为字符串";
	if (value === "/" || value === "") return "不得为空路径";
	if (!value.startsWith("/")) return "必须以单个 / 开头";
	if (value.startsWith("//")) return "不得以 // 开头的协议相对地址";
	const base = siteConfig.basePath;
	if (value === base || value.startsWith(`${base}/`)) {
		return `不得包含部署基路径 ${base}（coverUrl 只保存站内本地路径）`;
	}
	return null;
}

/**
 * 书封地址解析：规范路径 → 只添加一次部署基路径的公开地址。
 * 非法输入明确抛错，不自动去前缀、不静默返回原值。
 */
export function resolveCoverUrl(path: unknown): string {
	const problem = coverPathProblem(path);
	if (problem !== null) {
		throw new Error(`coverUrl 非法（${problem}）：${String(path)}`);
	}
	return sitePath(path as string);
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

type Palette = { bg: string; fg: string; accent: string; line: string };
const PALETTES: Record<CoverFamily, readonly Palette[]> = {
	literary: [
		{ bg: "#7a302e", fg: "#f6ead3", accent: "#e2b76f", line: "#a94b3d" },
		{ bg: "#3f4d45", fg: "#f2ead6", accent: "#d6b56f", line: "#657e70" },
	],
	history: [
		{ bg: "#566044", fg: "#f5edda", accent: "#d5b46b", line: "#86906b" },
		{ bg: "#8a5a33", fg: "#f7eedc", accent: "#e0c08a", line: "#b98354" },
	],
	science: [
		{ bg: "#1e3e57", fg: "#e7f0e7", accent: "#8dc1ba", line: "#477c8e" },
		{ bg: "#263a49", fg: "#eaf0df", accent: "#d1bf72", line: "#526877" },
	],
	essay: [
		{ bg: "#d8c9aa", fg: "#302c25", accent: "#9f493d", line: "#ad9b77" },
		{ bg: "#c8d0c0", fg: "#26332d", accent: "#8b4b3f", line: "#829481" },
	],
};

function paletteFor(book: CoverIdentity): Palette {
	const idNumber = Math.abs(Number.parseInt(book.id, 10) || 0);
	const paletteIndex = (idNumber % 10) + Math.floor(idNumber / 10);
	const family = coverFamilyForId(book.id);
	return PALETTES[family][paletteIndex % PALETTES[family].length]!;
}

/** 让伪 3D 后封与书脊继承程序封面的主色。 */
export function coverShellColor(book: CoverIdentity): string {
	return paletteFor(book).bg;
}

function coverTitleLines(title: string): string[] {
	const chars = Array.from(title);
	if (chars.length <= 6) return [title];
	const mid = Math.ceil(chars.length / 2);
	let first = chars.slice(0, mid).join("");
	let second = chars.slice(mid).join("");
	while (second.startsWith("·")) {
		first += "·";
		second = second.slice(1);
	}
	return [first, second];
}

function frame(family: CoverFamily, p: Palette): string {
	switch (family) {
		case "history":
			return [
				`<rect x="16" y="18" width="268" height="414" fill="none" stroke="${p.fg}" stroke-width="1.1" opacity=".78"/>`,
				`<path d="M16 54h28M256 54h28M16 396h28M256 396h28" stroke="${p.accent}" stroke-width="2"/>`,
			].join("");
		case "science":
			return [
				`<rect x="22" y="22" width="256" height="406" fill="none" stroke="${p.fg}" stroke-width=".9" opacity=".58"/>`,
				`<path d="M22 64h256M22 386h256" stroke="${p.line}" stroke-width="1" opacity=".65"/>`,
			].join("");
		case "essay":
			return [
				`<path d="M34 34v382M34 416h232" stroke="${p.accent}" stroke-width="1.5" opacity=".8"/>`,
				`<path d="M46 34h220" stroke="${p.line}" stroke-width=".8" opacity=".75"/>`,
			].join("");
		case "literary":
		default:
			return [
				`<rect x="10.5" y="10.5" width="279" height="429" fill="none" stroke="${p.fg}" stroke-width="1.2" opacity=".82"/>`,
				`<rect x="19" y="19" width="262" height="412" fill="none" stroke="${p.fg}" stroke-width=".5" opacity=".4"/>`,
			].join("");
	}
}

function motif(family: CoverFamily, p: Palette): string {
	switch (family) {
		case "history":
			return [
				`<path d="M46 276h208M46 292h164M46 308h226M46 324h180" stroke="${p.line}" stroke-width="1" opacity=".72"/>`,
				`<path d="M58 258V338M86 258V338M114 258V338M142 258V338M170 258V338M198 258V338M226 258V338" stroke="${p.fg}" stroke-width=".55" opacity=".28"/>`,
				`<circle cx="248" cy="276" r="4" fill="${p.accent}"/><circle cx="232" cy="324" r="3" fill="${p.accent}"/>`,
			].join("");
		case "science":
			return [
				`<circle cx="150" cy="218" r="50" fill="none" stroke="${p.accent}" stroke-width="1" opacity=".72"/>`,
				`<ellipse cx="150" cy="218" rx="93" ry="25" fill="none" stroke="${p.fg}" stroke-width=".8" opacity=".48" transform="rotate(-20 150 218)"/>`,
				`<ellipse cx="150" cy="218" rx="60" ry="92" fill="none" stroke="${p.line}" stroke-width=".7" opacity=".55" transform="rotate(26 150 218)"/>`,
				`<circle cx="222" cy="192" r="3.5" fill="${p.accent}"/><circle cx="89" cy="247" r="2.5" fill="${p.accent}"/>`,
			].join("");
		case "essay":
			return [
				`<path d="M54 352c22-43 47-72 77-83 37-14 65-37 105-104" fill="none" stroke="${p.accent}" stroke-width="2" opacity=".72"/>`,
				`<path d="M55 354c30 0 53-13 76-34M148 270c25 2 48-10 69-29" fill="none" stroke="${p.fg}" stroke-width="1" opacity=".43"/>`,
				`<circle cx="131" cy="269" r="5" fill="${p.accent}" opacity=".85"/>`,
			].join("");
		case "literary":
		default:
			return [
				`<path d="M54 322c29-33 55-48 92-48s64-17 100-53" fill="none" stroke="${p.accent}" stroke-width="1.5" opacity=".7"/>`,
				`<path d="M54 338c41-28 72-26 104-28 28-2 55-15 88-43" fill="none" stroke="${p.fg}" stroke-width=".7" opacity=".35"/>`,
			].join("");
	}
}

function titleMarkup(family: CoverFamily, title: string, p: Palette): string {
	const chars = Array.from(title);
	if (family === "literary") {
		if (chars.length <= 4) {
			/* 短标题整体上收，保留原字距，给下部腰封与作者元信息留下安全区。 */
			const step = chars.length >= 4 ? 54 : 68;
			const size = chars.length >= 4 ? 50 : 60;
			const firstY = 124 - ((chars.length - 1) * step) / 2;
			return chars
				.map(
					(ch, i) =>
						`<text x="150" y="${firstY + i * step}" class="cv-title" font-size="${size}" font-weight="700" fill="${p.fg}" text-anchor="middle" dominant-baseline="central">${escapeXml(ch)}</text>`,
				)
				.join("");
		}
		const lines = coverTitleLines(title);
		const size = lines.length === 1 ? (chars.length <= 6 ? 34 : 30) : 27;
		const ys = lines.length === 1 ? [190] : [166, 208];
		return lines
			.map(
				(line, i) =>
					`<text x="150" y="${ys[i]}" class="cv-title" font-size="${size}" font-weight="700" fill="${p.fg}" text-anchor="middle">${escapeXml(line)}</text>`,
			)
			.join("");
	}

	if (family === "history") {
		const lines = coverTitleLines(title);
		return lines
			.map(
				(line, i) =>
					`<text x="46" y="${88 + i * 38}" class="cv-title" font-size="${lines.length > 1 ? 29 : 34}" font-weight="700" fill="${p.fg}" text-anchor="start">${escapeXml(line)}</text>`,
			)
			.join("");
	}

	if (family === "science") {
		const lines = coverTitleLines(title);
		return lines
			.map(
				(line, i) =>
					`<text x="150" y="${104 + i * 34}" class="cv-title" font-size="${lines.length > 1 ? 27 : 32}" font-weight="700" fill="${p.fg}" text-anchor="middle">${escapeXml(line)}</text>`,
			)
			.join("");
	}

	const lines = coverTitleLines(title);
	return lines
		.map(
			(line, i) =>
				`<text x="48" y="${88 + i * 36}" class="cv-title" font-size="${lines.length > 1 ? 28 : 34}" font-weight="700" fill="${p.fg}" text-anchor="start" letter-spacing="${lines.length === 1 ? 3 : 1}">${escapeXml(line)}</text>`,
		)
		.join("");
}

export function generateCoverSvg(book: CoverIdentity): string {
	const family = coverFamilyForId(book.id);
	const p = paletteFor(book);
	const title = book.title;
	const authorLine = book.author.join(" · ");
	const bottom = `${book.publisher} · ${book.year}`;
	const parts = [
		`<rect x="0" y="0" width="300" height="450" fill="${p.bg}"/>`,
		frame(family, p),
		motif(family, p),
		titleMarkup(family, title, p),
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
