import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import {
	observeErrors,
	proveSwupNavigation,
	readRenderedFonts,
	waitForPage,
} from "./browser-proof.mjs";

let browser;
let server;
let origin;
before(async () => {
	server = createServer((request, response) => {
		if (request.url === "/disconnect") {
			request.socket.destroy();
			return;
		}
		const status = request.url.startsWith("/missing")
			? 404
			: request.url === "/broken"
				? 500
				: 200;
		response.writeHead(status, {
			"content-type": "text/html; charset=utf-8",
		});
		response.end(
			`<!doctype html><link rel="icon" href="data:,"><style>#empty{width:100px;height:20px}</style><h1>书库</h1><p id="sample">Rendered text 字体</p><p id="empty"> </p><p id="hidden" hidden>Hidden</p><p class="duplicate">One</p><p class="duplicate">Two</p>`,
		);
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	origin = `http://127.0.0.1:${server.address().port}`;
	browser = await chromium.launch({ headless: true });
});
after(async () => {
	await browser?.close();
	await new Promise((resolve) => server.close(resolve));
});

test("URL and shared selector do not pass until the expected title arrives", async () => {
	const page = await browser.newPage();
	try {
		await page.goto(origin);
		await page.evaluate(() => {
			history.pushState({}, "", "/detail/");
			setTimeout(() => {
				document.querySelector("h1").textContent = "百年孤独";
			}, 150);
		});
		await waitForPage(page, {
			url: `${origin}/detail/`,
			selector: "h1",
			text: "百年孤独",
		});
		assert.equal(await page.locator("h1").textContent(), "百年孤独");
		await assert.rejects(
			waitForPage(page, {
				url: `${origin}/detail/`,
				selector: "h1",
				text: "Wrong title",
				timeout: 150,
			}),
			/Timeout/,
		);
	} finally {
		await page.close();
	}
});

test("Swup proof waits for hooks, accepts a completed visit and rejects a full reload", async () => {
	const page = await browser.newPage();
	try {
		await page.goto(origin);
		await page.evaluate(() => {
			setTimeout(() => {
				window.fixtureHooks = {};
				window.swup = {
					hooks: {
						on: (name, callback) => {
							window.fixtureHooks[name] = callback;
						},
					},
				};
			}, 150);
		});
		const proof = await proveSwupNavigation(page, {
			action: () =>
				page.evaluate(() => {
					history.pushState({}, "", "/detail/?edition=1#notes");
					document.querySelector("h1").textContent = "百年孤独";
					window.fixtureHooks["visit:end"]({ to: { url: "/detail/?edition=1", hash: "#notes" } });
				}),
			url: `${origin}/detail/?edition=1#notes`,
			selector: "h1",
			text: "百年孤独",
		});
		assert.equal(proof.before.id, proof.after.id);
		assert.equal(proof.documentRequests.length, 0);
		assert.equal(proof.documentResponses.length, 0);
		await assert.rejects(
			proveSwupNavigation(page, {
				action: async () => {
					const failed = page.waitForEvent(
						"requestfailed",
						(request) => request.url().endsWith("/disconnect"),
					);
					await page.evaluate(() => {
						const frame = document.createElement("iframe");
						frame.src = "/disconnect";
						document.body.append(frame);
					});
					await failed;
					await page.evaluate(() => {
						history.pushState({}, "", "/failed-document/");
						window.fixtureHooks["visit:end"]({ to: { url: "/failed-document/" } });
					});
				},
				url: `${origin}/failed-document/`,
				selector: "h1",
				text: "百年孤独",
			}),
			/requested a new document/,
		);
		await assert.rejects(
			proveSwupNavigation(page, {
				action: () =>
					page.evaluate(() => {
						window.__niceBooksBrowserProof.id = "changed";
						history.pushState({}, "", "/changed/");
						window.fixtureHooks["visit:end"]({ to: { url: "/changed/" } });
					}),
				url: `${origin}/changed/`,
				selector: "h1",
				text: "百年孤独",
			}),
			/replaced the document/,
		);
		await assert.rejects(
			proveSwupNavigation(page, {
				action: () => page.goto(`${origin}/reloaded/`),
				url: `${origin}/reloaded/`,
				selector: "h1",
				text: "书库",
				timeout: 200,
			}),
			/replaced the document/,
		);
	} finally {
		await page.close();
	}
});

for (const { name, completedUrl, change } of [
	{
		name: "rejects another route's completion while the target is visible",
		completedUrl: "/other/",
	},
	{
		name: "rejects a changed URL when the target visit completes",
		completedUrl: "/target/",
		change: "url",
	},
	{
		name: "rejects a hidden title when the target visit completes",
		completedUrl: "/target/",
		change: "visibility",
	},
	{
		name: "rejects duplicate target headings when the visit completes",
		completedUrl: "/target/",
		change: "duplicate",
	},
]) {
	test(`Swup proof ${name}`, async () => {
		const page = await browser.newPage();
		try {
			await page.goto(origin);
			await page.evaluate(() => {
				window.swup = {
					hooks: {
						on: (_name, callback) => {
							window.finishFixtureVisit = callback;
						},
					},
				};
			});
			await assert.rejects(
				proveSwupNavigation(page, {
					action: () =>
						page.evaluate(({ completedUrl, change }) => {
							history.pushState({}, "", "/target/");
							const heading = document.querySelector("h1");
							heading.textContent = "Target";
							setTimeout(() => {
								if (change === "url") history.replaceState({}, "", "/other/");
								if (change === "visibility") heading.hidden = true;
								if (change === "duplicate") heading.after(heading.cloneNode());
								window.finishFixtureVisit({ to: { url: completedUrl } });
							}, 150);
						}, { completedUrl, change }),
					url: `${origin}/target/`,
					selector: "h1",
					text: "Target",
					timeout: 500,
				}),
				/Timeout/,
			);
		} finally {
			await page.close();
		}
	});
}

test("HTTP exceptions match exact URL, status and type while script errors still fail", async () => {
	const page = await browser.newPage();
	const missing = `${origin}/missing`;
	const errors = observeErrors(page, [
		{ url: missing, status: 404, resourceType: "document" },
		{ url: missing, status: 404, resourceType: "fetch" },
		{ url: `${origin}/broken`, status: 404, resourceType: "fetch" },
	]);
	try {
		await page.goto(missing);
		await page.evaluate(async () => {
			await fetch("/missing");
		});
		assert.equal(
			errors.snapshot().ok,
			true,
			JSON.stringify(errors.snapshot()),
		);
		const pageError = page.waitForEvent("pageerror");
		await page.evaluate(async () => {
			await fetch("/missing?different=true");
			await fetch("/broken");
			await fetch("/disconnect").catch(() => {});
			const image = new Image();
			await new Promise((resolve) => {
				image.onload = resolve;
				image.onerror = resolve;
				image.src = "/missing";
			});
			console.error("application error");
			setTimeout(() => {
				throw new Error("script failed");
			});
		});
		await pageError;
		const result = errors.snapshot();
		assert.equal(result.ok, false);
		assert.ok(
			result.http.some(
				(entry) =>
					entry.url.endsWith("?different=true") && !entry.expected,
			),
		);
		assert.ok(
			result.http.some(
				(entry) => entry.status === 500 && !entry.expected,
			),
		);
		assert.ok(
			result.http.some(
				(entry) => entry.resourceType === "image" && !entry.expected,
			),
		);
		assert.deepEqual(result.pageErrors, ["script failed"]);
		assert.ok(
			result.requestFailures.some((entry) =>
				entry.url.endsWith("/disconnect"),
			),
		);
		assert.ok(
			result.consoleErrors.some(
				(entry) =>
					entry.text === "application error" && !entry.expected,
			),
		);
	} finally {
		await page.close();
	}
});

test("font samples contain actual painted glyphs and reject empty or hidden text", async () => {
	const page = await browser.newPage();
	try {
		await page.goto(origin);
		const sample = await readRenderedFonts(page, "#sample");
		assert.ok(sample.fonts.some((font) => font.glyphCount > 0));
		await assert.rejects(
			readRenderedFonts(page, ".duplicate"),
			/strict mode violation/,
		);
		await assert.rejects(readRenderedFonts(page, "#empty"), /no text/);
		await assert.rejects(
			readRenderedFonts(page, "#hidden", 150),
			/Timeout/,
		);
	} finally {
		await page.close();
	}
});
