// 同书兜底：从失败图片的标记读取载荷并重建原书 SVG；无效载荷一律不兜底。
import test from "node:test";
import assert from "node:assert/strict";
import {
	coverImageHTML,
	coverSvgFromImage,
	generateCoverSvg,
	readCoverIdentity,
} from "./cover";
import { books } from "../data/books";

/** 属性值 → 浏览器解码后的值。 */
function decodeAttribute(value: string): string {
	return value
		.replace(/&#39;/g, "'")
		.replace(/&quot;/g, '"')
		.replace(/&gt;/g, ">")
		.replace(/&lt;/g, "<")
		.replace(/&amp;/g, "&");
}

/** 模拟浏览器把真实写出的图片标记还原成 attribute 读取函数。 */
function attributesOf(markup: string): (name: string) => string | null {
	const attributes = new Map<string, string>();
	for (const match of markup.matchAll(/ ([a-zA-Z][\w-]*)(?:="([^"]*)")?/g)) {
		attributes.set(match[1]!, decodeAttribute(match[2] ?? ""));
	}
	return (name) => attributes.get(name) ?? null;
}

const base = {
	id: "01",
	title: "百年孤独",
	author: ["加西亚·马尔克斯", "范晔 译"],
	publisher: "南海出版公司",
	year: 2011,
};

test("从真实写出的图片标记重建原书 SVG，与直接程序化生成逐字一致", () => {
	const get = attributesOf(coverImageHTML(base, "/nice-books/covers/01.jpg"));
	const svg = coverSvgFromImage(get);
	assert.equal(svg, generateCoverSvg(base));
	assert.match(svg!, /viewBox="0 0 300 450"/);
	assert.ok(svg!.includes("《百年孤独》封面"));
});

test("所有 70 本书：真实图片标记的同书兜底与程序化书封逐字一致", () => {
	for (const book of books) {
		const identity = {
			id: book.id,
			title: book.title,
			author: book.author,
			publisher: book.publisher,
			year: book.firstEdition.year,
		};
		const get = attributesOf(
			coverImageHTML(identity, `/nice-books/covers/${book.id}.jpg`),
		);
		assert.equal(coverSvgFromImage(get), generateCoverSvg(identity), book.id);
	}
});

test("缺失 data-nb-cover-book 时不兜底", () => {
	const get = attributesOf('<img src="/x.jpg" data-nb-cover width="300">');
	assert.equal(coverSvgFromImage(get), null);
});

test("非法 JSON 不兜底", () => {
	for (const raw of ["", "{", "not json", "[]", "null", "42", '"百年孤独"']) {
		const get = (name: string) =>
			name === "data-nb-cover-book" ? raw : name === "data-nb-cover" ? "" : null;
		assert.equal(coverSvgFromImage(get), null, raw);
	}
});

test("字段缺失、类型错误、纯空白字段、空作者数组、空字符串作者与越界年份均不兜底", () => {
	const broken: unknown[] = [
		// 缺字段、类型错误、空作者数组、空字符串作者与非整数年份。
		{},
		{ ...base, id: undefined },
		{ ...base, title: undefined },
		{ ...base, publisher: undefined },
		{ ...base, author: undefined },
		{ ...base, year: undefined },
		{ ...base, id: 1 },
		{ ...base, title: null },
		{ ...base, publisher: ["南海出版公司"] },
		{ ...base, author: "加西亚·马尔克斯" },
		{ ...base, author: [] },
		{ ...base, author: [""] },
		{ ...base, author: ["加西亚·马尔克斯", ""] },
		{ ...base, author: [1, 2] },
		{ ...base, year: "2011" },
		{ ...base, year: 2011.5 },
		// 纯空白字符串去空白后为空，不算有效书目信息。
		{ ...base, id: "  " },
		{ ...base, id: "\t" },
		{ ...base, title: "\u3000" },
		{ ...base, publisher: " \n " },
		// 年份必须是 1000–3000 之间的整数：0、负数、越界（含 NaN）一律无效。
		{ ...base, year: 0 },
		{ ...base, year: -1 },
		{ ...base, year: 999 },
		{ ...base, year: 3001 },
		{ ...base, year: Number.NaN },
		{ ...base, year: Number.POSITIVE_INFINITY },
	];
	for (const payload of broken) {
		const encoded = JSON.stringify(payload);
		const get = (name: string) =>
			name === "data-nb-cover-book" ? encoded : name === "data-nb-cover" ? "" : null;
		assert.equal(coverSvgFromImage(get), null, encoded);
		assert.equal(readCoverIdentity(encoded), null, encoded);
	}
});

test("年份边界 1000 与 3000、带首尾空白的有效字段仍然兜底（收严不放宽）", () => {
	for (const payload of [
		{ ...base, year: 1000 },
		{ ...base, year: 3000 },
		{ ...base, id: " 01 ", title: " 百年孤独 " },
	]) {
		const encoded = JSON.stringify(payload);
		const get = (name: string) =>
			name === "data-nb-cover-book" ? encoded : name === "data-nb-cover" ? "" : null;
		const identity = readCoverIdentity(encoded);
		assert.notEqual(identity, null, encoded);
		assert.equal(identity!.year, payload.year, encoded);
		assert.equal(coverSvgFromImage(get), generateCoverSvg(identity!), encoded);
	}
});

test("作者名含 · 与 HTML 特殊字符经载荷无损还原", () => {
	const identity = {
		id: "42",
		title: '汤姆 <&> "斯托帕德"',
		author: ["汤姆·斯托帕德 · 导言", "A&B <译>"],
		publisher: 'O\'Reilly "Press"',
		year: 2001,
	};
	const get = attributesOf(coverImageHTML(identity, "/nice-books/covers/42.jpg"));
	assert.equal(coverSvgFromImage(get), generateCoverSvg(identity));
});
