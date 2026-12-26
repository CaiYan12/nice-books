/** 只供构建期导出首页载荷使用；浏览器代码不导入此文件。 */
import { gzipSync, gunzipSync } from "node:zlib";
import type { HomePayloadCodec } from "./home-cover";

export const nodeGzipCodec: HomePayloadCodec = {
	encode(text) {
		return Buffer.from(gzipSync(text)).toString("base64");
	},
	async decode(text) {
		const binary = atob(text);
		const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
		return new TextDecoder().decode(new Uint8Array(gunzipSync(bytes)));
	},
};
