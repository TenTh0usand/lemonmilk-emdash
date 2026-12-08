import { initPostToc } from "./toc";

export const EASING_EMPHASIZED = "cubic-bezier(0.2, 0, 0, 1)";
export const EASING_DECELERATE = "cubic-bezier(0.05, 0.7, 0.1, 1)";
export const EASING_ACCELERATE = "cubic-bezier(0.3, 0, 0.8, 0.15)";

export function prefersReducedMotion(): boolean {
	if (typeof window === "undefined") return false;
	return (
		window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ||
		document.documentElement.classList.contains("motion-reduced")
	);
}

export function revealIn(
	el: HTMLElement,
	params: { delay?: number; duration?: number } = {},
): void {
	if (prefersReducedMotion()) return;
	el.animate(
		[
			{ opacity: 0, transform: "translateY(0.375rem) scale(0.92)" },
			{ opacity: 1, transform: "translateY(0) scale(1)" },
		],
		{
			duration: params.duration ?? 240,
			delay: params.delay ?? 0,
			easing: EASING_DECELERATE,
			fill: "both",
		},
	);
}

export async function fadeOutThenHide(
	el: HTMLElement,
	duration = 150,
): Promise<void> {
	if (prefersReducedMotion() || el.classList.contains("hidden")) {
		el.classList.add("hidden");
		return;
	}
	const anim = el.animate(
		[
			{ opacity: 1, transform: "scale(1)" },
			{ opacity: 0, transform: "scale(0.88)" },
		],
		{
			duration,
			easing: EASING_ACCELERATE,
			fill: "forwards",
		},
	);
	try {
		await anim.finished;
	} catch {
		el.classList.add("hidden");
		anim.cancel();
		return;
	}
	el.classList.add("hidden");
	anim.cancel();
}

export function flipFromRect(
	el: HTMLElement,
	rect: DOMRect,
	duration = 240,
): void {
	if (prefersReducedMotion()) return;
	const nextRect = el.getBoundingClientRect();
	const dx = rect.left - nextRect.left;
	const dy = rect.top - nextRect.top;
	if (!dx && !dy) return;
	el.animate(
		[
			{ transform: `translate(${dx}px, ${dy}px)` },
			{ transform: "translate(0, 0)" },
		],
		{ duration, easing: EASING_EMPHASIZED },
	);
}

function readCookie(name: string): string | null {
	const prefix = `${name}=`;
	const row = document.cookie.split("; ").find((item) => item.startsWith(prefix));
	return row ? row.slice(prefix.length) : null;
}

function writeCookie(name: string, value: string, maxAge = 31536000): void {
	const secure = location.protocol === "https:" ? "; Secure" : "";
	if (!value) {
		document.cookie = `${name}=; path=/; max-age=0; SameSite=Lax${secure}`;
	} else {
		document.cookie = `${name}=${value}; path=/; max-age=${maxAge}; SameSite=Lax${secure}`;
	}
}

function readReducedMotionPref(): boolean {
	try {
		if (localStorage.getItem("mc-motion") === "reduced") return true;
	} catch {
		// ignore storage restrictions
	}
	return readCookie("motion-reduced") === "1";
}

function writeReducedMotionPref(reduced: boolean): void {
	try {
		if (reduced) {
			localStorage.setItem("mc-motion", "reduced");
		} else {
			localStorage.removeItem("mc-motion");
		}
	} catch {
		// ignore
	}
	writeCookie("motion-reduced", reduced ? "1" : "");
}

function restoreRootStateBeforePaint(): void {
	const root = document.documentElement;
	root.classList.add("motion-ready");

	const theme = readCookie("theme");
	root.classList.remove("light", "dark");
	if (theme === "light" || theme === "dark") {
		root.classList.add(theme);
	}

	root.classList.toggle("motion-reduced", readReducedMotionPref());
}

function shouldBypassClientRouter(targetUrl?: URL): boolean {
	if (document.getElementById("emdash-toolbar")) return true;

	const checkParams = (url: URL | Location): boolean => {
		const params = new URLSearchParams(url.search);
		return (
			params.has("_edit") ||
			params.has("preview") ||
			params.has("emdash_preview")
		);
	};

	if (checkParams(window.location)) return true;
	if (targetUrl && checkParams(targetUrl)) return true;
	return false;
}

let routeProgressTimer: number | undefined;
function startRouteProgress(): void {
	const bar = document.getElementById("route-progress");
	if (!bar) return;
	window.clearTimeout(routeProgressTimer);
	bar.classList.add("is-active");
	bar.style.transform = "scaleX(0.32)";
	routeProgressTimer = window.setTimeout(() => {
		if (bar.classList.contains("is-active")) {
			bar.style.transform = "scaleX(0.76)";
		}
	}, 120);
}

function completeRouteProgress(): void {
	const bar = document.getElementById("route-progress");
	if (!bar) return;
	window.clearTimeout(routeProgressTimer);
	if (!bar.classList.contains("is-active")) return;
	bar.style.transform = "scaleX(1)";
	routeProgressTimer = window.setTimeout(() => {
		bar.classList.remove("is-active");
		bar.style.transform = "scaleX(0)";
	}, 200);
}

function syncNavbarState(): void {
	const navbar = document.getElementById("navbar");
	if (!navbar) return;

	const trailingSlash = /\/$/;
	const currentPath = window.location.pathname.replace(trailingSlash, "") || "/";
	const links = Array.from(
		navbar.querySelectorAll<HTMLAnchorElement>("[data-nav-link]"),
	);

	let activeLink: HTMLAnchorElement | null = null;
	for (const link of links) {
		const rawUrl = link.getAttribute("href") || "";
		let target: URL;
		try {
			target = new URL(rawUrl, window.location.origin);
		} catch {
			link.removeAttribute("aria-current");
			link.classList.remove("top-app-bar__nav-link--active");
			continue;
		}
		if (target.origin !== window.location.origin || target.hash) {
			link.removeAttribute("aria-current");
			link.classList.remove("top-app-bar__nav-link--active");
			continue;
		}
		const path = target.pathname.replace(trailingSlash, "") || "/";
		let current: "page" | "true" | undefined;
		if (path === currentPath) current = "page";
		else if (path !== "/" && currentPath.startsWith(`${path}/`)) current = "true";

		if (current) {
			link.setAttribute("aria-current", current);
			link.classList.add("top-app-bar__nav-link--active");
			activeLink = link;
		} else {
			link.removeAttribute("aria-current");
			link.classList.remove("top-app-bar__nav-link--active");
		}
	}

	const indicator = document.getElementById("navbar-active-indicator");
	const navContainer = navbar.querySelector<HTMLElement>(".top-app-bar__nav");
	if (indicator && navContainer) {
		if (!activeLink || activeLink.offsetWidth === 0) {
			indicator.style.opacity = "0";
		} else {
			const navRect = navContainer.getBoundingClientRect();
			const linkRect = activeLink.getBoundingClientRect();
			const width = Math.max(16, linkRect.width - 20);
			const left = linkRect.left - navRect.left + 10;
			indicator.style.width = `${width}px`;
			indicator.style.transform = `translateX(${left}px)`;
			indicator.style.opacity = "1";
		}
	}
}

function bindThemeSwitchers(signal: AbortSignal): void {
	const btns = Array.from(
		document.querySelectorAll<HTMLButtonElement>(".theme-btn[data-theme]"),
	);
	if (btns.length === 0) return;

	const syncUi = (theme: string) => {
		const root = document.documentElement;
		root.classList.remove("light", "dark");
		if (theme === "light" || theme === "dark") {
			root.classList.add(theme);
		}
		btns.forEach((btn) => {
			const active = btn.dataset.theme === theme;
			btn.classList.toggle("active", active);
			btn.setAttribute("aria-pressed", String(active));
		});
	};

	const current = readCookie("theme") || "system";
	syncUi(current);

	btns.forEach((btn) => {
		btn.addEventListener(
			"click",
			() => {
				const next = btn.dataset.theme || "system";
				writeCookie("theme", next === "system" ? "" : next);
				syncUi(next);
			},
			{ signal },
		);
	});
}

function bindMotionToggles(signal: AbortSignal): void {
	const btns = Array.from(
		document.querySelectorAll<HTMLButtonElement>("[data-motion-toggle]"),
	);
	if (btns.length === 0) return;

	const syncUi = (reduced: boolean) => {
		document.documentElement.classList.toggle("motion-reduced", reduced);
		btns.forEach((btn) => {
			btn.classList.toggle("is-active", reduced);
			btn.setAttribute("aria-pressed", String(reduced));
			btn.title = reduced ? "Animations reduced (click to enable)" : "Reduce motion";
			if (btn.classList.contains("motion-pill-btn")) {
				btn.textContent = reduced ? "On" : "Off";
			}
		});
	};

	syncUi(readReducedMotionPref());

	btns.forEach((btn) => {
		btn.addEventListener(
			"click",
			() => {
				const next = !document.documentElement.classList.contains("motion-reduced");
				writeReducedMotionPref(next);
				syncUi(next);
			},
			{ signal },
		);
	});
}

function bindMobileDrawer(signal: AbortSignal): { close: () => void } {
	const drawer = document.getElementById("site-nav-drawer");
	const switchBtn = document.getElementById("nav-drawer-switch");
	const closeBtn = document.getElementById("site-drawer-close");
	const scrim = document.getElementById("site-drawer-scrim");
	const panel = drawer?.querySelector<HTMLElement>(".site-drawer__panel");
	if (!drawer || !panel) return { close: () => {} };

	let isOpen = false;
	let previousFocus: HTMLElement | null = null;

	const open = () => {
		if (isOpen) return;
		isOpen = true;
		previousFocus =
			document.activeElement instanceof HTMLElement ? document.activeElement : null;
		drawer.classList.add("site-drawer--open");
		drawer.setAttribute("aria-hidden", "false");
		switchBtn?.setAttribute("aria-expanded", "true");
		requestAnimationFrame(() => {
			panel
				.querySelector<HTMLElement>("a[href], button:not([disabled])")
				?.focus();
		});
	};

	const close = () => {
		if (!isOpen) return;
		isOpen = false;
		drawer.classList.remove("site-drawer--open");
		drawer.setAttribute("aria-hidden", "true");
		switchBtn?.setAttribute("aria-expanded", "false");
		if (previousFocus?.isConnected) {
			previousFocus.focus();
		}
		previousFocus = null;
	};

	// Sync active drawer link with current pathname
	const trailingSlash = /\/$/;
	const currentPath = window.location.pathname.replace(trailingSlash, "") || "/";
	drawer.querySelectorAll<HTMLAnchorElement>("[data-drawer-link]").forEach((link) => {
		try {
			const url = new URL(link.href, window.location.origin);
			const path = url.pathname.replace(trailingSlash, "") || "/";
			const active =
				path === currentPath ||
				(path !== "/" && currentPath.startsWith(`${path}/`));
			link.classList.toggle("site-drawer__item--active", active);
			if (active) link.setAttribute("aria-current", "page");
			else link.removeAttribute("aria-current");
		} catch {
			// ignore
		}
	});

	switchBtn?.addEventListener(
		"click",
		() => {
			if (isOpen) close();
			else open();
		},
		{ signal },
	);
	closeBtn?.addEventListener("click", close, { signal });
	scrim?.addEventListener("click", close, { signal });

	panel.addEventListener(
		"click",
		(e) => {
			const link = (e.target as HTMLElement | null)?.closest("a[href]");
			if (link) close();
		},
		{ signal },
	);

	window.addEventListener(
		"keydown",
		(e) => {
			if (!isOpen) return;
			if (e.key === "Escape") {
				e.preventDefault();
				close();
				return;
			}
			if (e.key === "Tab") {
				const focusable = Array.from(
					panel.querySelectorAll<HTMLElement>(
						"a[href], button:not([disabled]), [tabindex]:not([tabindex='-1'])",
					),
				);
				if (focusable.length === 0) return;
				const first = focusable[0];
				const last = focusable[focusable.length - 1];
				if (e.shiftKey && document.activeElement === first) {
					e.preventDefault();
					last.focus();
				} else if (!e.shiftKey && document.activeElement === last) {
					e.preventDefault();
					first.focus();
				}
			}
		},
		{ signal },
	);

	return { close };
}

function bindFloatingControls(signal: AbortSignal): { closeToc: () => void } {
	const controls = document.getElementById("floating-controls");
	const topSlot = document.getElementById("fab-top-slot");
	const topBtn = document.getElementById("fab-top-btn");
	const commentBtn = document.getElementById("fab-comment-btn");
	const tocSlot = document.getElementById("fab-toc-slot");
	const tocBtn = document.getElementById("fab-toc-btn");
	const tocPanel = document.getElementById("floating-toc-panel");
	const tocCloseBtn = document.getElementById("floating-toc-close-btn");

	let pinnedOpen = false;
	let hoverOpen = false;
	let autoOpen = false;
	let userDismissedAuto = false;
	let isPanelVisible = false;
	let previousFocus: HTMLElement | null = null;
	let topVisible = false;
	let animateTop = false;
	let hoverEnterTimer: number | undefined;
	let hoverLeaveTimer: number | undefined;

	const clearHoverTimers = () => {
		if (hoverEnterTimer !== undefined) {
			window.clearTimeout(hoverEnterTimer);
			hoverEnterTimer = undefined;
		}
		if (hoverLeaveTimer !== undefined) {
			window.clearTimeout(hoverLeaveTimer);
			hoverLeaveTimer = undefined;
		}
	};

	const getSlots = (): HTMLElement[] =>
		controls
			? Array.from(
					controls.querySelectorAll<HTMLElement>(
						":scope > [data-fab-slot]:not(.hidden):not(.is-page-hidden)",
					),
				)
			: [];

	const clampTocPanelHeight = () => {
		if (!tocPanel) return;
		const nav = document.getElementById("navbar");
		const navBottom = nav ? nav.getBoundingClientRect().bottom : 64;
		const isFixedSide = getComputedStyle(tocPanel).position === "fixed";
		if (isFixedSide) {
			const maxH = Math.max(140, Math.floor(window.innerHeight - navBottom - 24));
			tocPanel.style.maxHeight = `${Math.min(448, maxH)}px`;
		} else {
			const fabTop = tocBtn
				? tocBtn.getBoundingClientRect().top
				: window.innerHeight - 80;
			const maxH = Math.max(110, Math.floor(fabTop - navBottom - 16));
			const cap = Math.min(448, Math.round(window.innerHeight * 0.65));
			tocPanel.style.maxHeight = `${Math.min(cap, maxH)}px`;
		}
	};

	const syncTopFab = () => {
		if (!topSlot || !topBtn) return;
		const shouldShow = window.scrollY > 300;
		if (shouldShow === topVisible) return;
		topVisible = shouldShow;

		const siblingsBefore = getSlots().filter((el) => el !== topSlot);
		const rects = new Map(
			siblingsBefore.map((el) => [el, el.getBoundingClientRect()]),
		);

		if (!animateTop || prefersReducedMotion()) {
			topSlot.classList.toggle("hidden", !shouldShow);
			if (isPanelVisible) clampTocPanelHeight();
			return;
		}

		if (shouldShow) {
			topSlot.classList.remove("hidden");
			siblingsBefore.forEach((el) => {
				const rect = rects.get(el);
				if (rect) flipFromRect(el, rect);
			});
			revealIn(topSlot);
			if (isPanelVisible) clampTocPanelHeight();
		} else {
			void fadeOutThenHide(topSlot).then(() => {
				if (signal.aborted) return;
				siblingsBefore.forEach((el) => {
					const rect = rects.get(el);
					if (rect) flipFromRect(el, rect);
				});
				if (isPanelVisible) clampTocPanelHeight();
			});
		}
	};

	const syncPanelDom = (focusTarget: "panel" | "button" | null = null) => {
		if (!tocPanel) return;
		const nextVisible = pinnedOpen || hoverOpen || autoOpen;

		if (nextVisible && !isPanelVisible) {
			isPanelVisible = true;
			if (focusTarget === "panel") {
				previousFocus =
					document.activeElement instanceof HTMLElement
						? document.activeElement
						: null;
			}
			clampTocPanelHeight();
			tocPanel.classList.add("is-open");
			tocPanel.setAttribute("aria-hidden", "false");
			tocBtn?.setAttribute("aria-expanded", "true");
			if (focusTarget === "panel") {
				tocPanel.focus();
			}
			document.dispatchEvent(new CustomEvent("shirone:floating-toc-opened"));
		} else if (!nextVisible && isPanelVisible) {
			isPanelVisible = false;
			tocPanel.classList.remove("is-open");
			tocPanel.setAttribute("aria-hidden", "true");
			tocBtn?.setAttribute("aria-expanded", "false");
			if (focusTarget === "button") {
				if (previousFocus?.isConnected) {
					previousFocus.focus({ preventScroll: true });
				} else {
					tocBtn?.focus({ preventScroll: true });
				}
			}
			previousFocus = null;
		} else if (nextVisible && focusTarget === "panel") {
			previousFocus =
				document.activeElement instanceof HTMLElement
					? document.activeElement
					: tocBtn;
			tocPanel.focus();
		}
	};

	const isInlineTocVisible = (): boolean => {
		const inlineToc = document.getElementById("toc-inner-wrapper");
		if (!inlineToc || inlineToc.hidden) return false;
		const rect = inlineToc.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) return false;
		const style = window.getComputedStyle(inlineToc);
		if (style.display === "none" || style.visibility === "hidden") return false;
		return rect.bottom > 64 && rect.top < window.innerHeight - 40;
	};

	const syncAutoExpand = () => {
		if (!tocPanel || !tocSlot || tocSlot.classList.contains("is-page-hidden")) {
			return;
		}
		if (window.scrollY <= 120) {
			userDismissedAuto = false;
		}
		const canAutoExpand =
			window.innerWidth >= 1024 &&
			window.scrollY > 200 &&
			!isInlineTocVisible() &&
			!userDismissedAuto;

		if (autoOpen !== canAutoExpand) {
			autoOpen = canAutoExpand;
			syncPanelDom(null);
		} else if (isPanelVisible) {
			clampTocPanelHeight();
		}
	};

	const openTocPinned = () => {
		clearHoverTimers();
		pinnedOpen = true;
		syncPanelDom("panel");
	};

	const closeToc = (restoreFocus = false) => {
		clearHoverTimers();
		if (autoOpen || hoverOpen || pinnedOpen) {
			userDismissedAuto = window.scrollY > 120;
		}
		pinnedOpen = false;
		hoverOpen = false;
		autoOpen = false;
		syncPanelDom(restoreFocus ? "button" : null);
	};

	tocBtn?.addEventListener(
		"click",
		(e) => {
			e.stopPropagation();
			if (pinnedOpen) closeToc(false);
			else openTocPinned();
		},
		{ signal },
	);

	tocSlot?.addEventListener(
		"pointerenter",
		(e) => {
			if (e.pointerType !== "mouse" || window.innerWidth < 1024) return;
			if (hoverLeaveTimer !== undefined) {
				window.clearTimeout(hoverLeaveTimer);
				hoverLeaveTimer = undefined;
			}
			if (pinnedOpen || hoverOpen) return;
			hoverEnterTimer = window.setTimeout(() => {
				hoverEnterTimer = undefined;
				hoverOpen = true;
				syncPanelDom(null);
			}, 90);
		},
		{ signal },
	);

	tocSlot?.addEventListener(
		"pointerleave",
		(e) => {
			if (e.pointerType !== "mouse") return;
			if (hoverEnterTimer !== undefined) {
				window.clearTimeout(hoverEnterTimer);
				hoverEnterTimer = undefined;
			}
			if (!hoverOpen) return;
			hoverLeaveTimer = window.setTimeout(() => {
				hoverLeaveTimer = undefined;
				hoverOpen = false;
				syncPanelDom(null);
			}, 280);
		},
		{ signal },
	);

	tocCloseBtn?.addEventListener(
		"click",
		(e) => {
			e.stopPropagation();
			closeToc(false);
		},
		{ signal },
	);

	document.addEventListener(
		"click",
		(e) => {
			if (!isPanelVisible || !tocPanel) return;
			const target = e.target as Node | null;
			if (target && !tocPanel.contains(target) && !tocBtn?.contains(target)) {
				closeToc(false);
			}
		},
		{ signal },
	);

	document.addEventListener(
		"keydown",
		(e) => {
			if (!isPanelVisible || !tocPanel) return;
			if (e.key === "Escape") {
				e.preventDefault();
				closeToc(true);
				return;
			}
			if (e.key === "Tab" && pinnedOpen) {
				const focusable = Array.from(
					tocPanel.querySelectorAll<HTMLElement>(
						"button:not([disabled]):not([hidden]), a[href], [tabindex]:not([tabindex='-1'])",
					),
				);
				if (focusable.length === 0) {
					e.preventDefault();
					tocPanel.focus();
					return;
				}
				const first = focusable[0]!;
				const last = focusable[focusable.length - 1]!;
				if (e.shiftKey && document.activeElement === first) {
					e.preventDefault();
					last.focus();
				} else if (!e.shiftKey && document.activeElement === last) {
					e.preventDefault();
					first.focus();
				}
			}
		},
		{ signal },
	);

	topBtn?.addEventListener(
		"click",
		() => {
			window.scrollTo({
				top: 0,
				behavior: prefersReducedMotion() ? "auto" : "smooth",
			});
		},
		{ signal },
	);

	commentBtn?.addEventListener(
		"click",
		() => {
			const target =
				document.getElementById("comments-title") ||
				document.querySelector(".ec-comments") ||
				document.querySelector(".ec-comment-form");
			target?.scrollIntoView({
				behavior: prefersReducedMotion() ? "auto" : "smooth",
				block: "start",
			});
		},
		{ signal },
	);

	const onScrollOrResize = () => {
		syncTopFab();
		syncAutoExpand();
	};

	window.addEventListener("scroll", onScrollOrResize, { passive: true, signal });
	window.addEventListener("resize", syncAutoExpand, { passive: true, signal });
	syncTopFab();
	syncAutoExpand();
	requestAnimationFrame(() => {
		animateTop = true;
	});

	signal.addEventListener("abort", clearHoverTimers);

	return {
		closeToc: () => closeToc(false),
	};
}

function bindScrollEffects(signal: AbortSignal): void {
	const navbar = document.getElementById("navbar");
	const readingBar = document.getElementById("reading-progress");
	const articleContent = document.querySelector<HTMLElement>("[data-post-content]");

	let rafScheduled = false;

	const update = () => {
		rafScheduled = false;
		if (signal.aborted) return;

		const scrollTop = window.scrollY;
		if (navbar) {
			navbar.classList.toggle("top-app-bar--scrolled", scrollTop > 16);
		}

		if (readingBar && articleContent) {
			const rect = articleContent.getBoundingClientRect();
			const articleTop = rect.top + scrollTop;
			const articleBottom = articleTop + rect.height;
			const start = Math.max(0, articleTop - 120);
			const end = Math.max(start + 1, articleBottom - window.innerHeight * 0.65);
			const raw = (scrollTop - start) / (end - start);
			const progress = Math.max(0, Math.min(1, raw));
			readingBar.style.transform = `scaleX(${progress.toFixed(4)})`;
			readingBar.classList.toggle("is-visible", scrollTop > 60);
		}
	};

	const onScroll = () => {
		if (rafScheduled) return;
		rafScheduled = true;
		requestAnimationFrame(update);
	};

	window.addEventListener("scroll", onScroll, { passive: true, signal });
	window.addEventListener("resize", onScroll, { passive: true, signal });
	update();
}

function bindReveals(signal: AbortSignal): void {
	const nodes = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]"));
	if (nodes.length === 0) return;

	if (prefersReducedMotion()) {
		nodes.forEach((node) => {
			node.dataset.reveal = "visible";
			node.dataset.revealDone = "1";
		});
		return;
	}

	const pending: HTMLElement[] = [];
	let heroIndex = 0;

	nodes.forEach((node) => {
		if (node.dataset.revealDone === "1") return;
		const rect = node.getBoundingClientRect();
		if (rect.top < window.innerHeight * 0.96) {
			const delay = Math.min(heroIndex * 45, 270);
			node.style.setProperty("--reveal-delay", `${delay}ms`);
			node.dataset.reveal = "hero";
			node.dataset.revealDone = "1";
			heroIndex += 1;
		} else {
			node.dataset.reveal = "pending";
			pending.push(node);
		}
	});

	if (pending.length === 0) return;

	const observer = new IntersectionObserver(
		(entries) => {
			let batchIdx = 0;
			for (const entry of entries) {
				if (!entry.isIntersecting) continue;
				const el = entry.target as HTMLElement;
				const delay = Math.min(batchIdx * 45, 270);
				el.style.setProperty("--reveal-delay", `${delay}ms`);
				el.dataset.reveal = "visible";
				el.dataset.revealDone = "1";
				observer.unobserve(el);
				batchIdx += 1;
			}
		},
		{ rootMargin: "0px 0px -2% 0px", threshold: 0.01 },
	);

	pending.forEach((el) => observer.observe(el));

	// Safety net: ensure no element stays hidden if observer misses
	const safetyTimer = window.setTimeout(() => {
		pending.forEach((el) => {
			if (el.dataset.reveal === "pending") {
				const rect = el.getBoundingClientRect();
				if (rect.top < window.innerHeight * 1.15) {
					el.style.setProperty("--reveal-delay", "0ms");
					el.dataset.reveal = "visible";
					el.dataset.revealDone = "1";
					observer.unobserve(el);
				}
			}
		});
	}, 1400);

	signal.addEventListener("abort", () => {
		observer.disconnect();
		window.clearTimeout(safetyTimer);
	});
}

function bindSearchShortcut(signal: AbortSignal): void {
	const kbd = document.querySelector(".site-search__kbd span");
	if (kbd && !/Mac|iPhone|iPad|iPod/.test(navigator.platform)) {
		kbd.textContent = "Ctrl K";
	}

	document.addEventListener(
		"keydown",
		(e) => {
			if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "k") return;
			const searchInput =
				document.querySelector<HTMLInputElement>(".site-search-input");
			if (!searchInput || searchInput.getClientRects().length === 0) return;
			e.preventDefault();
			searchInput.focus();
		},
		{ signal },
	);
}

function bindCopyLink(signal: AbortSignal): void {
	const btn = document.getElementById("copy-post-link");
	const toast = document.getElementById("copy-toast");
	if (!btn) return;

	let hideTimer: number | undefined;

	btn.addEventListener(
		"click",
		async () => {
			const cleanUrl = `${window.location.origin}${window.location.pathname}`;
			try {
				await navigator.clipboard.writeText(cleanUrl);
			} catch {
				// fallback ignored
			}
			btn.classList.add("is-copied");
			if (toast) {
				toast.classList.add("is-visible");
				window.clearTimeout(hideTimer);
				hideTimer = window.setTimeout(() => {
					toast.classList.remove("is-visible");
					btn.classList.remove("is-copied");
				}, 2000);
			}
		},
		{ signal },
	);

	signal.addEventListener("abort", () => {
		window.clearTimeout(hideTimer);
	});
}

function syncHeaderHeightObserver(signal: AbortSignal): void {
	const header = document.getElementById("navbar");
	if (!header) return;

	const setHeight = () => {
		document.documentElement.style.setProperty(
			"--header-height",
			`${header.offsetHeight}px`,
		);
	};
	setHeight();
	const ro = new ResizeObserver(setHeight);
	ro.observe(header);
	signal.addEventListener("abort", () => ro.disconnect());
}

let visitController: AbortController | null = null;
let closeCurrentToc: (() => void) | null = null;
let closeCurrentDrawer: (() => void) | null = null;
let runtimeInitialized = false;

function mountPageFeatures(): void {
	visitController?.abort();
	visitController = new AbortController();
	const { signal } = visitController;

	restoreRootStateBeforePaint();
	completeRouteProgress();
	syncHeaderHeightObserver(signal);
	syncNavbarState();
	window.addEventListener("resize", syncNavbarState, { passive: true, signal });
	bindThemeSwitchers(signal);
	bindMotionToggles(signal);
	const drawer = bindMobileDrawer(signal);
	closeCurrentDrawer = drawer.close;
	const floating = bindFloatingControls(signal);
	closeCurrentToc = floating.closeToc;
	bindScrollEffects(signal);
	bindReveals(signal);
	bindSearchShortcut(signal);
	bindCopyLink(signal);

	if (document.querySelector("[data-post-content]")) {
		initPostToc(signal, floating.closeToc);
	}
}

export function initMotionRuntime(): void {
	if (typeof window === "undefined") return;
	if (runtimeInitialized) return;
	runtimeInitialized = true;

	document.addEventListener("astro:before-preparation", (event) => {
		const prepEvent = event as Event & { to?: URL };
		if (shouldBypassClientRouter(prepEvent.to)) {
			event.preventDefault();
			return;
		}
		startRouteProgress();
	});

	document.addEventListener("astro:before-swap", () => {
		closeCurrentToc?.();
		closeCurrentDrawer?.();
		visitController?.abort();
		visitController = null;
	});

	document.addEventListener("astro:after-swap", () => {
		restoreRootStateBeforePaint();
	});

	document.addEventListener("astro:page-load", () => {
		mountPageFeatures();
	});

	// Run immediately if DOM is already ready on initial load
	if (document.readyState !== "loading") {
		mountPageFeatures();
	}
}
