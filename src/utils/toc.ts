import { prefersReducedMotion } from "./motion";

interface TocItem {
	id: string;
	text: string;
	depth: number;
}

interface TocTreeRefs {
	container: HTMLElement;
	scrollContainer: HTMLElement | null;
	indicator: HTMLSpanElement | null;
	links: HTMLAnchorElement[];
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

function getHeaderOffset(): number {
	const header = document.getElementById("navbar");
	const height = header ? header.getBoundingClientRect().height : 64;
	return Math.round(height + 20);
}

function renderTocTree(
	root: HTMLElement,
	items: TocItem[],
	scrollContainer: HTMLElement | null,
): TocTreeRefs {
	root.innerHTML = "";
	const minDepth = items.reduce(
		(min, item) => Math.min(min, item.depth),
		Number.POSITIVE_INFINITY,
	);
	const baseDepth = Number.isFinite(minDepth) ? minDepth : 2;

	const indicator = document.createElement("span");
	indicator.className = "m3-blog-toc__indicator";
	indicator.setAttribute("aria-hidden", "true");
	root.appendChild(indicator);

	let topCounter = 0;
	const links: HTMLAnchorElement[] = [];

	for (const item of items) {
		const isTop = item.depth === baseDepth;
		const anchor = document.createElement("a");
		anchor.className = isTop
			? "m3-blog-toc__item"
			: "m3-blog-toc__item m3-blog-toc__item--sub";
		anchor.href = `#${encodeURIComponent(item.id)}`;
		anchor.title = item.text;
		anchor.dataset.tocDepth = String(item.depth);
		anchor.dataset.tocTargetId = item.id;

		const mark = document.createElement("span");
		mark.className = "m3-blog-toc__mark";
		mark.setAttribute("aria-hidden", "true");
		if (isTop) {
			topCounter += 1;
			mark.textContent = String(topCounter);
		} else {
			const dot = document.createElement("span");
			dot.className = "m3-blog-toc__dot";
			mark.appendChild(dot);
		}

		const text = document.createElement("span");
		text.className = "m3-blog-toc__text";
		text.textContent = item.text;

		anchor.appendChild(mark);
		anchor.appendChild(text);
		root.appendChild(anchor);
		links.push(anchor);
	}

	return {
		container: root,
		scrollContainer,
		indicator,
		links,
	};
}

function positionIndicator(refs: TocTreeRefs, activeLink: HTMLAnchorElement | undefined): void {
	if (!refs.indicator) return;
	if (!activeLink || activeLink.offsetHeight === 0) {
		refs.indicator.classList.remove("is-visible");
		return;
	}
	const indicatorHeight = Math.max(14, Math.round(activeLink.offsetHeight * 0.56));
	const offsetY = Math.round(
		activeLink.offsetTop + (activeLink.offsetHeight - indicatorHeight) / 2,
	);
	refs.indicator.style.height = `${indicatorHeight}px`;
	refs.indicator.style.transform = `translateY(${offsetY}px)`;
	refs.indicator.classList.add("is-visible");
}

function scrollActiveIntoView(
	scrollContainer: HTMLElement | null,
	activeLink: HTMLAnchorElement | undefined,
): void {
	if (!scrollContainer || !activeLink) return;
	if (scrollContainer.clientHeight === 0) return;

	const containerRect = scrollContainer.getBoundingClientRect();
	const itemRect = activeLink.getBoundingClientRect();
	const edgePadding = 6;
	const visibleTop = containerRect.top + edgePadding;
	const visibleBottom = containerRect.bottom - edgePadding;

	if (itemRect.top >= visibleTop && itemRect.bottom <= visibleBottom) return;

	const delta =
		itemRect.top < visibleTop
			? itemRect.top - visibleTop
			: itemRect.bottom - visibleBottom;

	const maxScroll = Math.max(
		0,
		scrollContainer.scrollHeight - scrollContainer.clientHeight,
	);
	const targetTop = Math.max(0, Math.min(scrollContainer.scrollTop + delta, maxScroll));

	scrollContainer.scrollTo({
		top: targetTop,
		left: 0,
		behavior: prefersReducedMotion() ? "auto" : "smooth",
	});
}

export function initPostToc(
	signal: AbortSignal,
	onFloatingItemSelect?: () => void,
): void {
	const content = document.querySelector<HTMLElement>("[data-post-content]");
	const desktopRoot = document.getElementById("toc-desktop-list");
	const desktopWrapper = document.getElementById("toc-inner-wrapper");
	const desktopScroll = document.getElementById("toc");
	const floatingRoot = document.getElementById("floating-toc-tree");
	const floatingScroll = document.getElementById("floating-toc-scroll-content");
	const floatingPanel = document.getElementById("floating-toc-panel");
	const fabTocSlot = document.getElementById("fab-toc-slot");

	if (!content) return;

	const headings = Array.from(
		content.querySelectorAll<HTMLHeadingElement>("h2, h3, h4"),
	);

	if (headings.length === 0) {
		if (desktopWrapper) desktopWrapper.hidden = true;
		if (fabTocSlot) fabTocSlot.classList.add("is-page-hidden");
		if (floatingRoot && floatingPanel) {
			const empty = document.createElement("div");
			empty.className = "m3-blog-toc__empty";
			empty.textContent = floatingPanel.dataset.emptyLabel || "No headings";
			floatingRoot.replaceChildren(empty);
		}
		return;
	}

	if (desktopWrapper) desktopWrapper.hidden = false;
	if (fabTocSlot) fabTocSlot.classList.remove("is-page-hidden");

	// Deterministic slug IDs + deduplication
	const usedIds = new Set<string>();
	document.querySelectorAll("[id]").forEach((el) => {
		if (!headings.includes(el as HTMLHeadingElement) && el.id) {
			usedIds.add(el.id);
		}
	});

	const items: TocItem[] = headings.map((heading, idx) => {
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

	const trees: TocTreeRefs[] = [];
	if (desktopRoot) {
		trees.push(renderTocTree(desktopRoot, items, desktopScroll));
	}
	if (floatingRoot) {
		trees.push(renderTocTree(floatingRoot, items, floatingScroll));
	}
	if (trees.length === 0) return;

	const idToIndex = new Map<string, number>();
	items.forEach((item, idx) => idToIndex.set(item.id, idx));

	let activeIndex = -1;
	let anchorNavIdx: number | null = null;
	let anchorReleaseTimer: number | undefined;
	let rafPending = false;

	const applyActive = (index: number, forceScroll = false) => {
		if (index < 0 || index >= headings.length) return;
		const changed = index !== activeIndex;
		activeIndex = index;

		for (const tree of trees) {
			tree.links.forEach((link, idx) => {
				const isActive = idx === index;
				link.classList.toggle("m3-blog-toc__item--active", isActive);
				if (isActive) {
					link.setAttribute("aria-current", "true");
				} else {
					link.removeAttribute("aria-current");
				}
			});
			const activeLink = tree.links[index];
			positionIndicator(tree, activeLink);
			if (changed || forceScroll) {
				scrollActiveIntoView(tree.scrollContainer, activeLink);
			}
		}
	};

	const computeActiveIndex = (): number => {
		if (anchorNavIdx !== null) return anchorNavIdx;
		const threshold = window.innerHeight * 0.35;
		const atBottom =
			window.scrollY + window.innerHeight >=
			document.documentElement.scrollHeight - 2;
		if (atBottom) {
			return headings.length - 1;
		}
		let best = 0;
		for (let i = 0; i < headings.length; i++) {
			const top = headings[i].getBoundingClientRect().top;
			if (top <= threshold) {
				best = i;
			} else {
				break;
			}
		}
		return best;
	};

	const scheduleUpdate = () => {
		if (rafPending) return;
		rafPending = true;
		requestAnimationFrame(() => {
			rafPending = false;
			if (signal.aborted) return;
			applyActive(computeActiveIndex());
		});
	};

	const releaseAnchorLock = () => {
		if (anchorNavIdx === null) return;
		anchorNavIdx = null;
		if (anchorReleaseTimer !== undefined) {
			window.clearTimeout(anchorReleaseTimer);
			anchorReleaseTimer = undefined;
		}
		scheduleUpdate();
	};

	const handleClick = (event: MouseEvent, isFloating: boolean) => {
		const target = event.target as HTMLElement | null;
		const link = target?.closest<HTMLAnchorElement>("a.m3-blog-toc__item");
		if (!link) return;

		const id = link.dataset.tocTargetId;
		if (!id) return;
		const idx = idToIndex.get(id);
		const heading = idx !== undefined ? headings[idx] : document.getElementById(id);
		if (!heading || idx === undefined) return;

		event.preventDefault();

		anchorNavIdx = idx;
		applyActive(idx, true);

		if (anchorReleaseTimer !== undefined) {
			window.clearTimeout(anchorReleaseTimer);
		}
		anchorReleaseTimer = window.setTimeout(releaseAnchorLock, 900);

		const targetTop = Math.max(
			0,
			heading.getBoundingClientRect().top + window.scrollY - getHeaderOffset(),
		);
		history.pushState(history.state, "", `#${encodeURIComponent(id)}`);
		window.scrollTo({
			top: targetTop,
			behavior: prefersReducedMotion() ? "auto" : "smooth",
		});

		if (isFloating && floatingPanel?.dataset.tocCloseOnSelect !== "false") {
			onFloatingItemSelect?.();
		}
	};

	desktopRoot?.addEventListener("click", (e) => handleClick(e, false), { signal });
	floatingRoot?.addEventListener("click", (e) => handleClick(e, true), { signal });

	const observer = new IntersectionObserver(
		() => {
			scheduleUpdate();
		},
		{ rootMargin: "-64px 0px -55% 0px", threshold: [0, 1] },
	);
	headings.forEach((h) => observer.observe(h));

	window.addEventListener("scroll", scheduleUpdate, { passive: true, signal });
	window.addEventListener("resize", () => {
		for (const tree of trees) {
			positionIndicator(tree, tree.links[activeIndex]);
		}
	}, { passive: true, signal });

	window.addEventListener("wheel", releaseAnchorLock, { passive: true, signal });
	window.addEventListener("touchstart", releaseAnchorLock, { passive: true, signal });
	window.addEventListener("pointerdown", releaseAnchorLock, { passive: true, signal });
	window.addEventListener("keydown", releaseAnchorLock, { signal });

	// Listen for floating panel open to refresh indicator & scroll active item into view
	document.addEventListener(
		"shirone:floating-toc-opened",
		() => {
			const floatTree = trees.find((t) => t.container === floatingRoot);
			if (floatTree && activeIndex >= 0) {
				requestAnimationFrame(() => {
					positionIndicator(floatTree, floatTree.links[activeIndex]);
					scrollActiveIntoView(floatTree.scrollContainer, floatTree.links[activeIndex]);
				});
			}
		},
		{ signal },
	);

	signal.addEventListener("abort", () => {
		observer.disconnect();
		if (anchorReleaseTimer !== undefined) {
			window.clearTimeout(anchorReleaseTimer);
		}
	});

	// Initial highlight
	applyActive(computeActiveIndex(), false);
}
