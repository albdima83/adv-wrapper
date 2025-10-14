import logger from "./logger";

/**
 * Function to dynamically load a script into the document.
 * @param url
 * @returns
 */
export function loadScript(src: string, timeoutMs = 3000): Promise<void> {
	if (document.querySelector(`script[src="${src}"]`)) {
		return Promise.resolve();
	}
	const scriptLoadPromise = new Promise<void>((resolve, reject) => {
		const script = document.createElement("script");
		script.type = "text/javascript";
		script.src = src;
		script.async = true;
		script.onload = () => resolve();
		script.onerror = () => reject(new Error(`Failed to load script: ${src}`));
		document.body.appendChild(script);
	});

	const timeoutPromise = new Promise<never>((resolve, reject) =>
		setTimeout(() => reject(new Error(`Script load timeout: ${src}`)), timeoutMs),
	);
	return Promise.race([scriptLoadPromise, timeoutPromise]);
}

/**
 * Promise to load multiple scripts.
 * @param urls
 * @returns
 */
export function loadScripts(urls: string[]): Promise<void[]> {
	return Promise.all(urls.map(loadScript));
}

/**
 * Get script url
 * @param libraryName
 * @returns
 */
export function getCurrentScriptUrl(libraryName: string): string {
	const currentScript = document.currentScript as HTMLScriptElement;
	if (currentScript?.src) {
		return currentScript.src.replace(/\/[^/]*$/, "/"); // remove filename, keep trailing slash
	}
	// Fallback: find by known library name in src
	const scripts = Array.from(document.getElementsByTagName("script"));
	const matchedScript = scripts.find((s) => s.src.includes(libraryName));
	if (matchedScript?.src) {
		return matchedScript.src.replace(/\/[^/]*$/, "/");
	}

	// Last resort: fallback to current origin
	return window.location.origin;
}

/**
 * Check if ESM is supported
 * @returns {Promise<void>}
 */
export async function checkESMScript(): Promise<void> {
	return new Promise((resolve, reject) => {
		try {
			const scriptContent = `import("data:text/javascript;base64,Cg==")`;
			new Function(scriptContent);
			const cleanup = (script: HTMLScriptElement | undefined): void => {
				if (!script) {
					return;
				}
				URL.revokeObjectURL(script.src);
				script.remove();
			};
			const blob = new Blob([scriptContent], { type: "text/javascript" });
			const src = URL.createObjectURL(blob);
			const script = Object.assign(document.createElement("script"), {
				type: "text/javascript",
				src,
				onerror() {
					reject();
					cleanup(script);
				},
				onload() {
					resolve();
					cleanup(script);
				},
			});
			document.head.appendChild(script);
		} catch (err) {
			logger.error("ESM check failed:", (err as Error)?.message ?? "unknown");
			reject();
		}
	});
}

/**
 * Check if ESM is supported
 * @returns {Promise<boolean>}
 */
export async function isESMSupported(): Promise<boolean> {
	try {
		if (!("noModule" in HTMLScriptElement.prototype)) {
			return false;
		}
		await checkESMScript();

		(async function* () {})()
			.next()
			.catch(() => {
				return false;
			});
		if (location.protocol !== "file:") {
			return true;
		}
	} catch (err) {
		logger.error("ESM check failed:", (err as Error)?.message ?? "unknown");
		return false;
	}
	return false;
}
