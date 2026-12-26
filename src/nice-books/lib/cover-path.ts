/** 不含程序化书封生成代码的书封路径规则，供数据校验与书封模块共用。 */
import { siteConfig, sitePath } from "../../config";

function coverPathProblem(value: unknown): string | null {
	if (typeof value !== "string") return "必须为字符串";
	if (value === "/" || value === "") return "不得为空路径";
	if (!value.startsWith("/")) return "必须以单个 / 开头";
	if (value.startsWith("//")) return "不得以 // 开头的协议相对地址";
	const base = siteConfig.basePath;
	if (value === base || value.startsWith(`${base}/`)) {
		return `不得包含部署基路径 ${base}（coverUrl 只保存站内本地路径）`;
	}
	return null;
}

/**
 * 合法值仅为 null，或非空字符串且以单个 / 开头、不以 // 开头、
 * 不带当前部署基路径（`siteConfig.basePath`）。只判断字符串约定，不访问文件系统。
 */
export function isCoverPath(value: unknown): boolean {
	if (value === null) return true;
	return coverPathProblem(value) === null;
}

/**
 * 规范路径 → 只添加一次部署基路径的公开地址。
 * 非法输入明确抛错，不自动去前缀、不静默返回原值。
 */
export function resolveCoverUrl(path: unknown): string {
	const problem = coverPathProblem(path);
	if (problem !== null) {
		throw new Error(`coverUrl 非法（${problem}）：${String(path)}`);
	}
	return sitePath(path as string);
}
