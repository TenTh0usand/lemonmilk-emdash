import { prefersReducedMotion } from "./motion";

interface TocItem {
	index: number;
	id: string;
	text: string;
	depth: number;
	level: number;
}

interface TocNode extends TocItem {
	parentIndex: number | null;
	children: TocNode[];
}

interface TocBranchRef {
	node: TocNode;
	branchEl: HTMLDivElement;
	toggleBtn: HTMLButtonElement;
	childrenEl: HTMLDivElement;
}

interface TocTreeRefs {
	container: HTMLElement;
	scrollContainer: HTMLElement | null;
	indicator: HTMLSpanElement | null;
	links: HTMLAnchorElement[];
	branches: Map<number, TocBranchRef>;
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

function buildTocHierarchy(items: Omit<TocItem, "level">[]): {
	roots: TocNode[];
	nodes: TocNode[];
	hasBranches: boolean;
} {
	const minDepth = items.reduce(
		(min, item) => Math.min(min, item.depth),
		Number.POSITIVE_INFINITY,
	);
	const baseDepth = Number.isFinite(minDepth) ? minDepth : 2;

	const roots: TocNode[] = [];
	const nodes: TocNode[] = [];
	const stack: TocNode[] = [];

	for (const item of items) {
		const level = Math.max(0, Math.min(5, item.depth - baseDepth));
		while (stack.length > 0 && stack[stack.length - 1]!.depth >= item.depth) {
			stack.pop();
		}
		const parent = stack.length > 0 ? stack[stack.length - 1]! : null;
		const node: TocNode = {
			...item,
			level,
			parentIndex: parent ? parent.index : null,
			children: [],
		};
		if (parent) {
			parent.children.push(node);
		} else {
			roots.push(node);
		}
		nodes.push(node);
		stack.push(node);
	}

	const hasBranches = nodes.some((node) => node.children.length > 0);
	return { roots, nodes, hasBranches };
}

function createChevronSvg(): SVGSVGElement {
	const svgNS = "http://www.w3.org/2000/svg";
	const svg = document.createElementNS(svgNS, "svg");
	svg.setAttribute("viewBox", "0 0 24 24");
	svg.setAttribute("fill", "none");
	svg.setAttribute("stroke", "currentColor");
	svg.setAttribute("stroke-width", "2");
	svg.setAttribute("stroke-linecap", "round");
	svg.setAttribute("stroke-linejoin", "round");
	svg.setAttribute("aria-hidden", "true");
	const path = document.createElementNS(svgNS, "path");
	path.setAttribute("d", "m9 6 6 6-6 6");
	svg.appendChild(path);
	return svg;
}

function renderTocTree(
	root: HTMLElement,
	roots: TocNode[],
	nodeCount: number,
	scrollContainer: HTMLElement | null,
): TocTreeRefs {
	root.innerHTML = "";

	const indicator = document.createElement("span");
	indicator.className = "m3-blog-toc__indicator";
	indicator.setAttribute("aria-hidden", "true");
	root.appendChild(indicator);

	let topCounter = 0;
	const links: HTMLAnchorElement[] = Array.from({ length: nodeCount });
	const branches = new Map<number, TocBranchRef>();

	const createLink = (node: TocNode): HTMLAnchorElement => {
		const isTop = node.level === 0;
		const anchor = document.createElement("a");
		anchor.className = isTop
			? "m3-blog-toc__item"
			: "m3-blog-toc__item m3-blog-toc__item--sub";
		anchor.href = `#${encodeURIComponent(node.id)}`;
		anchor.title = node.text;
		anchor.dataset.tocDepth = String(node.depth);
		anchor.dataset.tocLevel = String(node.level);
		anchor.dataset.tocTargetId = node.id;

		const mark = document.createElement("span");
		mark.className = "m3-blog-toc__mark";
		mark.setAttribute("aria-hidden", "true");
		if (isTop) {
			topCounter += 1;
			mark.textContent = String(topCounter);
		} else {
			const glyph = document.createElement("span");
			glyph.className = `m3-blog-toc__glyph m3-blog-toc__glyph--l${node.level}`;
			mark.appendChild(glyph);
		}

		const text = document.createElement("span");
		text.className = "m3-blog-toc__text";
		text.textContent = node.text;

		anchor.appendChild(mark);
		anchor.appendChild(text);
		links[node.index] = anchor;
		return anchor;
	};

	const appendNodes = (parentEl: HTMLElement, list: TocNode[]) => {
		for (const node of list) {
			const link = createLink(node);
			if (node.children.length === 0) {
				parentEl.appendChild(link);
				continue;
			}

			const branchEl = document.createElement("div");
			branchEl.className = "m3-blog-toc__branch";
			branchEl.dataset.tocLevel = String(node.level);
			branchEl.dataset.tocNodeIndex = String(node.index);

			const rowEl = document.createElement("div");
			rowEl.className = "m3-blog-toc__row";
			rowEl.appendChild(link);

			const toggleBtn = document.createElement("button");
			toggleBtn.type = "button";
			toggleBtn.className = "m3-blog-toc__toggle m3-state-layer";
			toggleBtn.dataset.tocToggle = String(node.index);
			toggleBtn.setAttribute("aria-expanded", "false");
			toggleBtn.setAttribute("aria-label", `Toggle subsections for ${node.text}`);
			toggleBtn.appendChild(createChevronSvg());
			rowEl.appendChild(toggleBtn);

			const childrenEl = document.createElement("div");
			childrenEl.className = "m3-blog-toc__children";
			childrenEl.setAttribute("role", "group");
			childrenEl.setAttribute("aria-label", `${node.text} subsections`);

			const innerEl = document.createElement("div");
			innerEl.className = "m3-blog-toc__children-inner";
			appendNodes(innerEl, node.children);

			childrenEl.appendChild(innerEl);
			branchEl.appendChild(rowEl);
			branchEl.appendChild(childrenEl);
			parentEl.appendChild(branchEl);

			branches.set(node.index, {
				node,
				branchEl,
				toggleBtn,
				childrenEl,
			});
		}
	};

	appendNodes(root, roots);

	return {
		container: root,
		scrollContainer,
		indicator,
		links,
		branches,
	};
}

function positionIndicator(
	refs: TocTreeRefs,
	activeLink: HTMLAnchorElement | undefined,
): void {
	if (!refs.indicator) return;
	if (!activeLink) {
		refs.indicator.classList.remove("is-visible");
		return;
	}
	const rootRect = refs.container.getBoundingClientRect();
	const linkRect = activeLink.getBoundingClientRect();
	if (rootRect.height === 0 || linkRect.height === 0) {
		refs.indicator.classList.remove("is-visible");
		return;
	}
	const indicatorHeight = Math.max(14, Math.round(linkRect.height * 0.56));
	const offsetY = Math.round(
		linkRect.top - rootRect.top + (linkRect.height - indicatorHeight) / 2,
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
	if (itemRect.height === 0) return;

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
	const expandAllBtns = Array.from(
		document.querySelectorAll<HTMLButtonElement>("[data-toc-expand-all]"),
	);

	if (!content) return;

	const headings = Array.from(
		content.querySelectorAll<HTMLHeadingElement>("h1, h2, h3, h4, h5, h6"),
	);

	if (headings.length === 0) {
		if (desktopWrapper) desktopWrapper.hidden = true;
		if (fabTocSlot) fabTocSlot.classList.add("is-page-hidden");
		expandAllBtns.forEach((btn) => {
			btn.hidden = true;
		});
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

	const rawItems: Omit<TocItem, "level">[] = headings.map((heading, idx) => {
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
		return { index: idx, id, text, depth };
	});

	const { roots, nodes, hasBranches } = buildTocHierarchy(rawItems);
	expandAllBtns.forEach((btn) => {
		btn.hidden = !hasBranches;
	});

	const trees: TocTreeRefs[] = [];
	if (desktopRoot) {
		trees.push(renderTocTree(desktopRoot, roots, nodes.length, desktopScroll));
	}
	if (floatingRoot) {
		trees.push(renderTocTree(floatingRoot, roots, nodes.length, floatingScroll));
	}
	if (trees.length === 0) return;

	const idToIndex = new Map<string, number>();
	nodes.forEach((node) => idToIndex.set(node.id, node.index));

	let activeIndex = -1;
	let anchorNavIdx: number | null = null;
	let anchorReleaseTimer: number | undefined;
	let indicatorSyncTimer: number | undefined;
	let rafPending = false;
	let expandAllMode = false;
	const manualOverrides = new Map<number, boolean>();

	const getAncestorSet = (index: number): Set<number> => {
		const path = new Set<number>();
		let current: TocNode | undefined = nodes[index];
		if (!current) return path;
		if (current.children.length > 0) {
			path.add(current.index);
		}
		let parentIdx = current.parentIndex;
		while (parentIdx !== null) {
			path.add(parentIdx);
			current = nodes[parentIdx];
			parentIdx = current ? current.parentIndex : null;
		}
		return path;
	};

	const syncExpandButtons = () => {
		expandAllBtns.forEach((btn) => {
			btn.setAttribute("aria-pressed", String(expandAllMode));
			btn.classList.toggle("is-active", expandAllMode);
			const label = expandAllMode ? "Collapse subsections" : "Expand all sections";
			btn.setAttribute("aria-label", label);
			btn.title = label;
		});
	};

	const scheduleIndicatorRefresh = (delayMs = 240) => {
		if (indicatorSyncTimer !== undefined) {
			window.clearTimeout(indicatorSyncTimer);
		}
		requestAnimationFrame(() => {
			if (signal.aborted) return;
			for (const tree of trees) {
				positionIndicator(tree, tree.links[activeIndex]);
			}
		});
		if (!prefersReducedMotion()) {
			indicatorSyncTimer = window.setTimeout(() => {
				if (signal.aborted) return;
				for (const tree of trees) {
					positionIndicator(tree, tree.links[activeIndex]);
				}
			}, delayMs);
		}
	};

	const applyTreeState = (forceScroll = false) => {
		const activePath = activeIndex >= 0 ? getAncestorSet(activeIndex) : new Set<number>();

		for (const idx of activePath) {
			if (manualOverrides.get(idx) === false) {
				manualOverrides.delete(idx);
			}
		}

		for (const tree of trees) {
			tree.branches.forEach((branch, idx) => {
				const manual = manualOverrides.get(idx);
				const shouldExpand =
					expandAllMode ||
					(manual !== undefined ? manual : activePath.has(idx));
				branch.branchEl.classList.toggle("is-expanded", shouldExpand);
				branch.toggleBtn.setAttribute("aria-expanded", String(shouldExpand));
			});

			tree.links.forEach((link, idx) => {
				const isActive = idx === activeIndex;
				const isAncestor = !isActive && activePath.has(idx);
				link.classList.toggle("m3-blog-toc__item--active", isActive);
				link.classList.toggle("m3-blog-toc__item--ancestor", isAncestor);
				if (isActive) {
					link.setAttribute("aria-current", "true");
				} else {
					link.removeAttribute("aria-current");
				}
			});

			const activeLink = tree.links[activeIndex];
			positionIndicator(tree, activeLink);
			if (forceScroll) {
				scrollActiveIntoView(tree.scrollContainer, activeLink);
			}
		}

		scheduleIndicatorRefresh();
	};

	const applyActive = (index: number, forceScroll = false) => {
		if (index < 0 || index >= headings.length) return;
		const changed = index !== activeIndex;
		activeIndex = index;
		applyTreeState(changed || forceScroll);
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
			const top = headings[i]!.getBoundingClientRect().top;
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

	const handleTreeClick = (event: MouseEvent, isFloating: boolean) => {
		const target = event.target as HTMLElement | null;
		if (!target) return;

		const toggleBtn = target.closest<HTMLButtonElement>("button.m3-blog-toc__toggle");
		if (toggleBtn) {
			event.preventDefault();
			event.stopPropagation();
			const nodeIndex = Number.parseInt(toggleBtn.dataset.tocToggle ?? "", 10);
			if (Number.isNaN(nodeIndex)) return;
			const currentlyExpanded = toggleBtn.getAttribute("aria-expanded") === "true";
			if (expandAllMode && currentlyExpanded) {
				expandAllMode = false;
				trees[0]?.branches.forEach((_b, idx) => {
					manualOverrides.set(idx, idx !== nodeIndex);
				});
				syncExpandButtons();
			} else {
				manualOverrides.set(nodeIndex, !currentlyExpanded);
			}
			applyTreeState(false);
			return;
		}

		const link = target.closest<HTMLAnchorElement>("a.m3-blog-toc__item");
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

		if (
			isFloating &&
			window.innerWidth < 1024 &&
			floatingPanel?.dataset.tocCloseOnSelect !== "false"
		) {
			onFloatingItemSelect?.();
		}
	};

	desktopRoot?.addEventListener("click", (e) => handleTreeClick(e, false), { signal });
	floatingRoot?.addEventListener("click", (e) => handleTreeClick(e, true), { signal });

	expandAllBtns.forEach((btn) => {
		btn.addEventListener(
			"click",
			(e) => {
				e.stopPropagation();
				expandAllMode = !expandAllMode;
				manualOverrides.clear();
				syncExpandButtons();
				applyTreeState(false);
			},
			{ signal },
		);
	});

	const observer = new IntersectionObserver(
		() => {
			scheduleUpdate();
		},
		{ rootMargin: "-64px 0px -55% 0px", threshold: [0, 1] },
	);
	headings.forEach((h) => observer.observe(h));

	window.addEventListener("scroll", scheduleUpdate, { passive: true, signal });
	window.addEventListener(
		"resize",
		() => {
			for (const tree of trees) {
				positionIndicator(tree, tree.links[activeIndex]);
			}
		},
		{ passive: true, signal },
	);

	window.addEventListener("wheel", releaseAnchorLock, { passive: true, signal });
	window.addEventListener("touchstart", releaseAnchorLock, { passive: true, signal });
	window.addEventListener("pointerdown", releaseAnchorLock, { passive: true, signal });
	window.addEventListener("keydown", releaseAnchorLock, { signal });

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
		if (indicatorSyncTimer !== undefined) {
			window.clearTimeout(indicatorSyncTimer);
		}
	});

	syncExpandButtons();
	applyActive(computeActiveIndex(), false);
}
