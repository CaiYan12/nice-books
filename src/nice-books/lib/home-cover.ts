/** 首页与服务端的共享封面字段形状，避免循环引用。 */
export interface HomeCoverArt {
	f: "literary" | "history" | "science" | "essay";
	k: string;
	g: string;
	a: string;
	b: string;
	t: string;
}

/** 首页载荷只携带封面身份和 SVG 数据，不携带函数或 Node 依赖。 */
export interface HomePayloadCodec {
	encode(text: string): string;
	decode(text: string): Promise<string>;
}
