import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runContractChecks } from "./contract.mjs";
import { runHttpChecks } from "./http-checks.mjs";
import { runBrowserChecks } from "./browser-checks.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function parseArgs(argv) {
	const args = {
		contract: false,
		withBuild: false,
		production: false,
		baseUrl: "",
		skipHttp: false,
		skipBrowser: false,
		jsonPath: "",
	};

	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === "--contract") args.contract = true;
		else if (a === "--with-build") args.withBuild = true;
		else if (a === "--production") args.production = true;
		else if (a === "--skip-http") args.skipHttp = true;
		else if (a === "--skip-browser") args.skipBrowser = true;
		else if (a === "--base-url" && argv[i + 1]) args.baseUrl = argv[++i];
		else if (a.startsWith("--base-url=")) args.baseUrl = a.slice("--base-url=".length);
		else if (a === "--json" && argv[i + 1]) args.jsonPath = argv[++i];
		else if (a.startsWith("--json=")) args.jsonPath = a.slice("--json=".length);
		else if (a === "--help" || a === "-h") {
			console.log(`Usage: node tests/acceptance.mjs [options]

Options:
  --contract          Run static repo/config contract checks
  --with-build        With --contract, also run pnpm run typecheck & pnpm run build
  --base-url <url>    Run HTTP + Browser acceptance checks against target URL
  --production        Enable production seed-only data checks (defaults --base-url to https://blog.10k.ren)
  --skip-http         Skip HTTP checks
  --skip-browser      Skip headless Chromium CDP checks
  --json <path>       Write JSON report to file
`);
			process.exit(0);
		}
	}

	if (args.production && !args.baseUrl) {
		args.baseUrl = "https://blog.10k.ren";
	}
	if (!args.contract && !args.baseUrl) {
		// Default to contract checks (without build unless --with-build) if no target URL is provided
		args.contract = true;
	}
	return args;
}

function printSection(title, results) {
	console.log(`\n=== ${title} ===`);
	for (const r of results) {
		if (r.ok) {
			console.log(`  [PASS] ${r.name}`);
		} else {
			console.log(`  [FAIL] ${r.name}`);
			console.log(`         ${r.error}`);
		}
	}
}

async function main() {
	const args = parseArgs(process.argv.slice(2));
	const allSections = [];

	if (args.contract) {
		const res = await runContractChecks({ rootDir, withBuild: args.withBuild });
		printSection("Contract & Build Checks", res);
		allSections.push({ section: "contract", results: res });
	}

	if (args.baseUrl) {
		if (!args.skipHttp) {
			const res = await runHttpChecks({
				baseUrl: args.baseUrl,
				production: args.production,
			});
			printSection(`HTTP & Data Integrity (${args.baseUrl})`, res);
			allSections.push({ section: "http", results: res });
		}
		if (!args.skipBrowser) {
			const res = await runBrowserChecks({
				baseUrl: args.baseUrl,
				production: args.production,
			});
			printSection(`Browser Layout, TOC & Motion (${args.baseUrl})`, res);
			allSections.push({ section: "browser", results: res });
		}
	}

	const flat = allSections.flatMap((s) => s.results);
	const passed = flat.filter((r) => r.ok).length;
	const failed = flat.filter((r) => !r.ok).length;

	console.log(`\nSummary: ${passed} passed, ${failed} failed (total ${flat.length})`);

	if (args.jsonPath) {
		fs.mkdirSync(path.dirname(path.resolve(args.jsonPath)), { recursive: true });
		fs.writeFileSync(
			args.jsonPath,
			JSON.stringify({ passed, failed, total: flat.length, sections: allSections }, null, 2)
		);
	}

	if (failed > 0) {
		process.exitCode = 1;
	}
}

main().catch((err) => {
	console.error("Fatal test runner error:", err);
	process.exit(1);
});
