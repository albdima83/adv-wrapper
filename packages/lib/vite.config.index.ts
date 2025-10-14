import { defineConfig } from "vite";
import { createHtmlPlugin } from "vite-plugin-html";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig({
	build: {
		emptyOutDir: false,
		outDir: "dist",
		rollupOptions: {
			input: path.resolve(__dirname, "index.html"),
			output: {
				format: "es",
			},
		},
	},
	esbuild: {
		keepNames: true,
	},
	plugins: [
		createHtmlPlugin({
			pages: [
				{
					filename: "index.html",
					template: "index.html",
				},
			],
		}),
	],
	server: {
		hmr: true,
		port: 8083,
		open: true,
		host: true,
		fs: { strict: false },
		allowedHosts: ["adv.eu.ngrok.io"],
	},
});
