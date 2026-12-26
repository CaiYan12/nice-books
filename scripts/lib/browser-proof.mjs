import assert from "node:assert/strict";

function expectedPageUrl(page, url) {
	assert.equal(typeof url, "string", "Page URL must be a string");
	return new URL(url, page.url()).href;
}

// Serialized by Playwright for both direct checks and one-time page installation.
function installOrCheckReadiness({
	expectedUrl,
	selector,
	text,
	installOnly = false,
}) {
	if (typeof window.__niceBooksReadinessSnapshot !== "function") {
		window.__niceBooksReadinessSnapshot = ({ expectedUrl, selector, text }) => {
			if (location.href !== expectedUrl) return false;
			const matches = Array.from(document.querySelectorAll(selector));
			if (matches.length !== 1) return false;
			const target = matches[0];
			const style = getComputedStyle(target);
			const { width, height } = target.getBoundingClientRect();
			if (
				!target.checkVisibility() ||
				style.visibility !== "visible" ||
				width <= 0 ||
				height <= 0
			)
				return false;
			if (text !== undefined && (target.textContent ?? "").trim() !== text)
				return false;
			return true;
		};
	}
	if (installOnly) return true;
	return window.__niceBooksReadinessSnapshot({ expectedUrl, selector, text });
}

async function ensureReadinessProbe(page) {
	await page.evaluate(installOrCheckReadiness, { installOnly: true });
}

export async function waitForPage(
	page,
	{ url, selector, text, timeout = 30000 },
) {
	const expectedUrl = expectedPageUrl(page, url);
	await page.waitForFunction(
		installOrCheckReadiness,
		{ expectedUrl, selector, text },
		{ timeout },
	);
}

export async function proveSwupNavigation(
	page,
	{ action, url, selector, text, timeout = 30000 },
) {
	const expectedUrl = expectedPageUrl(page, url);
	await ensureReadinessProbe(page);
	await page.waitForFunction(
		() => typeof window.swup?.hooks?.on === "function",
		null,
		{ timeout },
	);
	const before = await page.evaluate(() => {
		const state = (window.__niceBooksBrowserProof ??= {
			id: crypto.randomUUID(),
			visits: 0,
		});
		if (state.observedSwup !== window.swup) {
			window.swup.hooks.on("visit:end", ({ to }) => {
				state.completedUrl = new URL(
					to.url + (to.hash ?? ""),
					location.href,
				).href;
				state.visits += 1;
			});
			state.observedSwup = window.swup;
		}
		return {
			id: state.id,
			visits: state.visits,
			timeOrigin: performance.timeOrigin,
		};
	});
	const documentRequests = [];
	const documentResponses = [];
	const onRequest = (request) => {
		if (request.resourceType() === "document")
			documentRequests.push(request.url());
	};
	const onResponse = (response) => {
		if (response.request().resourceType() === "document") {
			documentResponses.push({
				url: response.url(),
				status: response.status(),
			});
		}
	};
	page.on("request", onRequest);
	page.on("response", onResponse);
	try {
		await action();
		const snapshot = await page.waitForFunction(
			({ before, expectedUrl, selector, text }) => {
				const state = window.__niceBooksBrowserProof;
				const current = {
					id: state?.id,
					visits: state?.visits,
					timeOrigin: performance.timeOrigin,
					url: location.href,
					title: document.title,
				};
				// A replaced document cannot finish the old document's visit.
				if (current.id !== before.id || current.timeOrigin !== before.timeOrigin) {
					return current;
				}
				if (
					state.visits <= before.visits ||
					state.completedUrl !== expectedUrl
				) {
					return false;
				}
				return window.__niceBooksReadinessSnapshot({
					expectedUrl,
					selector,
					text,
				})
					? current
					: false;
			},
			{ before, expectedUrl, selector, text },
			{ timeout },
		);
		const after = await snapshot.jsonValue().finally(() => snapshot.dispose());
		assert.equal(
			after.id,
			before.id,
			"Swup navigation replaced the document",
		);
		assert.equal(
			after.timeOrigin,
			before.timeOrigin,
			"Swup navigation reset timeOrigin",
		);
		assert.equal(
			documentRequests.length,
			0,
			"Swup navigation requested a new document",
		);
		return { before, after, documentRequests, documentResponses };
	} finally {
		page.off("request", onRequest);
		page.off("response", onResponse);
	}
}

// Exceptions belong to the caller and match the complete URL, status and resource type.
// One judgment spans every observed page and stays open until the journey ends.
// options.expectedHttpErrors: exact { url, status, resourceType } rules to tolerate.
// options.classifyRequestFailure({ url, error }): return a category string to tolerate
// a failed request, or null to let it fail the verdict. The module hardcodes no host.
/** 记录页面资源请求，用于证明某模块在指定时机前没有加载。 */
export function observeResources(page) {
	const resources = [];
	const isModule = (url) => /\.(?:m?js|ts)$/.test(new URL(url).pathname);
	const onRequest = (request) => {
		const url = request.url();
		if (isModule(url)) resources.push(url);
	};
	page.on("request", onRequest);
	return {
		get names() {
			return resources.slice();
		},
		clear() {
			resources.length = 0;
		},
		stop() {
			page.off("request", onRequest);
		},
	};
}

export function observeErrors(pageOrPages, options = {}) {
	const { expectedHttpErrors = [], classifyRequestFailure = null } =
		Array.isArray(options) ? { expectedHttpErrors: options } : options;
	const http = [];
	const consoleErrors = [];
	const pageErrors = [];
	const requestFailures = [];
	const externalFailures = [];
	const toleratedRequestFailures = new WeakSet();
	const observedPages = new WeakSet();
	function observe(page) {
		if (observedPages.has(page)) return page;
		observedPages.add(page);
		page.on("response", (response) => {
			if (response.status() < 400) return;
			const entry = {
				url: response.url(),
				status: response.status(),
				resourceType: response.request().resourceType(),
			};
			entry.expected = expectedHttpErrors.some(
				(rule) =>
					rule.url === entry.url &&
					rule.status === entry.status &&
					rule.resourceType === entry.resourceType,
			);
			http.push(entry);
		});
		page.on("console", (message) => {
			if (message.type() === "error")
				consoleErrors.push({
					text: message.text(),
					url: message.location().url,
				});
		});
		page.on("pageerror", (error) => pageErrors.push(error.message));
		page.on("requestfailed", (request) => {
			const entry = {
				url: request.url(),
				error: request.failure()?.errorText,
			};
			requestFailures.push(entry);
			const category = classifyRequestFailure?.({ ...entry });
			if (category) {
				toleratedRequestFailures.add(entry);
				externalFailures.push({ ...entry, category });
			}
		});
		return page;
	}
	for (const page of Array.isArray(pageOrPages) ? pageOrPages : [pageOrPages])
		observe(page);
	function evaluate() {
		const consoles = consoleErrors.map((entry) => ({
			...entry,
			expected:
				http.some(
					(response) =>
						response.expected &&
						response.url === entry.url &&
						new RegExp(
							`^Failed to load resource: the server responded with a status of ${response.status} \\(.*\\)$`,
						).test(entry.text),
				) ||
				(entry.text.startsWith("Failed to load resource: net::ERR_") &&
					externalFailures.some((failure) => failure.url === entry.url)),
		}));
		const failures = [];
		for (const entry of http)
			if (!entry.expected)
				failures.push({
					type: "http",
					message: `HTTP ${entry.status}: ${entry.url} (${entry.resourceType})`,
				});
		for (const entry of consoles)
			if (!entry.expected)
				failures.push({
					type: "console",
					message: `console: ${entry.text} @ ${entry.url || "?"}`,
				});
		for (const message of pageErrors)
			failures.push({ type: "pageerror", message: `pageerror: ${message}` });
		for (const entry of requestFailures)
			if (!toleratedRequestFailures.has(entry))
				failures.push({
					type: "requestfailed",
					message: `requestfailed: ${entry.url} ${entry.error ?? ""}`.trim(),
				});
		return {
			report: {
				http,
				consoleErrors: consoles,
				pageErrors,
				requestFailures,
				ok: failures.length === 0,
			},
			failures,
		};
	}
	function snapshot() {
		return evaluate().report;
	}
	function judge() {
		const { report, failures } = evaluate();
		return {
			ok: report.ok,
			failures,
			externalFailures: [...externalFailures],
			report,
		};
	}
	return { observe, snapshot, judge };
}

export async function readRenderedFonts(page, selector, timeout = 30000) {
	const locator = page.locator(selector);
	await locator.waitFor({ state: "visible", timeout });
	assert.ok(
		(await locator.textContent())?.trim(),
		`Font sample has no text: ${selector}`,
	);
	await page.waitForFunction(() => document.fonts.status === "loaded", null, {
		timeout,
	});
	const session = await page.context().newCDPSession(page);
	try {
		await session.send("DOM.enable");
		await session.send("CSS.enable");
		const { root } = await session.send("DOM.getDocument");
		const { nodeId } = await session.send("DOM.querySelector", {
			nodeId: root.nodeId,
			selector,
		});
		assert.ok(nodeId, `Font sample disappeared: ${selector}`);
		const { fonts } = await session.send("CSS.getPlatformFontsForNode", {
			nodeId,
		});
		assert.ok(
			fonts.some((font) => font.glyphCount > 0),
			`No rendered glyphs: ${selector}`,
		);
		return { selector, text: (await locator.textContent()).trim(), fonts };
	} finally {
		await session.detach();
	}
}
