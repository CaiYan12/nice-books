/** Nice Books 书籍领域类型；沿用 README.md 维护约定中的字段结构，禁加 rating/review/price/user 等字段。 */

export interface FirstEdition {
	year: number;
	edition: string;
}

/**
 * 同书信息：程序化书封（含同书兜底）真正依赖的五项原书身份，见 GLOSSARY.md「同书信息」。
 * `author` 为非空字符串数组（译者/续者以「xx 译」等并入），`year` 为首版年份整数。
 */
export interface CoverIdentity {
	id: string;
	title: string;
	author: string[];
	publisher: string;
	year: number;
}

/**
 * 首页客户端需要的书籍数据子集；不包含书库搜索、标签和封面配置。
 * 首页换书只依赖这里，避免浏览器加载整份书库数据。
 */
export interface HomeBook {
	id: string;
	title: string;
	author: string[];
	publisher: string;
	firstEdition: FirstEdition;
	description: string;
	recommendationReason: string;
	coverUrl: string | null;
	featured: boolean;
}

export interface Book {
	/** 藏书编号，两位数字符串；URL 为 /nice-books/:id/ */
	id: string;
	title: string;
	/** 多作者；译者/续者/笔录者以「xx 译」等形式并入，不得退化为单字符串 */
	author: string[];
	publisher: string;
	firstEdition: FirstEdition;
	/**
	 * 书封路径：不含部署基路径的站内本地路径，以单个 `/` 开头，如 `/covers/01.jpg`；
	 * 公开地址由 `lib/cover.ts` 的 `resolveCoverUrl()` 添加一次部署基路径得到
	 * （`/nice-books/covers/01.jpg`）。不得写 `//` 协议相对地址或已带 `/nice-books` 前缀，
	 * 否则 `assertBooksValid` 拒绝。null 时显示程序化 SVG 书封。
	 */
	coverUrl: string | null;
	/** 内容简介（客观描述，与荐语文体区分） */
	description: string;
	/** 站长荐语（第一人称短句，非评论/评分） */
	recommendationReason: string;
	/** 精选摘抄（可选；书籍原文短句，详情页贴纸卡展示，无则不渲染该版块） */
	excerpts?: string[];
	tags: string[];
	/** true → 进入「站长推荐」池 */
	featured: boolean;
}
