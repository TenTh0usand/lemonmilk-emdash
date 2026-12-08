import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function parseJsonc(raw) {
	// Strip line comments outside strings, block comments, and trailing commas
	let out = "";
	let inString = false;
	let escaped = false;
	for (let i = 0; i < raw.length; i++) {
		const ch = raw[i];
		const next = raw[i + 1];
		if (inString) {
			out += ch;
			if (escaped) {
				escaped = false;
			} else if (ch === "\\") {
				escaped = true;
			} else if (ch === '"') {
				inString = false;
			}
			continue;
		}
		if (ch === '"') {
			inString = true;
			out += ch;
			continue;
		}
		if (ch === "/" && next === "/") {
			while (i < raw.length && raw[i] !== "\n") i++;
			out += "\n";
			continue;
		}
		if (ch === "/" && next === "*") {
			i += 2;
			while (i < raw.length && !(raw[i] === "*" && raw[i + 1] === "/")) i++;
			i++;
			continue;
		}
		out += ch;
	}
	// Remove trailing commas before } or ]
	const cleaned = out.replace(/,\s*([}\]])/g, "$1");
	return JSON.parse(cleaned);
}

function runCommand(cmd, args, cwd) {
	const isWin = process.platform === "win32";
	const res = isWin
		? spawnSync("cmd.exe", ["/c", cmd, ...args], {
				cwd,
				encoding: "utf8",
				stdio: "pipe",
			})
		: spawnSync(cmd, args, {
				cwd,
				encoding: "utf8",
				stdio: "pipe",
			});
	return res;
}

export async function runContractChecks({ rootDir, withBuild = true }) {
	const results = [];
	const check = (name, fn) => {
		try {
			fn();
			results.push({ name, ok: true });
		} catch (err) {
			results.push({ name, ok: false, error: err.message || String(err) });
		}
	};

	check("package.json upstream EmDash 1.7.1 dependencies", () => {
		const pkg = JSON.parse(
			fs.readFileSync(path.join(rootDir, "package.json"), "utf8")
		);
		assert.equal(pkg.dependencies?.emdash, "^1.7.1", "emdash must be ^1.7.1");
		assert.equal(
			pkg.dependencies?.["@emdash-cms/cloudflare"],
			"^1.7.1",
			"@emdash-cms/cloudflare must be ^1.7.1"
		);
		assert.equal(pkg.dependencies?.astro, "^7.4.14", "astro must be ^7.4.14");
		assert.equal(
			pkg.dependencies?.["@astrojs/cloudflare"],
			"^14.4.10",
			"@astrojs/cloudflare must be ^14.4.10"
		);
		assert.equal(
			pkg.devDependencies?.wrangler,
			"^4.171.1",
			"wrangler must be ^4.171.1"
		);
		assert.ok(
			pkg.devDependencies?.lightningcss,
			"lightningcss must be present in devDependencies"
		);
	});

	check("wrangler.jsonc EMDASH_ROOMS, exports.EmDashRoom & observability", () => {
		const wrangler = parseJsonc(
			fs.readFileSync(path.join(rootDir, "wrangler.jsonc"), "utf8")
		);
		const bindings = wrangler.durable_objects?.bindings || [];
		const roomBinding = bindings.find(
			(b) => b.name === "EMDASH_ROOMS" && b.class_name === "EmDashRoom"
		);
		assert.ok(
			roomBinding,
			"wrangler.jsonc must bind EMDASH_ROOMS -> EmDashRoom"
		);
		assert.deepEqual(
			wrangler.exports?.EmDashRoom,
			{ type: "durable-object", storage: "sqlite" },
			"wrangler.jsonc exports.EmDashRoom must be sqlite durable-object"
		);
		assert.equal(
			wrangler.observability?.enabled,
			true,
			"observability.enabled must be true"
		);
		assert.equal(
			wrangler.observability?.traces?.enabled,
			true,
			"observability.traces.enabled must be true"
		);
		assert.ok(
			(wrangler.d1_databases || []).some((d) => d.binding === "DB"),
			"D1 binding DB must exist"
		);
		assert.ok(
			(wrangler.r2_buckets || []).some((b) => b.binding === "MEDIA"),
			"R2 binding MEDIA must exist"
		);
	});

	check("astro.config.mjs LightDark exclusion & Shirone fonts", () => {
		const astroCfg = fs.readFileSync(
			path.join(rootDir, "astro.config.mjs"),
			"utf8"
		);
		assert.match(
			astroCfg,
			/Features\.LightDark/,
			"astro.config.mjs must exclude Features.LightDark in lightningcss"
		);
		assert.match(
			astroCfg,
			/Outfit/,
			"astro.config.mjs must configure Outfit font"
		);
		assert.match(
			astroCfg,
			/JetBrains Mono/,
			"astro.config.mjs must configure JetBrains Mono font"
		);
	});

	check("src/worker.ts exports EmDashWorker, EmDashRoom, EmDashRoomSite, PluginBridge", () => {
		const workerTs = fs.readFileSync(
			path.join(rootDir, "src/worker.ts"),
			"utf8"
		);
		assert.match(workerTs, /EmDashWorker\s+as\s+default/);
		assert.match(workerTs, /\bEmDashRoom\b/);
		assert.match(workerTs, /\bEmDashRoomSite\b/);
		assert.match(workerTs, /\bPluginBridge\b/);
		assert.match(workerTs, /@emdash-cms\/cloudflare\/worker/);
	});

	check(".gitignore ignores pnpm-lock.yaml and package-lock.json", () => {
		const gi = fs.readFileSync(path.join(rootDir, ".gitignore"), "utf8");
		const lines = gi.split(/\r?\n/).map((l) => l.trim());
		assert.ok(
			lines.includes("pnpm-lock.yaml"),
			".gitignore must ignore pnpm-lock.yaml"
		);
		assert.ok(
			lines.includes("package-lock.json"),
			".gitignore must ignore package-lock.json"
		);
	});

	check("seed/seed.json matches expected blog-cloudflare initial state", () => {
		const seed = JSON.parse(
			fs.readFileSync(path.join(rootDir, "seed/seed.json"), "utf8")
		);
		assert.equal(seed.settings?.title, "My Blog");
		assert.equal(seed.content?.posts?.length, 8);
		assert.equal(seed.content?.pages?.length, 1);
		assert.equal(seed.content?.pages?.[0]?.slug, "about");
	});

	if (withBuild) {
		check("pnpm run typecheck exits 0", () => {
			const res = runCommand("pnpm", ["run", "typecheck"], rootDir);
			assert.equal(
				res.status,
				0,
				`typecheck failed (exit ${res.status}):\n${res.stdout}\n${res.stderr}`
			);
		});

		check("pnpm run build exits 0", () => {
			const res = runCommand("pnpm", ["run", "build"], rootDir);
			assert.equal(
				res.status,
				0,
				`build failed (exit ${res.status}):\n${res.stdout}\n${res.stderr}`
			);
		});
	}

	return results;
}
