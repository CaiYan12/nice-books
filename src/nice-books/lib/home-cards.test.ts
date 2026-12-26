import test from "node:test";
import assert from "node:assert/strict";
import { books } from "../data/books";
import { homeBooks, featuredHomeBooks } from "../data/home-books";
import { coverHTML } from "./cover";
import {
	homeCardsFor,
	homeCardsScript,
	readHomeCards,
	setCardDelay,
	stampRecommendationCount,
} from "./home-cards";
import { bookCardHTML, heroCardHTML } from "./render";

test("首页子集保留换书、荐语与排除当前书所需字段", () => {
	assert.equal(homeBooks.length, books.length);
	assert.equal(featuredHomeBooks.length, books.filter((b) => b.featured).length);
	for (const [index, book] of homeBooks.entries()) {
		const source = books[index]!;
		assert.deepEqual(
			{
				id: book.id,
				title: book.title,
				author: book.author,
				publisher: book.publisher,
				firstEdition: book.firstEdition,
				description: book.description,
				recommendationReason: book.recommendationReason,
				coverUrl: book.coverUrl,
				featured: book.featured,
			},
			{
				id: source.id,
				title: source.title,
				author: source.author,
				publisher: source.publisher,
				firstEdition: source.firstEdition,
				description: source.description,
				recommendationReason: source.recommendationReason,
				coverUrl: source.coverUrl,
				featured: source.featured,
			},
		);
	}
});

test("首页完整卡片逐本与服务端标记构造器一致", () => {
	const book = books[0]!;
	const records = homeCardsFor([book], coverHTML);
	assert.deepEqual(records[0], {
		id: book.id,
		hero: heroCardHTML(book, coverHTML),
		card: bookCardHTML(book, coverHTML),
	});
});

test("首页载荷可被浏览器还原，损坏载荷保持为空而不生成猜测标记", () => {
	const source = homeCardsScript(homeCardsFor(books, coverHTML));
	const match = source.match(
		/<script type="application\/json" data-nb-home-cards>([\s\S]*)<\/script>/,
	);
	assert.ok(match);
	assert.equal(readHomeCards(match[1]!)?.length, books.length);
	assert.equal(readHomeCards("{"), null);
	assert.equal(readHomeCards('{"cards":[{"id":"01"}]}'), null);
});

test("换书计数和推荐组延迟在服务端标记上只替换一次", () => {
	const card = homeCardsFor(books, coverHTML)[0]!;
	assert.equal(stampRecommendationCount(card.hero, 0), card.hero);
	assert.match(stampRecommendationCount(card.hero, 2), /本次已换 2 次/);
	assert.doesNotMatch(
		stampRecommendationCount(card.hero, 2),
		/本次已换 0 次/,
	);
	assert.equal(setCardDelay(card.card, 0), card.card);
	assert.match(setCardDelay(card.card, 2), /--d:90ms/);
	assert.equal(
		setCardDelay(setCardDelay(card.card, 2), 2),
		setCardDelay(card.card, 2),
	);
});

test("首页模板包含每本书的完整 Hero 与推荐卡，不依赖运行时 SVG 生成", () => {
	const cards = homeCardsFor(books, coverHTML);
	for (const card of cards) {
		assert.match(card.hero, /class="hero-title/);
		assert.match(card.hero, /viewBox="0 0 300 450"/);
		assert.match(card.card, /<li class="nb-book-card/);
	}
});
