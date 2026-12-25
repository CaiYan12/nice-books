// 全局错误监听只识别共享标记并委托书封模块；无效载荷保持失败图片原样、不抛异常。
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { coverSvgFromImage } from "./cover";

const sharedSource = await readFile(
	new URL("../scripts/shared.ts", import.meta.url),
	"utf8",
);

test("错误监听只识别共享标记，不读同书字段、不拼生成参数", () => {
	// 从同书兜底函数的注册点切到文件末尾。
	const start = sharedSource.indexOf('export function bindCoverFallback');
	assert.ok(start > 0, "未找到 bindCoverFallback");
	const handler = sharedSource.slice(start);
	assert.match(handler, /hasAttribute\("data-nb-cover"\)/);
	assert.match(handler, /import\("\.\.\/lib\/cover"\)/);
	assert.match(handler, /coverSvgFromImage/);
	// 旧五属性读取与旧参数式接口已移除，无兼容层。
	assert.doesNotMatch(
		sharedSource,
		/data-nb-id|data-nb-title|data-nb-author|data-nb-publisher|data-nb-year/,
	);
	assert.doesNotMatch(sharedSource, /coverFromParts/);
	assert.doesNotMatch(handler, /dataset\.nb/);
});

test("监听器把属性读取委托给书封模块：无效载荷得到 null（保持图片原样）", () => {
	// 代表浏览器在属性被篡改后交给监听器的读取函数。
	const broken = (name: string) =>
		name === "data-nb-cover" ? "" : name === "data-nb-cover-book" ? "{" : null;
	assert.equal(coverSvgFromImage(broken), null);
	// 未带共享标记的图片不兜底。
	const unmarked = (name: string) =>
		name === "data-nb-cover-book" ? JSON.stringify({
			id: "01",
			title: "百年孤独",
			author: ["加西亚·马尔克斯"],
			publisher: "南海出版公司",
			year: 2011,
		}) : null;
	assert.equal(coverSvgFromImage(unmarked), null);
});
