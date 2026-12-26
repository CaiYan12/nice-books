import test from "node:test";
import assert from "node:assert/strict";
import { books } from "../data/books";
import { coverArtFor } from "./cover-art";
import { nodeGzipCodec } from "./home-payload-build";
import {
	cardShellFor,
	decodeHomeCards,
	heroFor,
	homeCardsFor,
	homeCardsScript,
} from "./home-cards";
import { bookCardHTML, heroCardHTML } from "./render";
import { coverHTML } from "./cover";

test("首页完整卡片逐本与服务端标记构造器一致", () => {
	const book = books[0]!;
	const payload = homeCardsFor([book], coverArtFor);
	assert.deepEqual(payload.cards[0], {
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
		c: payload.cards[0]!.c,
	});
	assert.equal(
		heroFor(payload.cards[0]!),
		heroCardHTML(book, coverHTML),
	);
	assert.equal(
		cardShellFor(payload.cards[0]!),
		bookCardHTML(book, coverHTML),
	);
	for (const card of homeCardsFor(books, coverArtFor).cards) {
		const source = books.find((candidate) => candidate.id === card.id)!;
		assert.equal(heroFor(card), heroCardHTML(source, coverHTML), card.id);
		assert.equal(
			cardShellFor(card),
			bookCardHTML(source, coverHTML),
			card.id,
		);
	}
});
test("首页载荷可被浏览器还原，损坏载荷保持为空而不生成猜测标记", async () => {
	const source = homeCardsScript(homeCardsFor(books, coverArtFor), nodeGzipCodec);
	const match = source.match(
		/<script type="application\/json" data-nb-home-cards[^>]*>([\s\S]*)<\/script>/,
	);
	assert.ok(match);
	const decoded = await decodeHomeCards({
		getAttribute: () => "gzip-base64",
		textContent: match[1],
	} as unknown as HTMLElement, nodeGzipCodec);
	assert.equal(decoded?.cards.length, books.length);
	const damaged = await decodeHomeCards({
		getAttribute: () => "gzip-base64",
		textContent: "not-a-valid-gzip-payload",
	} as unknown as HTMLElement, nodeGzipCodec);
	assert.equal(damaged, null);
});

test("换书计数和推荐组延迟在服务端标记上只替换一次", () => {
	const cards = homeCardsFor(books, coverArtFor);
	const card = cards.cards[0]!;
	const book = books[0]!;
	assert.equal(heroFor(card), heroFor(card, 0));
	assert.match(heroFor(card, 2), /本次已换 2 次/);
	assert.doesNotMatch(heroFor(card, 2), /本次已换 0 次/);
	assert.equal(cardShellFor(card), bookCardHTML(book, coverHTML));
	assert.match(cardShellFor(card, 90), /--d:90ms/);
});

test("首页模板包含每本书的完整 Hero 与推荐卡，不依赖运行时 SVG 生成", () => {
	const payload = homeCardsFor(books, coverArtFor);
	for (const card of payload.cards) {
		assert.match(heroFor(card), /class="hero-title/);
		assert.match(heroFor(card), /viewBox="0 0 300 450"/);
		assert.match(cardShellFor(card), /<li class="nb-book-card/);
	}
});

test("首页重组后的 Hero 与卡片标题、链接和作者保持单份", () => {
	const payload = homeCardsFor(books, coverArtFor);
	for (const card of payload.cards) {
		const hero = heroFor(card);
		const shelf = cardShellFor(card);
		assert.equal(hero.split("hero-title").length - 1, 1, card.id);
		assert.equal(shelf.split(`/nice-books/${card.id}/`).length - 1, 1, card.id);
	}
});

test("压缩首页载荷满足大小上限且原书身份可确认", () => {
	const payload = homeCardsFor(books, coverArtFor);
	const source = homeCardsScript(payload, nodeGzipCodec);
	assert.ok(Buffer.byteLength(source) <= 100 * 1024);
	assert.equal(payload.cards.length, 70);
	assert.ok(payload.cards.every((card) => card.t && card.a.length));
});
