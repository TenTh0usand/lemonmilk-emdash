import cloudflare from "@astrojs/cloudflare";
import react from "@astrojs/react";
import { d1, r2 } from "@emdash-cms/cloudflare";
import { defineConfig, fontProviders } from "astro/config";
import emdash from "emdash/astro";
import { github } from "emdash/auth/providers/github";
import { Features } from "lightningcss";

export default defineConfig({
	output: "server",
	adapter: cloudflare(),
	image: {
		layout: "constrained",
		responsiveStyles: true,
	},
	vite: {
		css: {
			// Keep light-dark() native so the theme switcher works in
			// production. For older browsers, Lightning CSS otherwise rewrites
			// it into variables that follow only prefers-color-scheme, which the
			// :root.light / :root.dark color-scheme rules in Base.astro can't
			// reach. Browsers without light-dark() get the light fallback in
			// tokens.css.
			lightningcss: { exclude: Features.LightDark },
		},
	},
	integrations: [
		react(),
		emdash({
			database: d1({ binding: "DB", session: "auto", coalesce: true }),
			storage: r2({ binding: "MEDIA" }),
			authProviders: [github()],
		}),
	],
	fonts: [
		{
			provider: fontProviders.google(),
			name: "Outfit",
			cssVariable: "--font-body",
			weights: [400, 500, 600, 700],
			fallbacks: [
				"Noto Sans SC",
				"PingFang SC",
				"Microsoft YaHei",
				"Hiragino Sans GB",
				"sans-serif",
			],
		},
		{
			provider: fontProviders.google(),
			name: "Atkinson Hyperlegible",
			cssVariable: "--font-atkinson",
			weights: [400, 700],
			fallbacks: ["Outfit", "sans-serif"],
		},
		{
			provider: fontProviders.google(),
			name: "JetBrains Mono",
			cssVariable: "--font-mono",
			weights: [400, 500, 600],
			fallbacks: ["Fira Code", "Consolas", "monospace"],
		},
	],
	devToolbar: { enabled: false },
});
