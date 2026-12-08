import assert from "node:assert/strict";

const PUBLIC_200_ROUTES = [
	"/",
	"/posts",
	"/posts/building-for-the-long-term",
	"/category/development",
	"/tag/opinion",
	"/pages/about",
	"/search?q=static",
	"/rss.xml",
];

const SEED_PUBLISHED_TITLES = [
	"Building for the Long Term",
	"The Case for Static",
	"Learning in Public",
	"Small Tools, Big Impact",
	"Designing with Constraints",
	"A Weekend with a Side Project",
	"Notes on Simplicity",
];

const SEED_CATEGORIES = ["Development", "Design", "Notes"];
const SEED_TAGS = ["Web Development", "Opinion", "Tools", "Creativity"];

const DELETED_FORBIDDEN_MARKERS = [
	"demo-weekly-288",
	"demo-weekly-287",
	"demo-weekly-286",
	"demo-weekly-285",
	"demo-markdown-basic",
	"demo-markdown-gfm",
	"demo-markdown-mdx",
	"LemonMilk's Blog",
	"LemonMilk&#39;s Blog",
	"/category/weekly",
	"/category/docs-02",
	"/category/docs-03",
];

const DELETED_404_ROUTES = [
	"/posts/demo-weekly-288",
	"/posts/demo-markdown-basic",
	"/category/weekly",
	"/category/docs-02",
	"/category/docs-03",
];

async function fetchRoute(baseUrl, route) {
	const url = new URL(route, baseUrl).toString();
	const res = await fetch(url, {
		redirect: "follow",
		headers: {
			"User-Agent": "lemonmilk-emdash-acceptance/1.0",
			"Cache-Control": "no-cache",
		},
	});
	const text = await res.text();
	return { url, status: res.status, headers: res.headers, text };
}

export async function runHttpChecks({ baseUrl, production = false }) {
	const results = [];
	const check = async (name, fn) => {
		try {
			await fn();
			results.push({ name, ok: true });
		} catch (err) {
			results.push({ name, ok: false, error: err.message || String(err) });
		}
	};

	const cache = new Map();
	const getCached = async (route) => {
		if (!cache.has(route)) {
			cache.set(route, await fetchRoute(baseUrl, route));
		}
		return cache.get(route);
	};

	for (const route of PUBLIC_200_ROUTES) {
		await check(`HTTP 200 & healthy body: ${route}`, async () => {
			const { status, headers, text } = await getCached(route);
			assert.equal(status, 200, `Expected 200 on ${route}, got ${status}`);
			assert.ok(text.length > 100, `Response body too small on ${route}`);
			assert.ok(
				!/Internal Server Error|Worker threw exception|Error 1101/i.test(text),
				`Server error text found in ${route}`
			);
			if (route === "/rss.xml") {
				const ct = headers.get("content-type") || "";
				assert.match(ct, /xml/i, `/rss.xml content-type must be XML, got ${ct}`);
				assert.match(text, /<rss[\s>]/i, "/rss.xml must contain <rss>");
				assert.match(text, /<channel>/i, "/rss.xml must contain <channel>");
				assert.match(
					text,
					/building-for-the-long-term/,
					"/rss.xml must include seed post link"
				);
			} else {
				assert.match(text, /<html[\s>]/i, `${route} must return HTML`);
				if (route === "/search?q=static") {
					const plainText = text.replace(/<[^>]+>/g, "");
					assert.match(
						plainText,
						/The Case for Static/,
						"/search?q=static must find 'The Case for Static'"
					);
				}
			}
		});
	}

	await check("HTTP 404 on /nonexistent-route-check", async () => {
		const { status } = await fetchRoute(baseUrl, "/nonexistent-route-check");
		assert.equal(status, 404, `Expected 404 on /nonexistent-route-check, got ${status}`);
	});

	if (production) {
		await check("Production seed-only: no deleted custom posts/categories/title", async () => {
			const pagesToScan = ["/", "/posts", "/search?q=demo", "/rss.xml"];
			for (const route of pagesToScan) {
				const { text } = await getCached(route);
				for (const marker of DELETED_FORBIDDEN_MARKERS) {
					assert.ok(
						!text.includes(marker),
						`Forbidden non-seed marker "${marker}" found on ${route}`
					);
				}
				assert.ok(
					!text.includes("Work in Progress") && !text.includes("work-in-progress"),
					`Draft post "Work in Progress" must not be publicly listed on ${route}`
				);
			}
		});

		for (const goneRoute of DELETED_404_ROUTES) {
			await check(`Production deleted route returns 404: ${goneRoute}`, async () => {
				const { status } = await fetchRoute(baseUrl, goneRoute);
				assert.equal(
					status,
					404,
					`Expected 404 for deleted route ${goneRoute}, got ${status}`
				);
			});
		}

		await check("Production seed-only: initial seed title, posts, categories, tags & about page present", async () => {
			const home = (await getCached("/")).text;
			const posts = (await getCached("/posts")).text;
			const about = (await getCached("/pages/about")).text;

			assert.match(home, /My Blog/, "Home must show seed title 'My Blog'");
			assert.match(
				home,
				/Thoughts on building for the web/,
				"Home must show seed tagline"
			);

			for (const title of SEED_PUBLISHED_TITLES) {
				assert.ok(
					posts.includes(title),
					`/posts must include seed post "${title}"`
				);
			}
			for (const cat of SEED_CATEGORIES) {
				assert.ok(
					home.includes(cat) || posts.includes(cat),
					`Site must include seed category "${cat}"`
				);
			}
			for (const tag of SEED_TAGS) {
				assert.ok(
					home.includes(tag) || posts.includes(tag),
					`Site must include seed tag "${tag}"`
				);
			}
			assert.match(about, /About/, "/pages/about must render seed About page");
		});
	}

	return results;
}
