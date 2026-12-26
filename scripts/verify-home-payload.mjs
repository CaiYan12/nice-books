import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";

const HOME_HTML_LIMIT = 240 * 1024;
const HOME_PAYLOAD_LIMIT = 100 * 1024;
const homePath = resolve("dist/index.html");
const html = await readFile(homePath, "utf8");
const htmlBytes = Buffer.byteLength(html);
assert.ok(
	htmlBytes <= HOME_HTML_LIMIT,
	`首页 HTML 为 ${htmlBytes} bytes，超过 ${HOME_HTML_LIMIT}`,
);

const match = html.match(
	/<script type="application\/json" data-nb-home-cards data-encoding="gzip-base64">([^<]+)<\/script>/,
);
assert.ok(match, "首页缺少 gzip-base64 卡片载荷");
const encoded = match[1];
const payloadBytes = Buffer.byteLength(encoded);
assert.ok(
	payloadBytes <= HOME_PAYLOAD_LIMIT,
	`首页载荷为 ${payloadBytes} bytes，超过 ${HOME_PAYLOAD_LIMIT}`,
);
const payload = JSON.parse(
	new TextDecoder().decode(
		gunzipSync(Buffer.from(encoded, "base64")),
	),
);
assert.equal(payload.cards.length, 70, "首页候选必须保留 70 本");
assert.equal(new Set(payload.cards.map((card) => card.id)).size, 70);
assert.equal(payload.groupIds.length, 6);
assert.ok(payload.cards.every((card) => card.c?.b && card.c?.t));

const report = {
	path: homePath,
	htmlBytes,
	htmlLimitBytes: HOME_HTML_LIMIT,
	payloadBytes,
	payloadLimitBytes: HOME_PAYLOAD_LIMIT,
	cardCount: payload.cards.length,
};
console.log(`PASS ${JSON.stringify(report)}`);
