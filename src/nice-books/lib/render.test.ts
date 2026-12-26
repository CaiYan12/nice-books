import test from "node:test";
import assert from "node:assert/strict";
import { books } from "../data/books";
import {
	bookCardHTML,
	coverHTML,
	coverIdentityOf,
	esc,
	heroCardHTML,
	listRowHTML,
	noteHTML,
	tagPillHTML,
} from "./render";
import {
	COVER_FAMILY_BY_ID,
	coverFamilyForId,
	coverHTML as buildCover,
	generateCoverSvg,
	readCoverIdentity,
} from "./cover";
import { resolveCoverUrl } from "./cover-path";

test("所有书目均有固定封面族，未知 ID 回退文学族", () => {
	assert.equal(Object.keys(COVER_FAMILY_BY_ID).length, books.length);
	for (const book of books)
		assert.equal(coverFamilyForId(book.id), COVER_FAMILY_BY_ID[book.id]);
	assert.equal(coverFamilyForId("unknown"), "literary");
});

test("所有书目均提供至少一条精选摘抄", () => {
	for (const book of books) {
		assert.ok(
			book.excerpts?.some((excerpt) => excerpt.trim().length > 0),
			`${book.id} ${book.title} 缺少精选摘抄`,
		);
	}
});

test("四个封面族有可辨识且确定的 SVG 构图", () => {
	const svgs = new Set(
		books.map((book) => generateCoverSvg(coverIdentityOf(book))),
	);
	assert.equal(svgs.size, books.length);
	const svgOf = (id: string) =>
		generateCoverSvg(coverIdentityOf(books.find((book) => book.id === id)!));
	assert.ok(svgOf("01").includes("M54 322"));
	assert.ok(svgOf("06").includes("M46 276"));
	assert.ok(svgOf("03").includes("ellipse"));
	assert.ok(svgOf("06").includes("M46 276h208"));
	assert.ok(svgOf("05").includes("M54 352"));
	assert.doesNotMatch(svgOf("01"), /M83 96h134/);
});

test("书封支持 hero/card/list 三种展示规格与封面书签", () => {
	const book = books[0]!;
	assert.match(
		coverHTML(book, buildCover, { variant: "hero", marker: true }),
		/nb-book3d-hero/,
	);
	assert.match(coverHTML(book, buildCover, { variant: "card" }), /nb-cover--card/);
	assert.match(coverHTML(book, buildCover, { variant: "list" }), /nb-book3d-list/);
	assert.match(coverHTML(book, buildCover, { thin: true }), /nb-book3d-list/);
	assert.match(coverHTML(book, buildCover, { marker: true }), /nb-book-marker/);
	assert.doesNotMatch(coverHTML(book, buildCover, { marker: true }), /nb-book-tape/);
	assert.match(coverHTML(book, buildCover), /nb-book3d-object/);
	assert.match(coverHTML(book, buildCover), /nb-front-board/);
	assert.match(coverHTML(book, buildCover), /nb-front-artwork nb-cover/);
	assert.match(coverHTML(book, buildCover), /nb-back-board/);
	assert.match(coverHTML(book, buildCover), /nb-spine-body/);
	assert.doesNotMatch(coverHTML(book, buildCover), /nb-page-block/);
	assert.match(coverHTML(book, buildCover), /nb-page-top/);
	assert.match(coverHTML(book, buildCover), /nb-page-fore-edge/);
	assert.match(coverHTML(book, buildCover), /nb-page-bottom/);
	assert.match(
		coverHTML({ ...book, coverUrl: "/covers/01.jpg" }, buildCover),
		/src="\/nice-books\/covers\/01\.jpg"[\s\S]*?object-contain/,
	);
});

test("图片书封只经解析器得到一次部署基路径的地址，不再手拼 sitePath", () => {
	const book = books.find((b) => b.id === "01")!;
	const html = coverHTML({ ...book, coverUrl: "/covers/01.jpg" }, buildCover);
	assert.ok(html.includes(`src="${resolveCoverUrl("/covers/01.jpg")}"`));
	assert.equal(html.match(/\/nice-books\//g)?.length, 1);
	assert.doesNotMatch(html, /nice-books\/nice-books/);
});

test("图片书封由书封模块写出共享标记与单一结构化载荷，渲染不再逐项写字段", () => {
	const book = books.find((b) => b.id === "01")!;
	const html = coverHTML({ ...book, coverUrl: "/covers/01.jpg" }, buildCover);
	assert.match(html, / data-nb-cover(?=[ >])/);
	assert.match(html, / data-nb-cover-book="/);
	// 旧五属性读取已移除，渲染不再写它们。
	assert.doesNotMatch(
		html,
		/data-nb-id|data-nb-title|data-nb-author|data-nb-publisher|data-nb-year/,
	);
	const payload = html.match(/data-nb-cover-book="([^"]*)"/)?.[1] ?? "";
	assert.doesNotMatch(payload, /</);
	assert.deepEqual(
		readCoverIdentity(
			payload
				.replace(/&#39;/g, "'")
				.replace(/&quot;/g, '"')
				.replace(/&gt;/g, ">")
				.replace(/&lt;/g, "<")
				.replace(/&amp;/g, "&"),
		),
		{
			id: book.id,
			title: book.title,
			author: book.author,
			publisher: book.publisher,
			year: book.firstEdition.year,
		},
	);
});

test("图片书封载荷可让同书兜底重建与直接程序化生成逐字一致的 SVG", () => {
	for (const id of ["01", "06", "03", "05"]) {
		const book = books.find((b) => b.id === id)!;
		const html = coverHTML(
			{ ...book, coverUrl: `/covers/${id}.jpg` },
			buildCover,
		);
		const payload = html.match(/data-nb-cover-book="([^"]*)"/)?.[1] ?? "";
		const decoded = payload
			.replace(/&#39;/g, "'")
			.replace(/&quot;/g, '"')
			.replace(/&gt;/g, ">")
			.replace(/&lt;/g, "<")
			.replace(/&amp;/g, "&");
		const identity = readCoverIdentity(decoded)!;
		assert.equal(
			generateCoverSvg(identity),
			generateCoverSvg(coverIdentityOf(book)),
			`${id} 的兜底 SVG 必须与原书程序化书封一致`,
		);
	}
});

test("coverUrl 为 null 仍输出原程序化 SVG，不带 deployment 前缀", () => {
	const book = books.find((b) => b.id === "02")!;
	const html = coverHTML(book, buildCover);
	assert.ok(html.includes(generateCoverSvg(coverIdentityOf(book))));
	assert.doesNotMatch(html, /<img/);
	assert.doesNotMatch(html, /\/nice-books\/covers/);
});

test("带部署前缀、协议相对或相对的 coverUrl 渲染时明确抛错而非静默纠正", () => {
	const book = books.find((b) => b.id === "01")!;
	for (const coverUrl of [
		"/nice-books/covers/01.jpg",
		"//cdn.example.com/covers/01.jpg",
		"covers/01.jpg",
	]) {
		assert.throws(
			() => coverHTML({ ...book, coverUrl }, buildCover),
			/coverUrl 非法/,
		);
	}
});

test("featured hero/card 有腰封，列表与普通书封均无腰封", () => {
	const featured = books.find((book) => book.featured)!;
	const plain = books.find((book) => !book.featured)!;
	for (const variant of ["hero", "card"] as const) {
		const featuredHTML = coverHTML(featured, buildCover, { variant });
		assert.match(featuredHTML, /nb-sash/);
		assert.match(featuredHTML, /nb-obi-front/);
		assert.match(featuredHTML, /nb-obi-front-fold/);
		assert.doesNotMatch(featuredHTML, /nb-obi-fore-edge/);
		assert.match(featuredHTML, /nb-obi-back-return/);
		assert.doesNotMatch(featuredHTML, /nb-obi-spine/);
		assert.match(
			featuredHTML,
			new RegExp(featured.recommendationReason.slice(0, 8)),
		);
	}
	assert.doesNotMatch(
		coverHTML(featured, buildCover, { variant: "list" }),
		/nb-sash/,
	);
	for (const variant of ["hero", "card", "list"] as const)
		assert.doesNotMatch(coverHTML(plain, buildCover, { variant }), /nb-sash/);
	const relatedHTML = bookCardHTML(featured, buildCover, undefined, {
		related: true,
	});
	assert.match(relatedHTML, /nb-book-card--shelf-style/);
	assert.match(relatedHTML, /nb-related-book-title/);
	assert.match(relatedHTML, /nb-book-authors/);
	assert.doesNotMatch(relatedHTML, /group-hover:text-nb-blue/);
	assert.match(bookCardHTML(featured, buildCover), /nb-book-authors/);
	assert.match(
		heroCardHTML(featured, buildCover),
		/nb-hero-book--shelf-style/,
	);
});

test("所有书目均可输出三档封面，辅助字号不低于 13px", () => {
	for (const book of books) {
		for (const variant of ["hero", "card", "list"] as const) {
			const html = coverHTML(book, buildCover, { variant });
			assert.match(html, new RegExp(`nb-cover--${variant}`));
			assert.doesNotMatch(html, /text-(?:xs|\[11px\]|\[12\.5px\])/);
		}
	}
	assert.doesNotMatch(
		heroCardHTML(books[0]!, buildCover),
		/text-xs|text-\[12\.5px\]/,
	);
});

test("荐语标题可在详情页关闭，首页默认显示", () => {
	const book = books[0]!;
	assert.match(noteHTML(book), /站长荐语/);
	assert.doesNotMatch(noteHTML(book, { showLabel: false }), /站长荐语/);
	assert.match(heroCardHTML(book, buildCover), /nb-hero-book/);
	assert.match(heroCardHTML(book, buildCover), /nb-hero-copy/);
	assert.match(listRowHTML(book, buildCover), /group nb-book-list-row/);
});

test("荐语渲染转义 HTML 特殊字符，esc 保留空值兼容行为", () => {
	const book = {
		...books[0]!,
		recommendationReason: `<img src=x onerror="alert('x')"> &lt;`,
	};
	const html = noteHTML(book);
	assert.ok(
		html.includes(
			"&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt; &amp;lt;",
		),
	);
	assert.doesNotMatch(html, /<img src=x/);
	assert.equal(esc(null as unknown as string), "");
});

test("标签筛选按钮暴露 aria-pressed 选中状态", () => {
	assert.match(
		tagPillHTML("文学", { variant: "button", on: true }),
		/aria-pressed="true"/,
	);
	assert.match(
		tagPillHTML("文学", { variant: "button", on: false }),
		/aria-pressed="false"/,
	);
});
