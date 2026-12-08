import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEFAULT_BROWSER_CANDIDATES = [
	process.env.CHROME_PATH,
	"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
	"C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
	path.join(process.env.LOCALAPPDATA || "", "Google\\Chrome\\Application\\chrome.exe"),
	"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
	"C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
	"/usr/bin/google-chrome",
	"/usr/bin/chromium",
	"/usr/bin/chromium-browser",
].filter(Boolean);

export function findBrowserExecutable() {
	for (const candidate of DEFAULT_BROWSER_CANDIDATES) {
		try {
			if (fs.existsSync(candidate)) {
				return candidate;
			}
		} catch {
			// ignore
		}
	}
	throw new Error(
		"No Chromium/Chrome/Edge executable found. Set CHROME_PATH env variable."
	);
}

export function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

export class CdpClient {
	#ws;
	#nextId = 1;
	#pending = new Map();
	#listeners = new Map();

	constructor(ws) {
		this.#ws = ws;
		this.#ws.addEventListener("message", (event) => {
			let msg;
			try {
				msg = JSON.parse(event.data);
			} catch {
				return;
			}
			if (msg.id !== undefined) {
				const entry = this.#pending.get(msg.id);
				if (entry) {
					this.#pending.delete(msg.id);
					if (msg.error) {
						entry.reject(
							new Error(`CDP ${entry.method}: ${msg.error.message} (${msg.error.code})`)
						);
					} else {
						entry.resolve(msg.result);
					}
				}
				return;
			}
			if (msg.method) {
				const set = this.#listeners.get(msg.method);
				if (set) {
					for (const fn of set) {
						try {
							fn(msg.params, msg.sessionId);
						} catch {
							// ignore listener errors
						}
					}
				}
			}
		});
	}

	send(method, params = {}, sessionId = undefined) {
		const id = this.#nextId++;
		const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.#pending.delete(id);
				reject(new Error(`CDP timeout waiting for ${method}`));
			}, 30000);
			this.#pending.set(id, {
				method,
				resolve: (res) => {
					clearTimeout(timer);
					resolve(res);
				},
				reject: (err) => {
					clearTimeout(timer);
					reject(err);
				},
			});
			this.#ws.send(JSON.stringify(payload));
		});
	}

	on(method, fn) {
		if (!this.#listeners.has(method)) {
			this.#listeners.set(method, new Set());
		}
		this.#listeners.get(method).add(fn);
		return () => this.#listeners.get(method)?.delete(fn);
	}

	close() {
		for (const [, entry] of this.#pending) {
			entry.reject(new Error("CDP connection closed"));
		}
		this.#pending.clear();
		this.#ws.close();
	}
}

export class CdpPage {
	#client;
	#sessionId;
	#targetId;
	#unsubs = [];

	consoleErrors = [];
	pageErrors = [];
	http5xx = [];
	failedRequests = [];

	constructor(client, sessionId, targetId) {
		this.#client = client;
		this.#sessionId = sessionId;
		this.#targetId = targetId;
	}

	async init() {
		const sid = this.#sessionId;
		this.#unsubs.push(
			this.#client.on("Runtime.consoleAPICalled", (params, eventSid) => {
				if (eventSid !== sid) return;
				if (params.type === "error" || params.type === "assert") {
					const text = (params.args || [])
						.map((a) => a.value ?? a.description ?? a.type)
						.join(" ");
					this.consoleErrors.push(text || "console.error");
				}
			}),
			this.#client.on("Runtime.exceptionThrown", (params, eventSid) => {
				if (eventSid !== sid) return;
				const details = params.exceptionDetails || {};
				const desc =
					details.exception?.description || details.text || "Uncaught exception";
				this.pageErrors.push(desc);
			}),
			this.#client.on("Network.responseReceived", (params, eventSid) => {
				if (eventSid !== sid) return;
				const status = params.response?.status;
				if (typeof status === "number" && status >= 500) {
					this.http5xx.push(`${status} ${params.response.url}`);
				}
			}),
			this.#client.on("Network.loadingFailed", (params, eventSid) => {
				if (eventSid !== sid) return;
				// Ignore canceled requests (e.g. aborted prefetches or navigations)
				if (params.canceled || params.errorText === "net::ERR_ABORTED") return;
				if (params.type === "Document" || params.type === "Stylesheet" || params.type === "Script") {
					this.failedRequests.push(`${params.type}: ${params.errorText}`);
				}
			})
		);

		await this.#client.send("Page.enable", {}, sid);
		await this.#client.send("Runtime.enable", {}, sid);
		await this.#client.send("Network.enable", {}, sid);
	}

	clearErrors() {
		this.consoleErrors.length = 0;
		this.pageErrors.length = 0;
		this.http5xx.length = 0;
		this.failedRequests.length = 0;
	}

	getErrors() {
		return {
			consoleErrors: [...this.consoleErrors],
			pageErrors: [...this.pageErrors],
			http5xx: [...this.http5xx],
			failedRequests: [...this.failedRequests],
		};
	}

	async setViewport(width, height, { mobile = false, deviceScaleFactor = 1 } = {}) {
		await this.#client.send(
			"Emulation.setDeviceMetricsOverride",
			{
				width,
				height,
				deviceScaleFactor,
				mobile,
			},
			this.#sessionId
		);
	}

	async emulateMedia({ colorScheme, reducedMotion } = {}) {
		const features = [];
		if (colorScheme) {
			features.push({ name: "prefers-color-scheme", value: colorScheme });
		}
		if (reducedMotion) {
			features.push({ name: "prefers-reduced-motion", value: reducedMotion });
		}
		await this.#client.send(
			"Emulation.setEmulatedMedia",
			{ features },
			this.#sessionId
		);
	}

	async goto(url, { timeoutMs = 25000, settleMs = 350 } = {}) {
		const sid = this.#sessionId;
		let loaded = false;
		const unsub = this.#client.on("Page.loadEventFired", (_p, eventSid) => {
			if (eventSid === sid) loaded = true;
		});
		try {
			const res = await this.#client.send("Page.navigate", { url }, sid);
			if (res.errorText) {
				throw new Error(`Navigation failed for ${url}: ${res.errorText}`);
			}
			const deadline = Date.now() + timeoutMs;
			while (Date.now() < deadline) {
				if (loaded) break;
				const ready = await this.evaluate(() => document.readyState).catch(() => "");
				if (ready === "complete") break;
				await sleep(50);
			}
			await this.waitFor(
				() => document.readyState === "complete",
				{ timeoutMs: Math.max(1000, deadline - Date.now()) }
			);
			await sleep(settleMs);
		} finally {
			unsub();
		}
	}

	async evaluate(fnOrExpr, ...args) {
		const expression =
			typeof fnOrExpr === "function"
				? `(${fnOrExpr.toString()})(...${JSON.stringify(args)})`
				: String(fnOrExpr);
		const res = await this.#client.send(
			"Runtime.evaluate",
			{
				expression,
				awaitPromise: true,
				returnByValue: true,
			},
			this.#sessionId
		);
		if (res.exceptionDetails) {
			const msg =
				res.exceptionDetails.exception?.description ||
				res.exceptionDetails.text ||
				"Evaluation error";
			throw new Error(msg);
		}
		return res.result?.value;
	}

	async waitFor(fn, { timeoutMs = 8000, intervalMs = 60 } = {}, ...args) {
		const deadline = Date.now() + timeoutMs;
		let lastErr;
		while (Date.now() < deadline) {
			try {
				const val = await this.evaluate(fn, ...args);
				if (val) return val;
			} catch (err) {
				lastErr = err;
			}
			await sleep(intervalMs);
		}
		if (lastErr) throw lastErr;
		throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
	}

	async clickPoint(x, y) {
		const sid = this.#sessionId;
		await this.#client.send(
			"Input.dispatchMouseEvent",
			{ type: "mouseMoved", x, y },
			sid
		);
		await this.#client.send(
			"Input.dispatchMouseEvent",
			{ type: "mousePressed", x, y, button: "left", clickCount: 1 },
			sid
		);
		await this.#client.send(
			"Input.dispatchMouseEvent",
			{ type: "mouseReleased", x, y, button: "left", clickCount: 1 },
			sid
		);
	}

	async click(selector) {
		const pt = await this.evaluate((sel) => {
			const el = document.querySelector(sel);
			if (!el) return null;
			el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
			const r = el.getBoundingClientRect();
			return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height };
		}, selector);
		if (!pt || pt.width <= 0 || pt.height <= 0) {
			throw new Error(`Element not clickable/visible: ${selector}`);
		}
		await this.clickPoint(pt.x, pt.y);
	}

	async pressKey(key, code = key, windowsVirtualKeyCode = 0) {
		const sid = this.#sessionId;
		const keyMap = {
			Escape: { code: "Escape", vk: 27 },
			Enter: { code: "Enter", vk: 13 },
			Tab: { code: "Tab", vk: 9 },
		};
		const mapped = keyMap[key] || { code, vk: windowsVirtualKeyCode };
		await this.#client.send(
			"Input.dispatchKeyEvent",
			{
				type: "rawKeyDown",
				key,
				code: mapped.code,
				windowsVirtualKeyCode: mapped.vk,
			},
			sid
		);
		await this.#client.send(
			"Input.dispatchKeyEvent",
			{
				type: "keyUp",
				key,
				code: mapped.code,
				windowsVirtualKeyCode: mapped.vk,
			},
			sid
		);
	}

	async close() {
		for (const unsub of this.#unsubs) unsub();
		this.#unsubs.length = 0;
		await this.#client.send("Target.closeTarget", { targetId: this.#targetId }).catch(() => {});
	}
}

export async function launchBrowser() {
	const chromePath = findBrowserExecutable();
	const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lemonmilk-cdp-"));

	const proc = spawn(
		chromePath,
		[
			"--headless=new",
			"--disable-gpu",
			"--no-first-run",
			"--no-default-browser-check",
			"--disable-background-networking",
			"--remote-debugging-port=0",
			`--user-data-dir=${userDataDir}`,
			"about:blank",
		],
		{ stdio: ["ignore", "pipe", "pipe"] }
	);

	const wsUrl = await new Promise((resolve, reject) => {
		const timer = setTimeout(
			() => reject(new Error("Timed out waiting for Chrome DevTools WebSocket")),
			15000
		);
		let buf = "";
		const onData = (chunk) => {
			buf += chunk.toString("utf8");
			const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
			if (m) {
				clearTimeout(timer);
				resolve(m[1]);
			}
		};
		proc.stderr.on("data", onData);
		proc.stdout.on("data", onData);
		proc.on("exit", (code) => {
			clearTimeout(timer);
			reject(new Error(`Browser exited prematurely with code ${code}: ${buf}`));
		});
	});

	const ws = new WebSocket(wsUrl);
	await new Promise((resolve, reject) => {
		ws.addEventListener("open", resolve, { once: true });
		ws.addEventListener("error", (err) => reject(err.error || new Error("WebSocket error")), {
			once: true,
		});
	});

	const client = new CdpClient(ws);

	return {
		async newPage() {
			const { targetId } = await client.send("Target.createTarget", {
				url: "about:blank",
			});
			const { sessionId } = await client.send("Target.attachToTarget", {
				targetId,
				flatten: true,
			});
			const page = new CdpPage(client, sessionId, targetId);
			await page.init();
			return page;
		},
		async close() {
			client.close();
			proc.kill();
			for (let i = 0; i < 6; i++) {
				await sleep(200);
				try {
					fs.rmSync(userDataDir, { recursive: true, force: true });
					break;
				} catch {
					// retry while Chrome releases lock
				}
			}
		},
	};
}
