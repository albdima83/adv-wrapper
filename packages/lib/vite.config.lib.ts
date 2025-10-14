import { execSync } from "child_process";
import { defineConfig } from "vite";
import { version } from "./package.json";
import { ViteBabelPlugin } from "./vite.babel.plugin";
import type { OutputBundle, OutputChunk, OutputOptions, Plugin } from "rollup";

interface BannerFooterOptions {
	header?: string;
	footer?: string;
	banner?: (format: string) => string;
}

function addBannerFooter({
	header = "",
	footer = "",
	banner = (format: string) => "",
}: BannerFooterOptions = {}): Plugin {
	return {
		name: "add-banner-footer",
		generateBundle(options: OutputOptions, bundle: OutputBundle) {
			const format = options.format || "es";

			for (const file of Object.values(bundle)) {
				if (file.type === "chunk") {
					const chunk = file as OutputChunk;
					const b = banner(format) ?? "";
					const h = header.replace("[format]", format.toUpperCase());

					chunk.code = `${h}\n${chunk.code}\n${b}\n${footer}`;
				}
			}
		},
	};
}

const now = new Date().toISOString();
const commit =
	process.env.GIT_COMMIT ||
	process.env.CODEBUILD_RESOLVED_SOURCE_VERSION ||
	execSync("git rev-parse --short HEAD").toString().trim();

const define = {
	"process.env.NODE_ENV": JSON.stringify(process.env.NODE_ENV || "production"),
	"process.env.LOG_LEVEL": JSON.stringify(process.env.LOG_LEVEL || "error"),
	__VERSION__: `'${version}'`,
	__COMMIT__: `'${commit}'`,
};

/** -----------------------------
 * 1️⃣ UMD Library Build
 * ----------------------------- **/
export default defineConfig({
	define,
	build: {
		outDir: "dist",
		emptyOutDir: true,
		lib: {
			entry: "src/ima3.ts",
			name: "google.ima",
			formats: ["umd", "es", "cjs"],
			fileName: (format) => (format === "umd" ? `ima3.js` : `ima3.${format}.js`),
		},
		rollupOptions: {
			external: ["hls.js"],
			output: {
				inlineDynamicImports: true,
				generatedCode: {
					constBindings: true,
				},
			},
		},
	},
	esbuild: {
		keepNames: true,
	},
	plugins: [
		ViteBabelPlugin({
			filter: /\.(tsx?|jsx)$/,
			config: {
				presets: [
					[
						"@babel/preset-env",
						{
							modules: false,
							useBuiltIns: false,
							bugfixes: true,
						},
					],
				],
			},
		}),
		addBannerFooter({
			header: `/* [format] | Version: ${version} | Commit: ${commit} */`,
			footer: `/* Built on ${now} */`,
		}) as unknown as import("vite").Plugin,
	],
});
