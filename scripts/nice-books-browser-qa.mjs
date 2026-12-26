import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import {
	observeErrors,
	observeResources,
	proveSwupNavigation,
	readRenderedFonts,
	waitForPage,
} from "./lib/browser-proof.mjs";
import { coverRequestProof } from "./lib/cover-request-proof.mjs";

const base = new URL(
	process.env.NICE_BOOKS_BASE_URL ?? "http://localhost:4323/nice-books/",
);
assert.ok(base.pathname.endsWith("/"), "NICE_BOOKS_BASE_URL must end with /");
const coverName = (await readdir(resolve("dist/_astro"))).find((name) =>
	/^cover\.[^.]+\.js$/.test(name),
);
assert.ok(coverName, "built cover module is missing");
const homeHtml = await readFile(resolve("dist/index.html"));
const homeHtmlBytes = homeHtml.byteLength;
assert.ok(homeHtmlBytes <= 240 * 1024, "首页 HTML 超过 240 KB");
const output = resolve(
	"output/nice-books-browser",
	new Date().toISOString().replaceAll(":", "-"),
);
await mkdir(output, { recursive: true });
const report = {
	startedAt: new Date().toISOString(),
	base: base.href,
	homeHtmlBytes,
	checks: [],
	fonts: [],
	navigation: [],
	ok: false,
};
const browser = await chromium.launch({ headless: true });
report.browser = { version: browser.version(), headless: true };
const context = await browser.newContext({
	viewport: { width: 1440, height: 900 },
});
const page = await context.newPage();
const invalidUrl = new URL("99/", base).href;
const coverAsset = /\/_astro\/cover\.[^/]+\.js$/;
const isCoverRequest = (url) => coverAsset.test(new URL(url).pathname);
const homeResources = observeResources(page);
report.coverRequests = { initial: [], afterHero: [], afterGroup: [] };
	const errors = observeErrors(page, {
	expectedHttpErrors: [
		{ url: invalidUrl, status: 404, resourceType: "document" },
		{ url: invalidUrl, status: 404, resourceType: "fetch" },
	],
});

async function check(name, action) {
	try {
		await action();
		report.checks.push({ name, ok: true });
		console.log(`PASS ${name}`);
	} catch (error) {
		report.checks.push({ name, ok: false, error: error.stack });
		throw error;
	}
}

try {
	for (const route of [
		{ path: "", selector: "#nb-hero" },
		{ path: "archive/", selector: "#nb-books-main h1", text: "书库" },
		{ path: "01/", selector: "article h1", text: "百年孤独" },
	]) {
		const expected = { ...route, url: new URL(route.path, base).href };
		await check(`direct and refresh ${route.path || "home"}`, async () => {
			const response = await page.goto(expected.url, {
				waitUntil: "domcontentloaded",
			});
			assert.equal(response.status(), 200);
			await waitForPage(page, expected);
			assert.equal(
				(await page.reload({ waitUntil: "domcontentloaded" })).status(),
				200,
			);
			await waitForPage(page, expected);
		});
	}
	await check("actual rendered fonts", async () => {
		for (const selector of [
			"article h1",
			"dl > div:first-child dd",
			".nb-excerpt-grid > blockquote:first-child > p",
		]) {
			report.fonts.push(await readRenderedFonts(page, selector));
		}
	});
	await check("home initial and refresh do not request cover generator", async () => {
		for (const reload of [false, true]) {
			homeResources.clear();
			await page.goto(base.href, { waitUntil: "domcontentloaded" });
			if (reload) await page.reload({ waitUntil: "domcontentloaded" });
			await page.waitForSelector("#nb-hero .hero-title a");
			const ssrId = await page.getAttribute("#nb-hero", "data-ssr-book-id");
			await page.waitForFunction(
				(expectedSsrId) =>
					document
						.querySelector("#nb-hero .hero-title a")
						?.getAttribute("href") !== `/nice-books/${expectedSsrId}/`,
				ssrId,
			);
			await page.waitForFunction(
				() =>
					typeof window.__nbCoverLoaded === "function" &&
					window.__nbCoverLoaded() === false,
			);
			assert.deepEqual(homeResources.names.filter(isCoverRequest), []);
			report.coverRequests.initial.push(
				homeResources.names.filter(isCoverRequest),
			);
		}
	});
	await check("home first shuffle loads one shared cover module", async () => {
		const interactionPage = await context.newPage();
		const resources = observeResources(interactionPage);
		try {
			await interactionPage.goto(base.href, {
				waitUntil: "domcontentloaded",
			});
			await waitForPage(interactionPage, {
				url: base.href,
				selector: "#nb-hero",
			});
			const initial = coverRequestProof(resources.names, coverName);
			assert.equal(initial.count, 0, JSON.stringify(initial));
			resources.clear();
			await interactionPage.click("#nb-today-shuffle");
			await interactionPage.waitForFunction(
				() =>
					(document.querySelector("#nb-hero")?.textContent ?? "").includes(
						"本次已换 1 次",
					),
				null,
				{ timeout: 15000 },
			);
			const afterHero = coverRequestProof(resources.names, coverName);
			resources.clear();
			await interactionPage.click("#nb-featured-shuffle");
			await interactionPage.waitForFunction(
				() =>
					document.querySelector("#nb-featured-shuffle")?.getAttribute(
						"aria-busy",
					) !== "true",
				null,
				{ timeout: 15000 },
			);
			const afterGroup = coverRequestProof(resources.names, coverName);
			assert.equal(afterHero.count, 1, JSON.stringify(afterHero));
			assert.equal(afterGroup.count, 0, JSON.stringify(afterGroup));
			report.coverRequests.afterHero = afterHero;
			report.coverRequests.afterGroup = afterGroup;
		} finally {
			resources.stop();
			await interactionPage.close();
		}
	});
	await check("damaged gzip payload preserves SSR without cover generator", async () => {
		const damagedPage = await context.newPage();
		const resources = observeResources(damagedPage);
		try {
			await damagedPage.route("**/nice-books/", async (route) => {
				if (route.request().resourceType() !== "document")
					return route.continue();
				const response = await route.fetch();
				const body = (await response.text()).replace(
					/(data-nb-home-cards data-encoding="gzip-base64">)[^<]+/,
					"$1damaged-gzip-payload",
				);
				await route.fulfill({ response, body });
			});
			await damagedPage.goto(base.href, { waitUntil: "domcontentloaded" });
			await waitForPage(damagedPage, {
				url: base.href,
				selector: "#nb-hero .hero-title",
			});
			await damagedPage.waitForTimeout(500);
			const ssr = await damagedPage.evaluate(() => ({
				initialized:
					document.querySelector("#nb-books-main")?.hasAttribute("data-nb-init") ??
					false,
				title: document.querySelector("#nb-hero .hero-title")?.textContent?.trim(),
				cards: document.querySelectorAll("#nb-featured-grid > li").length,
			}));
			const damaged = coverRequestProof(resources.names, coverName);
			assert.equal(ssr.initialized, false, JSON.stringify(ssr));
			assert.equal(ssr.title, "百年孤独", JSON.stringify(ssr));
			assert.equal(ssr.cards, 6, JSON.stringify(ssr));
			assert.equal(damaged.count, 0, JSON.stringify(damaged));
			report.coverRequests.damagedPayload = { ...damaged, ssr };
		} finally {
			resources.stop();
			await damagedPage.close();
		}
	});
	await page.goto(new URL("01/", base).href, {
		waitUntil: "domcontentloaded",
	});
	await waitForPage(page, {
		url: new URL("01/", base).href,
		selector: "article h1",
		text: "百年孤独",
	});
	report.coverRequests.beforeDetailCover = homeResources.names.filter(
		isCoverRequest,
	);
	const related = page.locator(".nb-related-grid > li").first();
	const relatedTitle = (await related.locator("h3").textContent()).trim();
	const relatedUrl = new URL(
		await related.locator("a").getAttribute("href"),
		base,
	).href;
	await check("related detail through Swup", async () => {
		report.navigation.push(
			await proveSwupNavigation(page, {
				action: () => related.locator("a").click(),
				url: relatedUrl,
				selector: "article h1",
				text: relatedTitle,
			}),
		);
	});
	await check("history back through Swup", async () => {
		report.navigation.push(
			await proveSwupNavigation(page, {
				action: () => page.goBack({ waitUntil: "domcontentloaded" }),
				url: new URL("01/", base).href,
				selector: "article h1",
				text: "百年孤独",
			}),
		);
	});
	await check("real 404 and return links", async () => {
		assert.equal(
			(
				await page.goto(invalidUrl, { waitUntil: "domcontentloaded" })
			).status(),
			404,
		);
		await waitForPage(page, {
			url: invalidUrl,
			selector: "[data-nb-not-found]",
		});
		await proveSwupNavigation(page, {
			action: () => page.locator("[data-nb-404-home]").click(),
			url: base.href,
			selector: "#nb-hero",
		});
		await page.goto(invalidUrl, { waitUntil: "domcontentloaded" });
		await proveSwupNavigation(page, {
			action: () => page.locator("[data-nb-404-archive]").click(),
			url: new URL("archive/", base).href,
			selector: "#nb-books-main h1",
			text: "书库",
		});
	});
	await check("no unexpected browser errors", async () => {
		const verdict = errors.judge();
		assert.equal(verdict.ok, true, JSON.stringify(verdict.failures));
	});
	report.ok = true;
} catch (error) {
	report.error = error.stack;
	process.exitCode = 1;
} finally {
	const verdict = errors.judge();
	report.errors = verdict.report;
	report.ok = report.ok && verdict.ok;
	if (!report.ok) process.exitCode = 1;
	report.finishedAt = new Date().toISOString();
	await browser.close();
	await writeFile(
		resolve(output, "report.json"),
		JSON.stringify(report, null, 2) + "\n",
		"utf8",
	);
	console.log(`${report.ok ? "PASS" : "FAIL"} ${output}`);
}
