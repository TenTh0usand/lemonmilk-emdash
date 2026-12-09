export interface HeadingEntry {
	id: string;
	text: string;
	depth: number;
}

function slugifyHeading(text: string): string {
	const normalized = text
		.trim()
		.toLowerCase()
		.replace(/[\s_]+/g, "-")
		.replace(/[^\p{Letter}\p{Number}\-_]+/gu, "")
		.replace(/-+/g, "-")
		.replace(/^-|-$/g, "");
	return normalized || "section";
}

function cleanHeadingText(el: HTMLElement): string {
	const raw = (el.textContent ?? "").trim();
	return raw.endsWith("#") ? raw.slice(0, -1).trim() : raw;
}

function prefersReduced(): boolean {
	return (
		document.documentElement.classList.contains("motion-reduced") ||
		Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
	);
}

function scrollChildIntoContainer(
	container: HTMLElement | null,
	item: HTMLElement | undefined,
): void {
	if (!container || !item || container.clientHeight === 0) return;
	const itemTop = item.offsetTop;
	const itemBottom = itemTop + item.clientHeight;
	const viewTop = container.scrollTop;
	const viewBottom = viewTop + container.clientHeight;
	if (itemTop < viewTop + 8) {
		container.scrollTop = Math.max(0, itemTop - 8);
	} else if (itemBottom > viewBottom - 8) {
		container.scrollTop = itemBottom - container.clientHeight + 8;
	}
}

export function initGyozaToc(signal: AbortSignal): void {
	const content = document.querySelector<HTMLElement>("[data-post-content]");
	const desktopList = document.getElementById("gyoza-toc-list");
	const mobileList = document.getElementById("gyoza-mobile-toc-list");
	const mobileTrigger = document.getElementById("gyoza-mobile-toc-btn");
	const mobilePanel = document.getElementById("gyoza-mobile-toc-panel");
	const readingProgress = document.getElementById("gyoza-reading-progress");

	if (!content) return;

	const headings = Array.from(
		content.querySelectorAll<HTMLHeadingElement>("h1, h2, h3, h4, h5, h6"),
	);

	if (headings.length === 0) {
		if (mobileTrigger) mobileTrigger.hidden = true;
		return;
	}

	if (mobileTrigger) mobileTrigger.hidden = false;

	const usedIds = new Set<string>();
	document.querySelectorAll("[id]").forEach((el) => {
		if (!headings.includes(el as HTMLHeadingElement) && el.id) {
			usedIds.add(el.id);
		}
	});

	const items: HeadingEntry[] = headings.map((heading, idx) => {
		const text = cleanHeadingText(heading) || `Section ${idx + 1}`;
		let id = heading.id?.trim();
		if (!id) {
			const base = slugifyHeading(text);
			id = base;
			let suffix = 2;
			while (usedIds.has(id)) {
				id = `${base}-${suffix}`;
				suffix += 1;
			}
			heading.id = id;
		}
		usedIds.add(id);
		const depth = Number.parseInt(heading.tagName.slice(1), 10) || 2;
		return { id, text, depth };
	});

	const desktopLinks: HTMLAnchorElement[] = [];
	const mobileLinks: HTMLAnchorElement[] = [];

	const buildList = (
		root: HTMLElement | null,
		outLinks: HTMLAnchorElement[],
		variant: "desktop" | "mobile",
	) => {
		if (!root) return;
		root.innerHTML = "";
		for (const item of items) {
			const li = document.createElement("li");
			li.className = "gyoza-toc-item";

			const bar = document.createElement("span");
			bar.className = "gyoza-toc-bar";
			const barWidth = Math.max(8, 4 * (7 - Math.min(6, item.depth)));
			bar.style.width = variant === "desktop" ? `${barWidth}px` : `${Math.min(14, Math.round(barWidth * 0.65))}px`;

			const link = document.createElement("a");
			link.className = "gyoza-toc-link";
			link.href = `#${encodeURIComponent(item.id)}`;
			link.dataset.tocId = item.id;
			link.style.paddingLeft = variant === "desktop" ? "2rem" : `${2.0 + Math.max(0, item.depth - 2) * 0.7}rem`;
			link.textContent = item.text;

			li.appendChild(bar);
			li.appendChild(link);
			root.appendChild(li);
			outLinks.push(link);
		}
	};

	buildList(desktopList, desktopLinks, "desktop");
	buildList(mobileList, mobileLinks, "mobile");

	let activeId = items[0]?.id ?? "";

	const updateActive = () => {
		let bestId = items[0]?.id ?? "";
		for (let i = 0; i < headings.length; i++) {
			const h = headings[i]!;
			const next = headings[i + 1];
			const top = h.getBoundingClientRect().top;
			const nextTop = next ? next.getBoundingClientRect().top : 10000;
			if (top <= 96 && nextTop > 96) {
				bestId = h.id;
				break;
			}
			if (top <= 96) {
				bestId = h.id;
			}
		}

		if (
			window.scrollY + window.innerHeight >=
			document.documentElement.scrollHeight - 4
		) {
			bestId = items[items.length - 1]?.id ?? bestId;
		}

		activeId = bestId;

		for (const links of [desktopLinks, mobileLinks]) {
			for (const link of links) {
				const li = link.parentElement;
				const isMatch = link.dataset.tocId === activeId;
				li?.classList.toggle("is-active", isMatch);
				if (isMatch) {
					link.setAttribute("aria-current", "true");
				} else {
					link.removeAttribute("aria-current");
				}
			}
		}

		const activeDesktopLi = desktopLinks.find((l) => l.dataset.tocId === activeId)?.parentElement;
		scrollChildIntoContainer(desktopList, activeDesktopLi ?? undefined);

		if (readingProgress) {
			const rect = content.getBoundingClientRect();
			const contentTop = rect.top + window.scrollY;
			const total = Math.max(1, content.offsetHeight + contentTop - window.innerHeight);
			const pct = Math.max(0, Math.min(100, Math.floor((window.scrollY / total) * 100)));
			readingProgress.textContent = `进度 ${pct}%`;
		}
	};

	const closeMobileToc = () => {
		if (!mobilePanel || !mobileTrigger) return;
		mobilePanel.classList.remove("is-open");
		mobilePanel.setAttribute("aria-hidden", "true");
		mobileTrigger.setAttribute("aria-expanded", "false");
	};

	const bindClick = (root: HTMLElement | null, isMobile: boolean) => {
		root?.addEventListener(
			"click",
			(e) => {
				const a = (e.target as HTMLElement)?.closest<HTMLAnchorElement>("a.gyoza-toc-link");
				if (!a) return;
				const id = a.dataset.tocId;
				if (!id) return;
				const targetEl = document.getElementById(id);
				if (!targetEl) return;
				e.preventDefault();
				const y = Math.max(
					0,
					targetEl.getBoundingClientRect().top + window.scrollY - 80,
				);
				history.pushState(history.state, "", `#${encodeURIComponent(id)}`);
				window.scrollTo({
					top: y,
					behavior: prefersReduced() ? "auto" : "smooth",
				});
				if (isMobile) closeMobileToc();
			},
			{ signal },
		);
	};

	bindClick(desktopList, false);
	bindClick(mobileList, true);

	if (mobileTrigger && mobilePanel) {
		mobileTrigger.addEventListener(
			"click",
			(e) => {
				e.stopPropagation();
				const open = !mobilePanel.classList.contains("is-open");
				mobilePanel.classList.toggle("is-open", open);
				mobilePanel.setAttribute("aria-hidden", String(!open));
				mobileTrigger.setAttribute("aria-expanded", String(open));
				if (open) {
					const activeMobileLi = mobileLinks.find((l) => l.dataset.tocId === activeId)?.parentElement;
					scrollChildIntoContainer(mobileList, activeMobileLi ?? undefined);
				}
			},
			{ signal },
		);

		document.getElementById("gyoza-mobile-toc-close")?.addEventListener(
			"click",
			closeMobileToc,
			{ signal },
		);

		document.addEventListener(
			"click",
			(e) => {
				if (
					mobilePanel.classList.contains("is-open") &&
					!mobilePanel.contains(e.target as Node) &&
					!mobileTrigger.contains(e.target as Node)
				) {
					closeMobileToc();
				}
			},
			{ signal },
		);
	}

	let raf = false;
	const onScroll = () => {
		if (raf) return;
		raf = true;
		requestAnimationFrame(() => {
			raf = false;
			if (!signal.aborted) updateActive();
		});
	};

	window.addEventListener("scroll", onScroll, { passive: true, signal });
	window.addEventListener("resize", onScroll, { passive: true, signal });
	updateActive();
}
