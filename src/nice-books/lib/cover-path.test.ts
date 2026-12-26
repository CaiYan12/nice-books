// 书封路径契约：规范性判断、解析器只添加一次部署基路径、非法输入明确抛错。
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { isCoverPath, resolveCoverUrl } from "./cover-path";
import { siteConfig, sitePath } from "../../config";

test("数据校验不静态依赖带封面生成器的模块", async () => {
	const dataSource = await readFile(
		new URL("../data/books.ts", import.meta.url),
		"utf8",
	);
	assert.match(dataSource, /from "\.\.\/lib\/cover-path"/);
	assert.doesNotMatch(dataSource, /from "\.\.\/lib\/cover"/);
});

test("规范书封路径解析为只带一次部署基路径的公开地址", () => {
	assert.equal(resolveCoverUrl("/covers/01.jpg"), "/nice-books/covers/01.jpg");
	assert.equal(resolveCoverUrl("/covers/01.jpg"), sitePath("/covers/01.jpg"));
});

test("规范路径判断：null 与单个 / 开头的站内本地路径合法", () => {
	for (const value of [null, "/covers/01.jpg", "/covers/第01册.webp", "/images/a.png"]) {
		assert.equal(isCoverPath(value), true, String(value));
	}
});

test("非法书封路径被判断拒绝", () => {
	const invalid: unknown[] = [
		undefined,
		"",
		"/",
		"covers/01.jpg",
		"//cdn.example.com/01.jpg",
		`${siteConfig.basePath}/covers/01.jpg`,
		"https://example.com/01.jpg",
		42,
		{},
	];
	for (const value of invalid) {
		assert.equal(isCoverPath(value), false, String(value));
	}
});

test("部署基路径只在解析时添加一次，数据里已含前缀的路径被拒绝而非自动纠正", () => {
	const once = resolveCoverUrl("/covers/01.jpg");
	assert.equal(once.slice(0, once.indexOf("/covers/")), siteConfig.basePath);
	assert.equal(once.replaceAll(siteConfig.basePath, ""), "/covers/01.jpg");
	assert.throws(() => resolveCoverUrl(`${siteConfig.basePath}/covers/01.jpg`), /部署基路径/);
});

test("解析器对非字符串、空路径、顶层 /、相对路径、协议相对地址明确抛错", () => {
	const invalid: unknown[] = [
		null,
		undefined,
		"",
		"/",
		"covers/01.jpg",
		"//cdn.example.com/01.jpg",
		"https://example.com/01.jpg",
		7,
		{},
	];
	for (const value of invalid) {
		assert.throws(() => resolveCoverUrl(value), Error, String(value));
	}
	assert.throws(() => resolveCoverUrl("covers/01.jpg"), /以单个 \/ 开头/);
	assert.throws(() => resolveCoverUrl("//cdn.example.com/01.jpg"), /\/\//);
});

test("路径判断不检查磁盘文件是否存在", () => {
	assert.equal(isCoverPath("/covers/does-not-exist-9999.jpg"), true);
	assert.equal(
		resolveCoverUrl("/covers/does-not-exist-9999.jpg"),
		"/nice-books/covers/does-not-exist-9999.jpg",
	);
});
