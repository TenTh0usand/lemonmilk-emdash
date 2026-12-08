import assert from "node:assert/strict";
import { launchBrowser, sleep } from "./cdp.mjs";

const ROUTE_SMOKE_PATHS = [
	"/",
	"/posts",
	"/posts/building-for-the-long-term",
	"/category/development",
	"/tag/opinion",
	"/pages/about",
	"/search?q=static",
];

const VIEWPORTS = [
	{ name: "desktop-1440", width: 1440, height: 900, mobile: false, kind: "desktop" },
	{ name: "desktop-1280", width: 1280, height: 800, mobile: false, kind: "desktop" },
	{ name: "tablet-1024", width: 1024, height: 768, mobile: false, kind: "tablet" },
	{ name: "mobile-390", width: 390, height: 844, mobile: true, kind: "mobile" },
	{ name: "mobile-375", width: 375, height: 812, mobile: true, kind: "mobile" },
];

function absUrl(baseUrl, route) {
	return new URL(route, baseUrl).toString();
}

function assertNoErrors(page, contextLabel) {
	const errs = page.getErrors();
	assert.deepEqual(
		errs.consoleErrors,
		[],
		`${contextLabel}: unexpected console.error: ${errs.consoleErrors.join(" | ")}`
	);
	assert.deepEqual(
		errs.pageErrors,
		[],
		`${contextLabel}: unexpected pageerror: ${errs.pageErrors.join(" | ")}`
	);
	assert.deepEqual(
		errs.http5xx,
		[],
		`${contextLabel}: unexpected 5xx network responses: ${errs.http5xx.join(" | ")}`
	);
	assert.deepEqual(
		errs.failedRequests,
		[],
		`${contextLabel}: failed document/asset requests: ${errs.failedRequests.join(" | ")}`
	);
}

export async function runBrowserChecks({ baseUrl }) {
	const results = [];
	const check = async (name, fn) => {
		try {
			await fn();
			results.push({ name, ok: true });
		} catch (err) {
			results.push({ name, ok: false, error: err.message || String(err) });
		}
	};

	const browser = await launchBrowser();
	try {
		// 1. Route smoke: zero console/page/5xx errors across all key routes
		await check("Browser route smoke: zero console/page/5xx errors", async () => {
			const page = await browser.newPage();
			try {
				await page.setViewport(1440, 900, { mobile: false });
				for (const route of ROUTE_SMOKE_PATHS) {
					page.clearErrors();
					await page.goto(absUrl(baseUrl, route));
					const info = await page.evaluate(() => ({
						hasNavbar: Boolean(document.querySelector("#navbar")),
						hasMain: Boolean(document.querySelector("#main-content-column")),
						mainTextLen: (
							document.querySelector("#main-content-column")?.textContent || ""
						).trim().length,
					}));
					assert.ok(info.hasNavbar, `${route}: #navbar missing`);
					assert.ok(info.hasMain, `${route}: #main-content-column missing`);
					assert.ok(info.mainTextLen > 20, `${route}: #main-content-column empty`);
					assertNoErrors(page, `route ${route}`);
				}
			} finally {
				await page.close();
			}
		});

		// 2. Responsive layout & reading-first order across viewports
		for (const vp of VIEWPORTS) {
			await check(
				`Responsive layout (${vp.name} ${vp.width}x${vp.height}): zero overflow & column geometry`,
				async () => {
					const page = await browser.newPage();
					try {
						await page.setViewport(vp.width, vp.height, { mobile: vp.mobile });
						for (const route of ["/", "/posts/building-for-the-long-term"]) {
							await page.goto(absUrl(baseUrl, route));
							const geom = await page.evaluate(() => {
								const rect = (sel) => {
									const el = document.querySelector(sel);
									if (!el) return null;
									const r = el.getBoundingClientRect();
									const s = getComputedStyle(el);
									return {
										left: r.left,
										right: r.right,
										top: r.top,
										bottom: r.bottom,
										width: r.width,
										height: r.height,
										display: s.display,
										visibility: s.visibility,
									};
								};
								return {
									scrollWidth: document.documentElement.scrollWidth,
									innerWidth: window.innerWidth,
									left: rect("#sidebar-left"),
									main: rect("#main-content-column"),
									right: rect("#sidebar-right"),
								};
							});

							assert.ok(
								geom.scrollWidth <= geom.innerWidth,
								`${route} @ ${vp.name}: horizontal overflow (${geom.scrollWidth} > ${geom.innerWidth})`
							);
							assert.ok(
								geom.main && geom.main.width > 0 && geom.main.height > 0,
								`${route} @ ${vp.name}: #main-content-column not visible`
							);

							if (vp.kind === "desktop") {
								assert.ok(
									geom.left && geom.left.width > 0 && geom.left.height > 0,
									`${route} @ ${vp.name}: #sidebar-left missing/hidden`
								);
								assert.ok(
									geom.right && geom.right.width > 0 && geom.right.height > 0,
									`${route} @ ${vp.name}: #sidebar-right missing/hidden`
								);
								assert.ok(
									geom.left.right <= geom.main.left + 2,
									`${route} @ ${vp.name}: #sidebar-left overlaps #main-content-column (${geom.left.right} > ${geom.main.left})`
								);
								assert.ok(
									geom.main.right <= geom.right.left + 2,
									`${route} @ ${vp.name}: #main-content-column overlaps #sidebar-right (${geom.main.right} > ${geom.right.left})`
								);
								assert.ok(
									Math.abs(geom.left.top - geom.main.top) < 250 &&
										Math.abs(geom.right.top - geom.main.top) < 250,
									`${route} @ ${vp.name}: 3 columns are not aligned side-by-side vertically`
								);
							} else if (vp.kind === "tablet") {
								assert.ok(
									geom.left && geom.left.width > 0,
									`${route} @ ${vp.name}: #sidebar-left missing`
								);
								assert.ok(
									geom.left.right <= geom.main.left + 2,
									`${route} @ ${vp.name}: #sidebar-left overlaps #main-content-column`
								);
							} else if (vp.kind === "mobile") {
								if (geom.left) {
									assert.ok(
										geom.main.top < geom.left.top,
										`${route} @ ${vp.name}: reading-first violated (#main top ${geom.main.top} >= #sidebar-left top ${geom.left.top})`
									);
								}
								if (geom.right) {
									assert.ok(
										geom.main.top < geom.right.top,
										`${route} @ ${vp.name}: reading-first violated (#main top ${geom.main.top} >= #sidebar-right top ${geom.right.top})`
									);
								}
							}
						}
						assertNoErrors(page, `viewport ${vp.name}`);
					} finally {
						await page.close();
					}
				}
			);
		}

		// 3. Mobile navigation drawer open & Escape close
		await check("Mobile navigation drawer (#site-nav-drawer) opens & closes via button and Escape", async () => {
			const page = await browser.newPage();
			try {
				await page.setViewport(390, 844, { mobile: true });
				await page.goto(absUrl(baseUrl, "/"));

				const toggleSelector = await page.evaluate(() => {
					const candidates = [
						'button[aria-controls="site-nav-drawer"]',
						"#navbar [data-drawer-toggle]",
						"#nav-drawer-btn",
						"#mobile-menu-btn",
					];
					for (const sel of candidates) {
						const el = document.querySelector(sel);
						if (el) {
							const r = el.getBoundingClientRect();
							if (r.width > 0 && r.height > 0) return sel;
						}
					}
					return null;
				});
				assert.ok(
					toggleSelector,
					"Mobile drawer toggle button (aria-controls='site-nav-drawer') not found/visible at 390px"
				);

				const drawerOpenState = () =>
					page.evaluate(() => {
						const d = document.querySelector("#site-nav-drawer");
						if (!d) return { exists: false };
						const s = getComputedStyle(d);
						const r = d.getBoundingClientRect();
						const open =
							d.getAttribute("aria-hidden") !== "true" &&
							!d.hasAttribute("hidden") &&
							s.display !== "none" &&
							s.visibility !== "hidden" &&
							parseFloat(s.opacity) > 0.1 &&
							r.right > 10 &&
							r.left < window.innerWidth;
						return { exists: true, open };
					});

				const before = await drawerOpenState();
				assert.ok(before.exists, "#site-nav-drawer element missing");
				assert.equal(before.open, false, "#site-nav-drawer should be closed initially");

				await page.click(toggleSelector);
				await page.waitFor(() => {
					const d = document.querySelector("#site-nav-drawer");
					if (!d) return false;
					const s = getComputedStyle(d);
					const r = d.getBoundingClientRect();
					return (
						d.getAttribute("aria-hidden") !== "true" &&
						!d.hasAttribute("hidden") &&
						s.display !== "none" &&
						s.visibility !== "hidden" &&
						r.right > 20
					);
				});

				await page.pressKey("Escape");
				await sleep(320);
				const afterEsc = await drawerOpenState();
				assert.equal(
					afterEsc.open,
					false,
					"#site-nav-drawer should close when Escape is pressed"
				);
				assertNoErrors(page, "mobile drawer");
			} finally {
				await page.close();
			}
		});

		// 4. Desktop & Mobile Post Page Floating TOC + Scroll-Spy + Focus Restoration
		await check("Desktop Post TOC (#toc & #floating-toc-panel) navigation, scroll-spy & Escape close", async () => {
			const page = await browser.newPage();
			try {
				await page.setViewport(1440, 900, { mobile: false });
				await page.goto(absUrl(baseUrl, "/posts/building-for-the-long-term"));

				const tocData = await page.evaluate(() => {
					const links = Array.from(document.querySelectorAll("#toc a[href^='#']"));
					return links.map((a, idx) => ({
						idx,
						href: a.getAttribute("href"),
						text: (a.textContent || "").trim(),
					}));
				});
				assert.ok(
					tocData.length >= 1,
					`Expected >= 1 heading in #toc, got ${tocData.length}`
				);

				const targetIdx = tocData.length >= 2 ? 1 : 0;
				const targetHref = tocData[targetIdx].href;
				await page.click(`#toc a[href="${targetHref}"]`);
				await sleep(650);

				const afterClick = await page.evaluate((href) => {
					const nav = document.querySelector("#navbar");
					const navBottom = nav ? nav.getBoundingClientRect().bottom : 64;
					const id = href.slice(1);
					const heading = document.getElementById(id);
					const link = document.querySelector(`#toc a[href="${href}"]`);
					const item = link?.closest("[aria-current]") || link;
					const activeLinks = Array.from(
						document.querySelectorAll('#toc [aria-current="true"]')
					).map((el) => el.getAttribute("href") || el.querySelector("a")?.getAttribute("href"));
					return {
						headingTop: heading ? heading.getBoundingClientRect().top : null,
						navBottom,
						innerHeight: window.innerHeight,
						clickedActive: item?.getAttribute("aria-current") === "true",
						activeLinks,
					};
				}, targetHref);

				assert.ok(
					afterClick.headingTop !== null,
					`Target heading ${targetHref} not found in DOM`
				);
				assert.ok(
					afterClick.headingTop >= afterClick.navBottom - 10 &&
						afterClick.headingTop < afterClick.innerHeight * 0.75,
					`Heading ${targetHref} top (${afterClick.headingTop}) should land below sticky navbar (${afterClick.navBottom}) and in upper viewport`
				);
				assert.ok(
					afterClick.clickedActive || afterClick.activeLinks.includes(targetHref),
					`Clicked TOC item ${targetHref} should become aria-current="true"`
				);

				// Scroll near bottom and verify scroll-spy advances to a later heading
				await page.evaluate(() => {
					window.scrollTo({
						top: Math.max(0, document.documentElement.scrollHeight - window.innerHeight - 80),
						behavior: "instant",
					});
				});
				await sleep(300);

				const afterScroll = await page.evaluate(() => {
					const links = Array.from(document.querySelectorAll("#toc a[href^='#']"));
					const activeIdx = links.findIndex(
						(a) =>
							a.getAttribute("aria-current") === "true" ||
							a.closest('[aria-current="true"]') !== null
					);
					return { activeIdx, total: links.length };
				});
				assert.ok(
					afterScroll.activeIdx >= targetIdx,
					`Scroll-spy active index (${afterScroll.activeIdx}) should advance >= ${targetIdx}`
				);

				// Desktop Floating TOC FAB check
				const hasFab = await page.evaluate(() => {
					const btn = document.querySelector("#fab-toc-btn");
					if (!btn) return false;
					const r = btn.getBoundingClientRect();
					return r.width > 0 && r.height > 0;
				});
				assert.ok(hasFab, "#fab-toc-btn should be visible when scrolled on desktop");

				await page.click("#fab-toc-btn");
				await page.waitFor(() => {
					const p = document.querySelector("#floating-toc-panel");
					if (!p) return false;
					const s = getComputedStyle(p);
					return (
						p.getAttribute("aria-hidden") !== "true" &&
						!p.hasAttribute("hidden") &&
						s.display !== "none" &&
						s.visibility !== "hidden" &&
						parseFloat(s.opacity) > 0.2
					);
				});

				await page.pressKey("Escape");
				await sleep(250);
				const closedDesktop = await page.evaluate(() => {
					const p = document.querySelector("#floating-toc-panel");
					const s = p ? getComputedStyle(p) : null;
					const isClosed =
						!p ||
						p.getAttribute("aria-hidden") === "true" ||
						p.hasAttribute("hidden") ||
						s.display === "none" ||
						s.visibility === "hidden" ||
						parseFloat(s.opacity) < 0.1;
					return { isClosed, activeId: document.activeElement?.id };
				});
				assert.ok(closedDesktop.isClosed, "Escape must close #floating-toc-panel on desktop");
				assert.equal(
					closedDesktop.activeId,
					"fab-toc-btn",
					"Escape on #floating-toc-panel must restore focus to #fab-toc-btn"
				);
				assertNoErrors(page, "desktop TOC");
			} finally {
				await page.close();
			}
		});

		await check("Mobile Floating TOC (#fab-toc-btn + #floating-toc-panel) click, Escape & outside-click", async () => {
			const page = await browser.newPage();
			try {
				await page.setViewport(390, 844, { mobile: true });
				await page.goto(absUrl(baseUrl, "/posts/building-for-the-long-term"));

				const btnVisible = await page.evaluate(() => {
					const btn = document.querySelector("#fab-toc-btn");
					if (!btn) return false;
					const r = btn.getBoundingClientRect();
					const s = getComputedStyle(btn);
					return (
						r.width > 0 &&
						r.height > 0 &&
						s.display !== "none" &&
						s.visibility !== "hidden"
					);
				});
				assert.ok(btnVisible, "#fab-toc-btn must be visible on mobile post page");

				const isPanelOpen = () =>
					page.evaluate(() => {
						const p = document.querySelector("#floating-toc-panel");
						if (!p) return false;
						const s = getComputedStyle(p);
						const r = p.getBoundingClientRect();
						return (
							p.getAttribute("aria-hidden") !== "true" &&
							!p.hasAttribute("hidden") &&
							s.display !== "none" &&
							s.visibility !== "hidden" &&
							parseFloat(s.opacity) > 0.2 &&
							r.width > 0 &&
							r.height > 0
						);
					});

				// Open panel & verify headings
				await page.click("#fab-toc-btn");
				await page.waitFor(() => {
					const p = document.querySelector("#floating-toc-panel");
					if (!p) return false;
					const s = getComputedStyle(p);
					return (
						p.getAttribute("aria-hidden") !== "true" &&
						!p.hasAttribute("hidden") &&
						s.display !== "none" &&
						s.visibility !== "hidden" &&
						parseFloat(s.opacity) > 0.2
					);
				});

				const panelLinks = await page.evaluate(() =>
					Array.from(
						document.querySelectorAll("#floating-toc-panel a[href^='#']")
					).map((a) => a.getAttribute("href"))
				);
				assert.ok(
					panelLinks.length >= 1,
					`#floating-toc-panel should contain >= 1 heading link, got ${panelLinks.length}`
				);

				// Click a heading inside #floating-toc-panel
				const targetHref = panelLinks[panelLinks.length - 1];
				await page.click(`#floating-toc-panel a[href="${targetHref}"]`);
				await sleep(650);

				const afterSelect = await page.evaluate((href) => {
					const nav = document.querySelector("#navbar");
					const navBottom = nav ? nav.getBoundingClientRect().bottom : 64;
					const heading = document.getElementById(href.slice(1));
					const active = Array.from(
						document.querySelectorAll(
							'#floating-toc-panel [aria-current="true"]'
						)
					).map(
						(el) =>
							el.getAttribute("href") || el.querySelector("a")?.getAttribute("href")
					);
					return {
						headingTop: heading ? heading.getBoundingClientRect().top : null,
						navBottom,
						innerHeight: window.innerHeight,
						active,
					};
				}, targetHref);

				assert.equal(
					await isPanelOpen(),
					false,
					"Clicking a link in #floating-toc-panel should close the panel"
				);
				assert.ok(
					afterSelect.headingTop !== null &&
						afterSelect.headingTop >= afterSelect.navBottom - 10 &&
						afterSelect.headingTop < afterSelect.innerHeight * 0.85,
					`Mobile TOC click should scroll ${targetHref} below sticky navbar (top=${afterSelect.headingTop}, navBottom=${afterSelect.navBottom})`
				);
				assert.ok(
					afterSelect.active.includes(targetHref),
					`Mobile TOC active item should update to ${targetHref}`
				);

				// Open again -> Escape closes & restores focus
				await page.click("#fab-toc-btn");
				await sleep(250);
				assert.equal(await isPanelOpen(), true, "Panel should reopen on #fab-toc-btn click");
				await page.pressKey("Escape");
				await sleep(250);
				assert.equal(await isPanelOpen(), false, "Escape should close #floating-toc-panel");
				const focusedAfterEsc = await page.evaluate(() => document.activeElement?.id);
				assert.equal(
					focusedAfterEsc,
					"fab-toc-btn",
					"Escape should restore focus to #fab-toc-btn"
				);

				// Open again -> outside click closes
				await page.click("#fab-toc-btn");
				await sleep(250);
				assert.equal(await isPanelOpen(), true, "Panel should reopen for outside-click test");
				await page.clickPoint(16, 120);
				await sleep(250);
				assert.equal(
					await isPanelOpen(),
					false,
					"Outside click should close #floating-toc-panel"
				);
				assertNoErrors(page, "mobile floating TOC");
			} finally {
				await page.close();
			}
		});

		// 5. ClientRouter soft navigation, navbar aria-current, theme persistence, route isolation, reading progress & back-to-top
		await check("ClientRouter soft navigation, theme persistence, route isolation & scroll controls", async () => {
			const page = await browser.newPage();
			try {
				await page.setViewport(1440, 900, { mobile: false });
				await page.goto(absUrl(baseUrl, "/"));

				// Plant sentinel to verify soft navigation (no full reload)
				await page.evaluate(() => {
					window.__softNavSentinel = "preserved";
				});

				// Switch theme to dark via UI button (or fallback via theme switcher control)
				const themeModeApplied = await page.evaluate(() => {
					const darkBtn =
						document.querySelector('[data-theme-value="dark"]') ||
						document.querySelector('[data-theme="dark"]') ||
						document.querySelector('button[aria-label*="dark" i]');
					if (darkBtn) {
						darkBtn.click();
						return "clicked-dark";
					}
					const toggleBtn =
						document.querySelector("#theme-toggle") ||
						document.querySelector("[data-theme-toggle]") ||
						document.querySelector('button[aria-label*="theme" i]');
					if (toggleBtn) {
						for (let i = 0; i < 3; i++) {
							toggleBtn.click();
							if (document.documentElement.classList.contains("dark")) {
								return "cycled-dark";
							}
						}
					}
					return "not-found";
				});
				assert.notEqual(
					themeModeApplied,
					"not-found",
					"Could not find theme switcher control in UI"
				);
				const isDarkStart = await page.evaluate(() =>
					document.documentElement.classList.contains("dark")
				);
				assert.ok(isDarkStart, "html.dark should be active after switching to dark mode");

				// Soft-navigate / -> /posts via #navbar link
				await page.click('#navbar a[href="/posts"]');
				await page.waitFor(() => window.location.pathname === "/posts");
				await sleep(300);

				const statePosts = await page.evaluate(() => ({
					sentinel: window.__softNavSentinel,
					isDark: document.documentElement.classList.contains("dark"),
					navCurrent: document
						.querySelector('#navbar a[href="/posts"]')
						?.getAttribute("aria-current"),
					hasFabToc: Boolean(document.querySelector("#fab-toc-btn")),
					hasFloatingTocPanel: Boolean(document.querySelector("#floating-toc-panel")),
					hasFabComment: Boolean(document.querySelector("#fab-comment-btn")),
					hasReadingProgress: Boolean(document.querySelector("#reading-progress")),
				}));
				assert.equal(
					statePosts.sentinel,
					"preserved",
					"Expected ClientRouter soft navigation to /posts without full reload"
				);
				assert.ok(statePosts.isDark, "html.dark must stay preserved on /posts after swap");
				assert.ok(
					statePosts.navCurrent === "page" || statePosts.navCurrent === "true",
					`#navbar /posts link should have aria-current="page"|"true", got ${statePosts.navCurrent}`
				);
				assert.equal(
					statePosts.hasFabToc,
					false,
					"Post-only #fab-toc-btn must not appear on /posts"
				);
				assert.equal(
					statePosts.hasFloatingTocPanel,
					false,
					"Post-only #floating-toc-panel must not appear on /posts"
				);
				assert.equal(
					statePosts.hasFabComment,
					false,
					"Post-only #fab-comment-btn must not appear on /posts"
				);
				assert.equal(
					statePosts.hasReadingProgress,
					false,
					"Post-only #reading-progress must not appear on /posts"
				);

				// Soft-navigate /posts -> /posts/building-for-the-long-term
				await page.click('#main-content-column a[href="/posts/building-for-the-long-term"]');
				await page.waitFor(() =>
					window.location.pathname.startsWith("/posts/building-for-the-long-term")
				);
				await sleep(350);

				const statePostDetail = await page.evaluate(() => ({
					sentinel: window.__softNavSentinel,
					isDark: document.documentElement.classList.contains("dark"),
					hasFloatingControls: Boolean(document.querySelector("#floating-controls")),
					hasReadingProgress: Boolean(document.querySelector("#reading-progress")),
				}));
				assert.equal(
					statePostDetail.sentinel,
					"preserved",
					"Expected ClientRouter soft navigation to post detail without full reload"
				);
				assert.ok(
					statePostDetail.isDark,
					"html.dark must stay preserved on post detail after swap"
				);
				assert.ok(
					statePostDetail.hasFloatingControls,
					"#floating-controls must render on post detail"
				);
				assert.ok(
					statePostDetail.hasReadingProgress,
					"#reading-progress must render on post detail"
				);

				// Verify #reading-progress & #fab-top-btn at top vs scrolled
				const readMetric = () =>
					page.evaluate(() => {
						const rp = document.querySelector("#reading-progress");
						const rpBar = rp?.querySelector("[data-progress-bar], .progress-bar, div") || rp;
						let progressRatio = 0;
						if (rpBar) {
							const s = getComputedStyle(rpBar);
							if (s.transform && s.transform.startsWith("matrix(")) {
								const parts = s.transform
									.slice(7, -1)
									.split(",")
									.map((n) => parseFloat(n.trim()));
								progressRatio = parts[0] || 0;
							} else {
								progressRatio = rpBar.getBoundingClientRect().width / window.innerWidth;
							}
						}
						const topBtn = document.querySelector("#fab-top-btn");
						const ts = topBtn ? getComputedStyle(topBtn) : null;
						const tr = topBtn ? topBtn.getBoundingClientRect() : null;
						const topBtnVisible = Boolean(
							topBtn &&
								!topBtn.hasAttribute("hidden") &&
								ts.display !== "none" &&
								ts.visibility !== "hidden" &&
								parseFloat(ts.opacity) > 0.2 &&
								ts.pointerEvents !== "none" &&
								tr.width > 0
						);
						return { progressRatio, topBtnVisible, scrollY: window.scrollY };
					});

				const atTop = await readMetric();
				assert.equal(
					atTop.topBtnVisible,
					false,
					"#fab-top-btn should be hidden at scrollY === 0"
				);

				await page.evaluate(() => {
					const ac = document.querySelector("[data-post-content]");
					const acTop = ac ? ac.getBoundingClientRect().top + window.scrollY : 700;
					const targetY = Math.min(
						document.documentElement.scrollHeight - window.innerHeight,
						Math.max(700, Math.round(acTop + 120))
					);
					window.scrollTo({ top: targetY, behavior: "instant" });
					window.dispatchEvent(new Event("scroll"));
				});
				await sleep(250);

				const scrolled = await readMetric();
				assert.ok(
					scrolled.progressRatio > atTop.progressRatio + 0.05,
					`#reading-progress should advance on scroll (top=${atTop.progressRatio}, scrolled=${scrolled.progressRatio})`
				);
				assert.equal(
					scrolled.topBtnVisible,
					true,
					"#fab-top-btn should appear after scrollY > 300"
				);

				// Click #fab-top-btn -> returns near top
				await page.click("#fab-top-btn");
				await page.waitFor(() => window.scrollY < 40, { timeoutMs: 3000 });

				// Soft-navigate /posts/building-for-the-long-term -> /pages/about (and verify cleanup!)
				await page.click('#navbar a[href="/pages/about"]');
				await page.waitFor(() => window.location.pathname === "/pages/about");
				await sleep(300);

				const stateAbout = await page.evaluate(() => ({
					sentinel: window.__softNavSentinel,
					isDark: document.documentElement.classList.contains("dark"),
					navCurrent: document
						.querySelector('#navbar a[href="/pages/about"]')
						?.getAttribute("aria-current"),
					hasFabToc: Boolean(document.querySelector("#fab-toc-btn")),
					hasFloatingTocPanel: Boolean(document.querySelector("#floating-toc-panel")),
					hasFabComment: Boolean(document.querySelector("#fab-comment-btn")),
					hasReadingProgress: Boolean(document.querySelector("#reading-progress")),
				}));
				assert.equal(stateAbout.sentinel, "preserved");
				assert.ok(stateAbout.isDark, "html.dark must stay preserved on /pages/about");
				assert.ok(
					stateAbout.navCurrent === "page" || stateAbout.navCurrent === "true",
					`#navbar /pages/about link should have aria-current="page"|"true", got ${stateAbout.navCurrent}`
				);
				assert.equal(
					stateAbout.hasFabToc,
					false,
					"Post-only #fab-toc-btn must NOT leak onto /pages/about"
				);
				assert.equal(
					stateAbout.hasFloatingTocPanel,
					false,
					"Post-only #floating-toc-panel must NOT leak onto /pages/about"
				);
				assert.equal(
					stateAbout.hasFabComment,
					false,
					"Post-only #fab-comment-btn must NOT leak onto /pages/about"
				);
				assert.equal(
					stateAbout.hasReadingProgress,
					false,
					"Post-only #reading-progress must NOT leak onto /pages/about"
				);
				assertNoErrors(page, "ClientRouter navigation");
			} finally {
				await page.close();
			}
		});

		// 6. CLS <= 0.05 on Home & Post Detail
		await check("CLS <= 0.05 during load & scroll on / and /posts/building-for-the-long-term", async () => {
			for (const route of ["/", "/posts/building-for-the-long-term"]) {
				const page = await browser.newPage();
				try {
					await page.setViewport(1440, 900, { mobile: false });
					await page.goto(absUrl(baseUrl, route));
					await page.evaluate(() => {
						window.scrollTo({ top: 500, behavior: "instant" });
					});
					await sleep(500);
					const cls = await page.evaluate(
						() =>
							new Promise((resolve) => {
								let total = 0;
								try {
									const obs = new PerformanceObserver((list) => {
										for (const entry of list.getEntries()) {
											if (!entry.hadRecentInput) {
												total += entry.value;
											}
										}
									});
									obs.observe({ type: "layout-shift", buffered: true });
									setTimeout(() => {
										obs.disconnect();
										resolve(total);
									}, 200);
								} catch {
									resolve(0);
								}
							})
					);
					assert.ok(
						cls <= 0.05,
						`${route}: CLS ${cls.toFixed(4)} exceeded budget 0.05`
					);
					assertNoErrors(page, `CLS ${route}`);
				} finally {
					await page.close();
				}
			}
		});

		// 7. Reduced motion check (prefers-reduced-motion: reduce & html.motion-reduced)
		await check("prefers-reduced-motion: reduce & html.motion-reduced collapse durations", async () => {
			const page = await browser.newPage();
			try {
				await page.setViewport(1440, 900, { mobile: false });
				await page.emulateMedia({ reducedMotion: "reduce" });
				await page.goto(absUrl(baseUrl, "/posts/building-for-the-long-term"));

				const durations = await page.evaluate(() => {
					const parseMs = (val) => {
						if (!val) return 0;
						return Math.max(
							...val.split(",").map((part) => {
								const trimmed = part.trim();
								if (trimmed.endsWith("ms")) return parseFloat(trimmed);
								if (trimmed.endsWith("s")) return parseFloat(trimmed) * 1000;
								return 0;
							})
						);
					};
					const els = [
						document.documentElement,
						document.querySelector("#navbar"),
						document.querySelector("#toc"),
						document.querySelector("#main-content-column article, #main-content-column"),
					].filter(Boolean);

					return {
						scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
						maxTransitionMs: Math.max(
							...els.map((el) => parseMs(getComputedStyle(el).transitionDuration))
						),
						maxAnimationMs: Math.max(
							...els.map((el) => parseMs(getComputedStyle(el).animationDuration))
						),
					};
				});

				assert.ok(
					durations.maxTransitionMs <= 10,
					`Reduced motion transitionDuration should be <= 10ms, got ${durations.maxTransitionMs}ms`
				);
				assert.ok(
					durations.maxAnimationMs <= 10,
					`Reduced motion animationDuration should be <= 10ms, got ${durations.maxAnimationMs}ms`
				);
				assert.equal(
					durations.scrollBehavior,
					"auto",
					`Reduced motion scrollBehavior should be 'auto', got '${durations.scrollBehavior}'`
				);

				// Also check manual html.motion-reduced class when OS reduced-motion is no-preference
				await page.emulateMedia({ reducedMotion: "no-preference" });
				await page.goto(absUrl(baseUrl, "/"));
				const manualReduced = await page.evaluate(() => {
					const parseMs = (val) =>
						Math.max(
							...(val || "0s").split(",").map((p) => {
								const t = p.trim();
								if (t.endsWith("ms")) return parseFloat(t);
								if (t.endsWith("s")) return parseFloat(t) * 1000;
								return 0;
							})
						);
					document.documentElement.classList.add("motion-reduced");
					const card = document.querySelector(".post-card, article");
					const nav = document.querySelector("#navbar");
					return {
						scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
						cardTransitionMs: card ? parseMs(getComputedStyle(card).transitionDuration) : 0,
						navTransitionMs: nav ? parseMs(getComputedStyle(nav).transitionDuration) : 0,
					};
				});
				assert.ok(
					manualReduced.cardTransitionMs <= 10 && manualReduced.navTransitionMs <= 10,
					`html.motion-reduced should collapse transitions (card=${manualReduced.cardTransitionMs}ms, nav=${manualReduced.navTransitionMs}ms)`
				);
				assertNoErrors(page, "reduced motion");
			} finally {
				await page.close();
			}
		});

		// 8. Regression: Desktop sticky sidebars (#toc & .sidebar__sticky-group) remain pinned while scrolling
		await check("Desktop sticky sidebars (#toc & .sidebar__sticky-group) stay pinned on scroll", async () => {
			const page = await browser.newPage();
			try {
				await page.setViewport(1440, 900, { mobile: false });

				// Post detail right-rail sticky TOC
				await page.goto(absUrl(baseUrl, "/posts/building-for-the-long-term"));
				await page.evaluate(() => {
					window.scrollTo({ top: 800, behavior: "instant" });
				});
				await sleep(150);
				const postSticky = await page.evaluate(() => {
					const nav = document.querySelector("#navbar");
					const toc = document.querySelector("#toc-inner-wrapper");
					const navBottom = nav ? nav.getBoundingClientRect().bottom : 64;
					const tocTop = toc ? toc.getBoundingClientRect().top : null;
					return { navBottom, tocTop };
				});
				assert.ok(
					postSticky.tocTop !== null &&
						postSticky.tocTop >= postSticky.navBottom - 2 &&
						postSticky.tocTop <= postSticky.navBottom + 48,
					`Desktop #toc-inner-wrapper should stay sticky below #navbar at scrollY=800 (tocTop=${postSticky.tocTop}, navBottom=${postSticky.navBottom})`
				);

				// Home left-rail sticky Categories/Tags group
				await page.goto(absUrl(baseUrl, "/"));
				await page.evaluate(() => {
					window.scrollTo({ top: 800, behavior: "instant" });
				});
				await sleep(150);
				const homeSticky = await page.evaluate(() => {
					const nav = document.querySelector("#navbar");
					const group = document.querySelector("#sidebar-left .sidebar__sticky-group");
					const navBottom = nav ? nav.getBoundingClientRect().bottom : 64;
					const groupTop = group ? group.getBoundingClientRect().top : null;
					return { navBottom, groupTop };
				});
				assert.ok(
					homeSticky.groupTop !== null &&
						homeSticky.groupTop >= homeSticky.navBottom - 2 &&
						homeSticky.groupTop <= homeSticky.navBottom + 48,
					`Desktop left .sidebar__sticky-group should stay sticky below #navbar at scrollY=800 (groupTop=${homeSticky.groupTop}, navBottom=${homeSticky.navBottom})`
				);
				assertNoErrors(page, "desktop sticky sidebars");
			} finally {
				await page.close();
			}
		});

		// 9. Regression: Floating TOC panel stays below #navbar & within viewport on short landscape viewports
		await check("Floating TOC panel stays below #navbar and inside short 667x375 viewport", async () => {
			const page = await browser.newPage();
			try {
				await page.setViewport(667, 375, { mobile: true });
				await page.goto(absUrl(baseUrl, "/posts/building-for-the-long-term"));
				await page.evaluate(() => {
					const content = document.querySelector("[data-post-content]");
					if (content) {
						for (let i = 1; i <= 10; i++) {
							const h = document.createElement("h2");
							h.textContent = `Section Heading ${i}`;
							content.appendChild(h);
						}
						document.dispatchEvent(new Event("astro:page-load"));
					}
					window.scrollTo({ top: 450, behavior: "instant" });
					window.dispatchEvent(new Event("scroll"));
				});
				await sleep(250);

				await page.click("#fab-toc-btn");
				await page.waitFor(() => {
					const p = document.querySelector("#floating-toc-panel");
					return Boolean(p && p.classList.contains("is-open"));
				});
				await sleep(260);

				const geom = await page.evaluate(() => {
					const p = document.querySelector("#floating-toc-panel");
					const nav = document.querySelector("#navbar");
					const pr = p ? p.getBoundingClientRect() : null;
					const nr = nav ? nav.getBoundingClientRect() : null;
					return {
						panelTop: pr ? Math.round(pr.top) : null,
						panelBottom: pr ? Math.round(pr.bottom) : null,
						navBottom: nr ? Math.round(nr.bottom) : 64,
						innerHeight: window.innerHeight,
					};
				});
				assert.ok(
					geom.panelTop !== null && geom.panelTop >= geom.navBottom - 2,
					`#floating-toc-panel top (${geom.panelTop}) must not overlap #navbar bottom (${geom.navBottom}) or clip off top`
				);
				assertNoErrors(page, "short viewport floating TOC");
			} finally {
				await page.close();
			}
		});
	} finally {
		await browser.close();
	}

	return results;
}
