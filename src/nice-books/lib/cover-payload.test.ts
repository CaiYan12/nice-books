// 图片书封的内部载荷：书封模块写出 data-nb-cover-book，读取端无损还原同书信息。
import test from "node:test";
import assert from "node:assert/strict";
import { coverImageHTML, readCoverIdentity } from "./cover";
import type { CoverIdentity } from "../types";

/** 从图片标记取出单个属性值（属性之间以空格分隔，值用双引号里已转义）。 */
function attributeOf(markup: string, name: string): string | null {
	const match = markup.match(new RegExp(`${name}="([^"]*)"`));
	return match ? match[1]! : null;
}

/** 模拟浏览器读取 HTML 属性：转义在解析时还原，这里用最小实现照做。 */
function unescapeAttribute(value: string): string {
	return value
		.replace(/&#39;/g, "'")
		.replace(/&quot;/g, '"')
		.replace(/&gt;/g, ">")
		.replace(/&lt;/g, "<")
		.replace(/&amp;/g, "&");
}

const 百年孤独: CoverIdentity = {
	id: "01",
	title: "百年孤独",
	author: ["加西亚·马尔克斯", "范晔 译"],
	publisher: "南海出版公司",
	year: 2011,
};

test("图片书封写出 data-nb-cover 与单一结构化载荷 data-nb-cover-book", () => {
	const html = coverImageHTML(百年孤独, "/nice-books/covers/01.jpg");
	assert.match(html, /^<img /);
	assert.match(html, / src="\/nice-books\/covers\/01\.jpg"/);
	assert.match(html, / data-nb-cover(?=[ >])/);
	assert.doesNotMatch(html, /data-nb-id|data-nb-title|data-nb-author|data-nb-publisher|data-nb-year/);
	const payload = attributeOf(html, "data-nb-cover-book");
	assert.ok(payload !== null, "缺少 data-nb-cover-book");
	assert.deepEqual(JSON.parse(unescapeAttribute(payload!)), {
		id: "01",
		title: "百年孤独",
		author: ["加西亚·马尔克斯", "范晔 译"],
		publisher: "南海出版公司",
		year: 2011,
	});
});

test("载荷恰为五项：不带版次文案、版本号或其他 Book 字段", () => {
	const payload = attributeOf(
		coverImageHTML(百年孤独, "/nice-books/covers/01.jpg"),
		"data-nb-cover-book",
	)!;
	const decoded = JSON.parse(unescapeAttribute(payload));
	assert.deepEqual(Object.keys(decoded).sort(), [
		"author",
		"id",
		"publisher",
		"title",
		"year",
	]);
	assert.ok(Array.isArray(decoded.author));
	assert.equal(typeof decoded.year, "number");
	assert.ok(Number.isInteger(decoded.year));
	assert.doesNotMatch(payload, /第一版|edition|coverUrl|description|tags/);
});

test("写出端转义 HTML 属性，读取端无损还原特殊书名与作者", () => {
	const identity: CoverIdentity = {
		id: "77",
		title: '<测试 & "封面">',
		author: ["汤姆·斯托帕德 · 导言", "A&B <译>"],
		publisher: 'O\'Reilly "Press"',
		year: 2001,
	};
	const html = coverImageHTML(identity, "/nice-books/covers/77.jpg");
	// 属性值内不得出现裸引号/尖括号，否则标记被截断。
	const raw = attributeOf(html, "data-nb-cover-book")!;
	assert.doesNotMatch(raw, /</);
	assert.match(raw, /&quot;|&lt;|&gt;|&amp;|&#39;/);
	const decoded = JSON.parse(unescapeAttribute(raw));
	assert.deepEqual(decoded, identity);
	// 浏览器把属性值解码后交给读取端。
	assert.equal(readCoverIdentity(unescapeAttribute(raw)), JSON.stringify(identity));
});

test("readCoverIdentity 从已解码载荷无损还原同书信息（含作者名自带 ·）", () => {
	assert.equal(readCoverIdentity(JSON.stringify(百年孤独)), JSON.stringify(百年孤独));
	const parsed = JSON.parse(readCoverIdentity(JSON.stringify(百年孤独))!);
	assert.equal(parsed.author.length, 2);
	assert.equal(parsed.author[0], "加西亚·马尔克斯");
});
