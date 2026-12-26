import test from "node:test";
import assert from "node:assert/strict";
import { coverRequestProof } from "./cover-request-proof.mjs";

test("cover request proof distinguishes initial and late requests", () => {
	assert.deepEqual(
		coverRequestProof(
			[
				"http://localhost/nice-books/_astro/main.A.js",
				"http://localhost/nice-books/_astro/cover.B.js",
				"http://localhost/nice-books/_astro/cover.B.js?retry=1",
			],
			"cover.B.js",
		),
		{
			coverName: "cover.B.js",
			initial: ["http://localhost/nice-books/_astro/cover.B.js"],
			late: [
				"http://localhost/nice-books/_astro/cover.B.js?retry=1",
			],
			count: 2,
		},
	);
});
