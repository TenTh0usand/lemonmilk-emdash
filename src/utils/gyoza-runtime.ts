import { initGyozaToc } from "./gyoza-toc";

export const GYOZA_ACCENTS: ReadonlyArray<{ light: string; dark: string }> = [
	{ light: "#F55555", dark: "#FCCF31" },
	{ light: "#0396FF", dark: "#ABDCFF" },
	{ light: "#fb7287", dark: "#99D8CF" },
	{ light: "#F072B6", dark: "#FFF886" },
	{ light: "#9F44D3", dark: "#E2B0FF" },
	{ light: "#FF6666", dark: "#A1CCD1" },
	{ light: "#F6416C", dark: "#838BC6" },
	{ light: "#32CCBC", dark: "#90F7EC" },
	{ light: "#33A6B8", dark: "#79F1A4" },
];

function hexToRgbTuple(hex: string): [number, number, number] {
	const clean = hex.replace("#", "");
	const full =
		clean.length === 3
			? clean
					.split("")
					.map((c) => c + c)
					.join("")
			: clean;
	const n = Number.parseInt(full, 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixRgb(
	a: [number, number, number],
	b: [number, number, number],
	ratio: number,
): string {
	return a
		.map((v, i) => Math.round(v * (1 - ratio) + b[i]! * ratio))
		.join(" ");
}

export function injectRandomAccent(): void {
	const pair =
		GYOZA_ACCENTS[Math.floor(Math.random() * GYOZA_ACCENTS.length)] ??
		GYOZA_ACCENTS[1]!;
	const lightRgb = hexToRgbTuple(pair.light);
	const darkRgb = hexToRgbTuple(pair.dark);
	const rootLight = mixRgb([250, 250, 250], lightRgb, 0.05);
	const rootDark = mixRgb([0, 2, 18], darkRgb, 0.12);

	let styleEl = document.getElementById("gyoza-accent-vars") as HTMLStyleElement | null;
	if (!styleEl) {
		styleEl = document.createElement("style");
		styleEl.id = "gyoza-accent-vars";
		document.head.appendChild(styleEl);
	}
	styleEl.textContent = `
:root {
  --color-accent: ${lightRgb.join(" ")};
  --color-bg-root: ${rootLight};
}
:root[data-theme="dark"], :root.dark {
  --color-accent: ${darkRgb.join(" ")};
  --color-bg-root: ${rootDark};
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]):not(.light) {
    --color-accent: ${darkRgb.join(" ")};
    --color-bg-root: ${rootDark};
  }
}`;
}

export type ThemeChoice = "light" | "dark" | "system";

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

export function getSavedTheme(): ThemeChoice {
	try {
		const ls = localStorage.getItem("gyoza-theme");
		if (ls === "light" || ls === "dark" || ls === "system") return ls;
	} catch {
		// ignore
	}
	const c = readCookie("theme");
	if (c === "light" || c === "dark") return c;
	return "system";
}

export function resolveDark(choice: ThemeChoice): boolean {
	if (choice === "dark") return true;
	if (choice === "light") return false;
	return Boolean(window.matchMedia?.("(prefers-color-scheme: dark)").matches);
}

export function applyThemeChoice(choice: ThemeChoice): void {
	try {
		localStorage.setItem("gyoza-theme", choice);
	} catch {
		// ignore
	}
	if (choice === "system") {
		writeCookie("theme", "");
	} else {
		writeCookie("theme", choice);
	}

	const isDark = resolveDark(choice);
	const root = document.documentElement;
	root.dataset.theme = isDark ? "dark" : "light";
	root.classList.remove("light", "dark");
	if (choice !== "system") {
		root.classList.add(choice);
	} else {
		root.classList.add(isDark ? "dark" : "light");
	}
	syncThemeSwitchUI(choice);
}

function syncThemeSwitchUI(choice: ThemeChoice): void {
	const thumb = document.getElementById("gyoza-theme-thumb");
	if (thumb) {
		const x = { light: 4, system: 36, dark: 68 }[choice];
		thumb.style.transform = `translateX(${x}px)`;
	}
	document.querySelectorAll<HTMLElement>("[data-theme-choice]").forEach((btn) => {
		const active = btn.dataset.themeChoice === choice;
		btn.setAttribute("aria-checked", String(active));
		btn.classList.toggle("is-active", active);
	});
}

function isMotionReduced(): boolean {
	try {
		if (localStorage.getItem("mc-motion") === "reduced") return true;
	} catch {
		// ignore
	}
	return readCookie("motion-reduced") === "1";
}

function setMotionReduced(reduced: boolean): void {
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
	document.documentElement.classList.toggle("motion-reduced", reduced);
	const btn = document.getElementById("motion-toggle-btn");
	if (btn) {
		btn.setAttribute("aria-pressed", String(reduced));
		btn.classList.toggle("is-active", reduced);
	}
}

let toastTimer: number | undefined;
export function showGyozaToast(message: string): void {
	const toast = document.getElementById("gyoza-toast");
	if (!toast) return;
	toast.textContent = message;
	toast.classList.add("is-visible");
	if (toastTimer !== undefined) window.clearTimeout(toastTimer);
	toastTimer = window.setTimeout(() => {
		toast.classList.remove("is-visible");
	}, 2400);
}

function updateLiveClocks(): void {
	// Footer RunningDays
	document.querySelectorAll<HTMLElement>("[data-running-days]").forEach((el) => {
		const startStr = el.dataset.runningDays;
		if (!startStr) return;
		const days = Math.max(
			0,
			Math.floor((Date.now() - new Date(startStr).getTime()) / 86400000),
		);
		el.textContent = `已经运行了 ${days} 天`;
	});

	// Archive TimelineProgress
	const yearEl = document.getElementById("tp-year");
	const dayEl = document.getElementById("tp-day");
	const yearPctEl = document.getElementById("tp-year-pct");
	const dayPctEl = document.getElementById("tp-day-pct");
	if (yearEl && dayEl && yearPctEl && dayPctEl) {
		const now = new Date();
		const yr = now.getFullYear();
		const startOfYear = new Date(yr, 0, 1).getTime();
		const startOfToday = new Date(yr, now.getMonth(), now.getDate()).getTime();
		const isLeap = (yr % 4 === 0 && yr % 100 !== 0) || yr % 400 === 0;
		const daysInYear = isLeap ? 366 : 365;
		const pastDays = Math.floor((now.getTime() - startOfYear) / 86400000) + 1;
		const yearPct = ((now.getTime() - startOfYear) / (daysInYear * 86400000)) * 100;
		const dayPct = ((now.getTime() - startOfToday) / 86400000) * 100;

		yearEl.textContent = String(yr);
		dayEl.textContent = String(pastDays);
		yearPctEl.textContent = yearPct.toFixed(5);
		dayPctEl.textContent = dayPct.toFixed(5);
	}
}

let pageController: AbortController | null = null;
let listenersBound = false;

function initPage(): void {
	pageController?.abort();
	pageController = new AbortController();
	const { signal } = pageController;

	// Sync theme + motion button state
	const choice = getSavedTheme();
	applyThemeChoice(choice);
	setMotionReduced(isMotionReduced());

	// Header scroll behavior (Gyoza blur, Meta crossfade, AccessibleMenu, BackToTop)
	const headerBlur = document.getElementById("gyoza-header-blur");
	const pillNav = document.getElementById("gyoza-pill-nav");
	const mobileLogo = document.getElementById("gyoza-mobile-logo");
	const accessibleMenu = document.getElementById("gyoza-accessible-menu");
	const headerMeta = document.getElementById("gyoza-header-meta");
	const backToTop = document.getElementById("gyoza-back-to-top");
	const hasMeta = headerMeta?.dataset.hasMeta === "true";

	let prevScrollY = window.scrollY;
	let rafPending = false;
	const threshold = 60;

	const onScrollUpdate = () => {
		const y = window.scrollY;
		const dirUp = prevScrollY - y > 0;
		prevScrollY = y;

		if (headerBlur) {
			const opacity =
				y >= threshold * 2
					? 1
					: y <= threshold
						? 0
						: Number(((y - threshold) / threshold).toFixed(2));
			headerBlur.style.opacity = String(opacity);
		}

		if (pillNav) {
			pillNav.classList.toggle("is-floating", y < threshold);
			pillNav.classList.toggle("is-hidden-by-meta", hasMeta && y >= threshold);
		}

		if (mobileLogo) {
			mobileLogo.classList.toggle("is-hidden-by-meta", hasMeta && y >= threshold);
		}

		if (headerMeta && hasMeta) {
			headerMeta.classList.toggle("is-visible", y >= threshold);
		}

		if (accessibleMenu) {
			accessibleMenu.classList.toggle("is-visible", hasMeta && y >= 400 && dirUp);
		}

		if (backToTop) {
			backToTop.classList.toggle("is-visible", y > 100);
		}
	};

	const handleScroll = () => {
		if (rafPending) return;
		rafPending = true;
		requestAnimationFrame(() => {
			rafPending = false;
			if (!signal.aborted) onScrollUpdate();
		});
	};

	window.addEventListener("scroll", handleScroll, { passive: true, signal });
	onScrollUpdate();

	// Mouse-tracking spotlight gradient on pill navs
	document.querySelectorAll<HTMLElement>(".gyoza-pill-nav").forEach((nav) => {
		nav.addEventListener(
			"mousemove",
			(e) => {
				const rect = nav.getBoundingClientRect();
				const x = e.clientX - rect.left;
				const y = e.clientY - rect.top;
				const r = Math.sqrt(rect.width ** 2 + rect.height ** 2) / 2.4;
				nav.style.setProperty("--mx", `${x}px`);
				nav.style.setProperty("--my", `${y}px`);
				nav.style.setProperty("--mr", `${r}px`);
			},
			{ signal },
		);
	});

	// Theme switchers (footer 3-way pill + topbar compact toggle)
	document.querySelectorAll<HTMLButtonElement>("[data-theme-choice]").forEach((btn) => {
		btn.addEventListener(
			"click",
			() => {
				const next = btn.dataset.themeChoice as ThemeChoice;
				if (next === "light" || next === "dark" || next === "system") {
					applyThemeChoice(next);
				}
			},
			{ signal },
		);
	});

	document.getElementById("gyoza-theme-cycle")?.addEventListener(
		"click",
		() => {
			const current = getSavedTheme();
			const isCurrentlyDark = resolveDark(current);
			applyThemeChoice(isCurrentlyDark ? "light" : "dark");
		},
		{ signal },
	);

	// Motion toggle button (#motion-toggle-btn)
	document.getElementById("motion-toggle-btn")?.addEventListener(
		"click",
		() => {
			const next = !document.documentElement.classList.contains("motion-reduced");
			setMotionReduced(next);
		},
		{ signal },
	);

	// BackToTop click
	backToTop?.addEventListener(
		"click",
		() => {
			window.scrollTo({
				top: 0,
				behavior: isMotionReduced() ? "auto" : "smooth",
			});
		},
		{ signal },
	);

	// Hero scroll-down button
	document.getElementById("hero-scroll-down")?.addEventListener(
		"click",
		() => {
			const target = document.getElementById("posts-section");
			if (!target) return;
			target.scrollIntoView({
				behavior: isMotionReduced() ? "auto" : "smooth",
			});
		},
		{ signal },
	);

	// Search modal + Cmd/Ctrl+K
	const searchModal = document.getElementById("gyoza-search-modal");
	const openSearchModal = () => {
		if (!searchModal) return;
		searchModal.classList.add("is-open");
		searchModal.setAttribute("aria-hidden", "false");
		const input = searchModal.querySelector<HTMLInputElement>("input");
		requestAnimationFrame(() => input?.focus());
	};
	const closeSearchModal = () => {
		if (!searchModal) return;
		searchModal.classList.remove("is-open");
		searchModal.setAttribute("aria-hidden", "true");
	};

	document.getElementById("gyoza-search-trigger")?.addEventListener(
		"click",
		openSearchModal,
		{ signal },
	);
	document.getElementById("gyoza-search-close")?.addEventListener(
		"click",
		closeSearchModal,
		{ signal },
	);
	searchModal?.addEventListener(
		"click",
		(e) => {
			if (e.target === searchModal) closeSearchModal();
		},
		{ signal },
	);

	// Mobile Drawer
	const drawerTrigger = document.getElementById("gyoza-drawer-trigger");
	const drawerOverlay = document.getElementById("gyoza-drawer-overlay");
	const drawerPanel = document.getElementById("gyoza-drawer-panel");
	const setDrawerOpen = (open: boolean) => {
		if (!drawerTrigger || !drawerOverlay || !drawerPanel) return;
		drawerOverlay.classList.toggle("is-open", open);
		drawerPanel.classList.toggle("is-open", open);
		drawerTrigger.setAttribute("aria-expanded", String(open));
		drawerPanel.setAttribute("aria-hidden", String(!open));
	};
	drawerTrigger?.addEventListener(
		"click",
		() => setDrawerOpen(!drawerPanel?.classList.contains("is-open")),
		{ signal },
	);
	drawerOverlay?.addEventListener("click", () => setDrawerOpen(false), { signal });
	drawerPanel?.querySelectorAll("a").forEach((a) => {
		a.addEventListener("click", () => setDrawerOpen(false), { signal });
	});

	// Share modal & Copy actions
	const shareModal = document.getElementById("gyoza-share-modal");
	const closeShareModal = () => {
		if (!shareModal) return;
		shareModal.classList.remove("is-open");
		shareModal.setAttribute("aria-hidden", "true");
	};
	document.querySelectorAll("[data-open-share]").forEach((btn) => {
		btn.addEventListener(
			"click",
			() => {
				if (!shareModal) return;
				shareModal.classList.add("is-open");
				shareModal.setAttribute("aria-hidden", "false");
			},
			{ signal },
		);
	});
	document.getElementById("gyoza-share-close")?.addEventListener(
		"click",
		closeShareModal,
		{ signal },
	);
	shareModal?.addEventListener(
		"click",
		(e) => {
			if (e.target === shareModal) closeShareModal();
		},
		{ signal },
	);

	document.querySelectorAll<HTMLElement>("[data-copy-link]").forEach((btn) => {
		btn.addEventListener(
			"click",
			async () => {
				const url = btn.dataset.copyLink || window.location.href;
				try {
					await navigator.clipboard.writeText(url);
					showGyozaToast("已复制文章链接");
				} catch {
					showGyozaToast("请手动复制浏览器地址栏链接");
				}
			},
			{ signal },
		);
	});

	document.querySelectorAll<HTMLElement>("[data-jump-comments]").forEach((btn) => {
		btn.addEventListener(
			"click",
			() => {
				const el = document.getElementById("comments-section");
				if (!el) return;
				el.scrollIntoView({ behavior: isMotionReduced() ? "auto" : "smooth" });
			},
			{ signal },
		);
	});

	// Global Escape + Cmd/Ctrl+K shortcuts
	window.addEventListener(
		"keydown",
		(e) => {
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
				e.preventDefault();
				if (searchModal?.classList.contains("is-open")) {
					closeSearchModal();
				} else {
					openSearchModal();
				}
			} else if (e.key === "Escape") {
				closeSearchModal();
				closeShareModal();
				setDrawerOpen(false);
			}
		},
		{ signal },
	);

	// Outdate (> 30 days) notice on post page
	document.querySelectorAll<HTMLElement>("[data-outdate-iso]").forEach((el) => {
		const iso = el.dataset.outdateIso;
		if (!iso) return;
		const diffDays = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
		if (diffDays > 30) {
			el.hidden = false;
		}
	});

	// Timeline & Footer clocks
	updateLiveClocks();
	if (document.getElementById("tp-year")) {
		const timer = window.setInterval(updateLiveClocks, 1000);
		signal.addEventListener("abort", () => window.clearInterval(timer));
	}

	// TOC initialization on post pages
	initGyozaToc(signal);

	// Stagger reveal animations cleanly
	const revealEls = Array.from(document.querySelectorAll<HTMLElement>("[data-gyoza-reveal]"));
	if (!isMotionReduced() && revealEls.length > 0) {
		revealEls.forEach((el, idx) => {
			const delay = Math.min(idx * 45, 240);
			el.animate(
				[
					{ opacity: 0, transform: "translateY(14px)" },
					{ opacity: 1, transform: "translateY(0)" },
				],
				{
					duration: 360,
					delay,
					easing: "cubic-bezier(0.22, 1, 0.36, 1)",
					fill: "both",
				},
			);
		});
	}
}

export function initGyozaRuntime(): void {
	if (!listenersBound) {
		listenersBound = true;
		const progressEl = document.getElementById("route-progress");
		document.addEventListener("astro:before-preparation", () => {
			progressEl?.classList.remove("is-done");
			progressEl?.classList.add("is-loading");
		});
		document.addEventListener("astro:after-swap", () => {
			injectRandomAccent();
			applyThemeChoice(getSavedTheme());
			setMotionReduced(isMotionReduced());
		});
		document.addEventListener("astro:page-load", () => {
			progressEl?.classList.remove("is-loading");
			progressEl?.classList.add("is-done");
			window.setTimeout(() => progressEl?.classList.remove("is-done"), 260);
			initPage();
		});
		window
			.matchMedia?.("(prefers-color-scheme: dark)")
			.addEventListener("change", () => {
				if (getSavedTheme() === "system") {
					applyThemeChoice("system");
				}
			});
	}

	initPage();
}
