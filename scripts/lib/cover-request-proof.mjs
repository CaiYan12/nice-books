/** 从独立页面的真实资源请求中提取指定书封模块的请求，保留首次与迟到的区别。 */
export function coverRequestProof(resources, coverName) {
	const matches = resources.filter((url) => {
		const name = new URL(url).pathname.split("/").pop();
		return name === coverName;
	});
	return {
		coverName,
		initial: matches.slice(0, 1),
		late: matches.slice(1),
		count: matches.length,
	};
}
