// 同书信息（CoverIdentity）契约：生成器只依赖程序化书封真正需要的五项。
import test from "node:test";
import assert from "node:assert/strict";
import { generateCoverSvg, coverShellColor, type CoverIdentity } from "./cover";
import { books } from "../data/books";

const 百年孤独 = books.find((b) => b.id === "01")!;

const identity: CoverIdentity = {
	id: 百年孤独.id,
	title: 百年孤独.title,
	author: 百年孤独.author,
	publisher: 百年孤独.publisher,
	year: 百年孤独.firstEdition.year,
};

test("同书信息仅五项，不含版次、路径、简介、荐语、标签或推荐位", () => {
	assert.deepEqual(Object.keys(identity).sort(), [
		"author",
		"id",
		"publisher",
		"title",
		"year",
	]);
	assert.equal(typeof identity.year, "number");
	assert.ok(Number.isInteger(identity.year));
	assert.ok(Array.isArray(identity.author) && identity.author.length > 0);
});

test("五项自有数据即可生成封面：与整本 Book 得到同一结果", () => {
	// 整本 Book 的其余字段（简介、荐语、摘抄、标签、推荐位、coverUrl）不参与生成。
	// 用真实 Book 作为输入对照：同一本书的两种取法必须得到逐字相同的封面。
	const fromBook = { ...百年孤独, year: 百年孤独.firstEdition.year };
	delete (fromBook as { firstEdition?: unknown }).firstEdition;
	assert.equal(
		generateCoverSvg(identity),
		generateCoverSvg(fromBook),
	);
	assert.equal(
		coverShellColor(identity),
		coverShellColor(fromBook),
	);
});

test("生成器确实依赖这五项：任一项变化，封面随之变化", () => {
	const svg = generateCoverSvg(identity);
	assert.notEqual(generateCoverSvg({ ...identity, title: "另一本书" }), svg);
	assert.notEqual(generateCoverSvg({ ...identity, author: ["另一作者"] }), svg);
	assert.notEqual(generateCoverSvg({ ...identity, publisher: "另一出版社" }), svg);
	assert.notEqual(generateCoverSvg({ ...identity, year: 1999 }), svg);
	// id 决定构图族与配色。
	assert.notEqual(generateCoverSvg({ ...identity, id: "06" }), svg);
});

test("生成器直接接收窄类型，不再用空字段伪造整本 Book", () => {
	const narrow: CoverIdentity = {
		id: "88",
		title: "窄类型封面",
		author: ["甲", "乙 译"],
		publisher: "某出版社",
		year: 1999,
	};
	const svg = generateCoverSvg(narrow);
	assert.match(svg, /viewBox="0 0 300 450"/);
	assert.ok(svg.includes("某出版社 · 1999"));
	assert.ok(svg.includes("甲 · 乙 译"));
	assert.match(coverShellColor(narrow), /^#[0-9a-f]{6}$/);
});
