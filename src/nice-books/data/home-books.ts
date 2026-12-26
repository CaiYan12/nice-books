/** 首页纯数据；浏览器只导入本模块，不经过完整书库数据或书封生成器。 */
import { books, featuredBooks } from "./books";
import type { HomeBook } from "../types";

export const homeBooks: readonly HomeBook[] = books.map((book) => ({
	id: book.id,
	title: book.title,
	author: book.author,
	publisher: book.publisher,
	firstEdition: book.firstEdition,
	description: book.description,
	recommendationReason: book.recommendationReason,
	coverUrl: book.coverUrl,
	featured: book.featured,
}));

export const featuredHomeBooks: readonly HomeBook[] = homeBooks.filter(
	(book) => book.featured,
);

if (featuredHomeBooks.length !== featuredBooks.length) {
	throw new Error("首页推荐池与书库推荐池不一致");
}
