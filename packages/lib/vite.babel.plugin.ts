const DEFAULT_FILTER = /\.(tsx?|jsx?|vue)$/;
const DEFAULT_EXCLUDE = /node_modules/;

import * as babel from "@babel/core";
import { TransformResult, Plugin } from "vite";

interface ViteBabelOptions {
	config?: babel.TransformOptions;
	filter?: RegExp | RegExp[];
	exclude?: RegExp | RegExp[];
}

export const ViteBabelPlugin = (options: ViteBabelOptions = {}): Plugin => {
	console.info("[vite-plugin-babel] Loading vite-plugin-babel with options:", options);

	const shouldInclude = (id: string): boolean => {
		const filter = options.filter || DEFAULT_FILTER;

		if (Array.isArray(filter)) {
			return filter.some((pattern) => pattern.test(id));
		}

		return filter.test(id);
	};

	const shouldExclude = (id: string): boolean => {
		const exclude = options.exclude || DEFAULT_EXCLUDE;

		if (Array.isArray(exclude)) {
			return exclude.some((pattern) => pattern.test(id));
		}

		return exclude.test(id);
	};

	return {
		name: "vite-plugin-babel",
		enforce: "pre",

		async transform(code: string, id: string): Promise<TransformResult | null> {
			const config = options.config || {};
			console.debug(`[vite-plugin-babel] Checking file ${id} for transformation...`);
			// Check if file should be excluded first
			if (shouldExclude(id)) {
				return null;
			}

			// Then check if file should be included
			if (shouldInclude(id)) {
				console.info(`[vite-plugin-babel] Transforming file ${id} with config:`, config);

				try {
					const result = await babel.transformAsync(code, {
						...config,
						filename: id,
						sourceMaps: true,
					});

					if (result?.code) {
						return {
							code: result.code,
							map: result.map || null,
						};
					}
				} catch (error) {
					console.error(`[vite-plugin-babel] Transform failed for ${id}:`, error);
					throw error;
				}
			}

			return null;
		},

		buildEnd() {
			console.info("[vite-plugin-babel] The build process is finished.");
		},
	};
};
