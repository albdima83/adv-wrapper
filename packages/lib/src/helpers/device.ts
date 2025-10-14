export const WEBGL_CONTEXT_IDS = ["webgl2", "webgl", "experimental-webgl", "moz-webgl", "webkit-3d"];

/**
 * Identifies which versions of WebGL are supported, based on the input list of WebGL context IDs.
 * @param webglContextIds List of WebGL context IDs to check. Some common values are "webgl", "webgl2", "experimental-webgl", "experimental-webgl2".
 * @returns List of WebGL context IDs that are supported by the client.
 */
export function getWebglSupportedVersions(webglContextIds: Array<string> = WEBGL_CONTEXT_IDS): Array<string> {
	let context: object | null;
	const supports: Array<string> = [];
	for (const contextId of webglContextIds) {
		const cv = document.createElement("canvas");
		document.body.appendChild(cv);
		try {
			context = cv.getContext(contextId);
			if (
				context &&
				(context instanceof WebGLRenderingContext ||
					context instanceof WebGL2RenderingContext ||
					("getParameter" in context && typeof context.getParameter === "function"))
			) {
				supports.push(contextId);
			}
		} finally {
			cv?.remove();
		}
	}

	return supports;
}

/**
 * Extracts Chrome and WebKit versions from the user agent string.
 * @returns An object containing the Chrome and WebKit version numbers, or undefined if not found.
 *
 * UA:
 * Tizen: Ref @guid (https://developer.samsung.com/smarttv/develop/guides/fundamentals/retrieving-platform-information.html)
 * Chrome: Ref @guide (https://it.wikipedia.org/wiki/Versioni_di_Google_Chrome)
 * LG: Ref @guide(https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine)
 */
export function getChromeAndWebKitVersions(): { chromeVersion?: number; webkitVersion?: number } {
	const ua = window.navigator?.userAgent || "";
	const chromeMatch = ua.match(/Chrome\/(\d+)/);
	const webkitMatch = ua.match(/AppleWebKit\/(\d+)/);

	const chromeVersion = chromeMatch && chromeMatch[1] ? parseInt(chromeMatch[1], 10) : undefined;
	const webkitVersion = webkitMatch && webkitMatch[1] ? parseInt(webkitMatch[1], 10) : undefined;

	return { chromeVersion, webkitVersion };
}

/**
 * Checks if the browser is running an old version of Chrome or WebKit.
 * @param chromeMinVersion Minimum Chrome version considered not old (default: 87)
 * @param webkitMinVersion Minimum WebKit version considered not old (default: 535)
 * @returns {boolean} True if the browser is running an old Chrome or WebKit version, false otherwise.
 */
export function isOldChromeOrWebKit(chromeMinVersion: number = 87, webkitMinVersion: number = 535): boolean {
	const { chromeVersion, webkitVersion } = getChromeAndWebKitVersions();

	if (chromeVersion === undefined && webkitVersion === undefined) {
		return false;
	}

	const isChromeMinor = chromeVersion !== undefined && chromeVersion <= chromeMinVersion;
	const isWebKitMinor = webkitVersion !== undefined && webkitVersion <= webkitMinVersion;

	return isChromeMinor || isWebKitMinor;
}

/**
 * Gets a WebGL rendering context if supported by the client.
 * @param webglContextIds
 * @returns
 */
export function getWebglSupported(webglContextIds: Array<string> = WEBGL_CONTEXT_IDS): {
	canvas: HTMLCanvasElement | undefined;
	context: WebGLRenderingContext | WebGL2RenderingContext | undefined;
} {
	let context: WebGLRenderingContext | WebGL2RenderingContext | undefined;
	for (const contextId of webglContextIds) {
		const cv = document.createElement("canvas");
		try {
			context = cv.getContext(contextId) as WebGLRenderingContext | WebGL2RenderingContext | undefined;
			if (
				context &&
				(context instanceof WebGLRenderingContext || context instanceof WebGL2RenderingContext)
			) {
				return {
					canvas: cv,
					context,
				};
			}
		} finally {
			cv?.remove();
		}
	}

	return { canvas: undefined, context: undefined };
}

/**
 * Detects if the browser is considered old or slow
 * Returns an object with reason flags
 */
export function isLowDevice(): { isLowDevice: boolean; reason: string[] } {
	const reasons: string[] = [];
	let isLowDevice = false;

	if (isOldChromeOrWebKit()) {
		isLowDevice = true;
		reasons.push("Old Chrome or WebKit version");
	}

	// Note: This API is not supported in all browsers
	const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory || 4;
	const isLowMemory = deviceMemory < 2; // threshold 2GB
	if (isLowMemory) {
		isLowDevice = true;
		reasons.push(`Low memory device: ${deviceMemory}GB`);
	}
	// Low-end CPU
	const cores = navigator.hardwareConcurrency || 2; // fallback to 2 cores if unavailable
	const isLowEndCPU = cores <= 2;
	if (isLowEndCPU) {
		reasons.push(`Low-end CPU: ${cores} cores`);
		isLowDevice = true;
	}

	try {
		const { canvas, context } = getWebglSupported();
		if (canvas && context) {
			const debugInfo = context.getExtension("WEBGL_debug_renderer_info");
			const renderer = debugInfo ? context.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : "";
			if (!renderer || /swiftshader|llvmpipe|softpipe|mali|adreno|powervr/i.test(renderer)) {
				// Low-end or software renderer
				isLowDevice = true;
				reasons.push(`Detected low-end GPU: ${renderer || "unknown"}`);
			} else {
				reasons.push(`Detected GPU: ${renderer}`);
			}
		}
		canvas?.remove();
	} catch {
		isLowDevice = true;
		reasons.push("Unable to detect GPU");
	}

	return {
		isLowDevice: isLowDevice,
		reason: reasons,
	};
}
