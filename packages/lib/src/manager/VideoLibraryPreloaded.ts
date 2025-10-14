import logger from "../helpers/logger";
import { isSupportNativeHLS } from "../helpers/player";
import { isESMSupported, loadScript } from "../helpers/script";
import type Hls from "hls.js";

const TAG = "adv:LibraryPreloaded";

export type HlsType = Hls;
export type DashType = typeof import("dashjs");

const DEFAULT_LIBRARY_CONFIG = {
	loadHlsUmd: true,
	hlsUmdUrl: "https://cdn.jsdelivr.net/npm/hls.js@latest/dist/hls.min.js",
	loadDashUmd: false,
	dashUmdUrl: "https://cdn.dashjs.org/latest/dash.all.min.js",
};

export class VideoLibraryPreloaded {
	/** Static cached constructors for shared use across instances */
	private static hlsLibCache: HlsType | undefined = undefined;
	private static dashLibCache: DashType | undefined = undefined;
	private static setupPromise: Promise<void> | undefined = undefined;

	/**
	 * Static method to preload video libraries independently of instance creation
	 * This allows loading libraries once and reusing across multiple instances
	 * @param config - Configuration for library loading
	 * @returns Promise that resolves when libraries are loaded
	 */
	public static async setup(
		config: {
			loadHlsUmd?: boolean;
			hlsUmdUrl?: string;
			loadDashUmd?: boolean;
			dashUmdUrl?: string;
		} = {},
	): Promise<void> {
		// Return existing setup promise if already in progress
		if (VideoLibraryPreloaded.setupPromise) {
			return VideoLibraryPreloaded.setupPromise;
		}

		const mergedConfig = { ...DEFAULT_LIBRARY_CONFIG, ...config };

		VideoLibraryPreloaded.setupPromise = (async () => {
			const loadHlsLibrary = mergedConfig.loadHlsUmd && !isSupportNativeHLS();
			const loadDashLibrary = mergedConfig.loadDashUmd;

			// Load necessary libraries
			const [hls, dash] = await Promise.allSettled([
				loadHlsLibrary
					? VideoLibraryPreloaded.loadHlsLibraryStatic(mergedConfig)
					: Promise.resolve(undefined),
				loadDashLibrary
					? VideoLibraryPreloaded.loadDashLibraryStatic(mergedConfig)
					: Promise.resolve(undefined),
			]);

			if (hls && hls.status === "fulfilled" && hls.value) {
				VideoLibraryPreloaded.hlsLibCache = hls.value;
				logger.debug(TAG, "HLS.js loaded successfully (static)");
			}
			if (dash && dash.status === "fulfilled" && dash.value) {
				VideoLibraryPreloaded.dashLibCache = dash.value;
				logger.debug(TAG, "DASH.js loaded successfully (static)");
			}
		})();

		return VideoLibraryPreloaded.setupPromise;
	}

	/**
	 * Static method to load HLS.js library
	 * @param config - Configuration object
	 * @returns Promise that resolves to HLS constructor or undefined
	 */
	private static async loadHlsLibraryStatic(config: {
		loadHlsUmd?: boolean;
		hlsUmdUrl?: string;
	}): Promise<HlsType | undefined> {
		// Check if already cached
		if (VideoLibraryPreloaded.hlsLibCache) {
			return VideoLibraryPreloaded.hlsLibCache;
		}

		// Try to get HLS from global scope (if imported statically)
		if (typeof window !== "undefined") {
			const globalHls = (window as unknown as { Hls: HlsType }).Hls;
			if (globalHls) {
				VideoLibraryPreloaded.hlsLibCache = globalHls as HlsType;
				return VideoLibraryPreloaded.hlsLibCache;
			}
		}

		// Try dynamic import first
		try {
			const esmSupported = await isESMSupported();
			if (esmSupported) {
				const hlsModule = await import("hls.js");
				VideoLibraryPreloaded.hlsLibCache = hlsModule.default as unknown as HlsType;
				return VideoLibraryPreloaded.hlsLibCache;
			}
		} catch (error) {
			logger.warn(TAG, "Failed to import hls.js module:", error);
		}

		// Fall back to UMD loading if configured
		if (config.loadHlsUmd && config.hlsUmdUrl) {
			try {
				await loadScript(config.hlsUmdUrl);
				const globalHls = (window as unknown as { Hls: HlsType }).Hls;
				if (globalHls) {
					VideoLibraryPreloaded.hlsLibCache = globalHls as HlsType;
					return VideoLibraryPreloaded.hlsLibCache;
				}
			} catch (error) {
				logger.error(TAG, "Failed to load HLS.js from UMD:", error);
			}
		}

		return undefined;
	}

	/**
	 * Static method to load DASH.js library
	 * @param config - Configuration object
	 * @returns Promise that resolves to DASH constructor or undefined
	 */
	private static async loadDashLibraryStatic(config: {
		loadDashUmd?: boolean;
		dashUmdUrl?: string;
	}): Promise<DashType | undefined> {
		// Check if already cached
		if (VideoLibraryPreloaded.dashLibCache) {
			return VideoLibraryPreloaded.dashLibCache;
		}

		// Try to get DASH from global scope
		if (typeof window !== "undefined") {
			const globalDash = (window as unknown as { dashjs: DashType }).dashjs;
			if (globalDash) {
				VideoLibraryPreloaded.dashLibCache = globalDash as DashType;
				return VideoLibraryPreloaded.dashLibCache;
			}
		}

		// Try dynamic import first
		try {
			const esmSupported = await isESMSupported();
			if (esmSupported) {
				const dashModule = await import("dashjs");
				VideoLibraryPreloaded.dashLibCache = dashModule as DashType;
				return VideoLibraryPreloaded.dashLibCache;
			}
		} catch (error) {
			logger.warn(TAG, "Failed to import dashjs module:", error);
		}

		// Fall back to UMD loading if configured
		if (config.loadDashUmd && config.dashUmdUrl) {
			try {
				await loadScript(config.dashUmdUrl);
				const globalDash = (window as unknown as { dashjs: DashType }).dashjs;
				if (globalDash) {
					VideoLibraryPreloaded.dashLibCache = globalDash as DashType;
					return VideoLibraryPreloaded.dashLibCache;
				}
			} catch (error) {
				logger.error(TAG, "Failed to load DASH.js from UMD:", error);
			}
		}

		return undefined;
	}

	/**
	 * Get cached HLS constructor
	 * @returns HLS constructor or undefined if not loaded
	 */
	public static getHlsLibrary(): HlsType | undefined {
		return VideoLibraryPreloaded.hlsLibCache;
	}

	/**
	 * Get cached DASH constructor
	 * @returns DASH constructor or undefined if not loaded
	 */
	public static getDashLibrary(): DashType | undefined {
		return VideoLibraryPreloaded.dashLibCache;
	}

	/**
	 * Check if HLS is supported (either natively or via HLS.js)
	 * @returns true if HLS is supported
	 */
	public static isHlsSupported(): boolean {
		// Check native HLS support first
		if (isSupportNativeHLS()) {
			return true;
		}

		// Check if HLS.js is loaded and supported
		const HlsConstructor = VideoLibraryPreloaded.hlsLibCache;
		return HlsConstructor &&
			typeof (HlsConstructor as unknown as { isSupported: () => boolean }).isSupported === "function"
			? (HlsConstructor as unknown as { isSupported: () => boolean }).isSupported()
			: false;
	}

	/**
	 * Check if DASH is supported
	 * @returns true if DASH is supported
	 */
	public static isDashSupported(): boolean {
		const DashConstructor = VideoLibraryPreloaded.dashLibCache;
		return DashConstructor !== undefined;
	}

	/**
	 * Get library information
	 * @returns Object with library status and versions
	 */
	public static getLibraryInfo(): {
		hls: { loaded: boolean; version?: string; supported?: boolean };
		dash: { loaded: boolean; version?: string; supported?: boolean };
	} {
		const HlsConstructor = VideoLibraryPreloaded.hlsLibCache;
		const DashConstructor = VideoLibraryPreloaded.dashLibCache;

		return {
			hls: {
				loaded: HlsConstructor !== undefined,
				version:
					HlsConstructor && (HlsConstructor as unknown as { version: string }).version
						? (HlsConstructor as unknown as { version: string }).version
						: undefined,
				supported: VideoLibraryPreloaded.isHlsSupported(),
			},
			dash: {
				loaded: DashConstructor !== undefined,
				version:
					DashConstructor && (DashConstructor as unknown as { version: string }).version
						? (DashConstructor as unknown as { version: string }).version
						: undefined,
				supported: VideoLibraryPreloaded.isDashSupported(),
			},
		};
	}

	/**
	 * Clear cached libraries (useful for testing or forced reload)
	 */
	public static clearCache(): void {
		VideoLibraryPreloaded.hlsLibCache = undefined;
		VideoLibraryPreloaded.dashLibCache = undefined;
		VideoLibraryPreloaded.setupPromise = undefined;
		logger.debug(TAG, "Library cache cleared");
	}
}
