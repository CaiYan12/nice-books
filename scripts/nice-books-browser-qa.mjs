import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import {
	observeErrors,
	proveSwupNavigation,
	readRenderedFonts,
	waitForPage,
} from "./lib/browser-proof.mjs";

const base = new URL(
	process.env.NICE_BOOKS_BASE_URL ?? "http://localhost:4323/nice-books/",
);
assert.ok(base.pathname.endsWith("/"), "NICE_BOOKS_BASE_URL must end with /");
const output = resolve(
	"output/nice-books-browser",
	new Date().toISOString().replaceAll(":", "-"),
);
await mkdir(output, { recursive: true });
const report = {
	startedAt: new Date().toISOString(),
	base: base.href,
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
