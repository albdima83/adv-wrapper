import { isSupportNativeHLS } from "../helpers/player";
import logger from "../helpers/logger";
import { DashType, HlsType } from "./VideoLibraryPreloaded";
import { VideoLibraryPreloaded } from "./VideoLibraryPreloaded";
import { DashInstance, DashLibrary } from "../types/dash";
import type { Events, ErrorData, ManifestLoadedData } from "hls.js";
import { withTimeout } from "../helpers/timer";
import { fetchWithTimeout } from "../helpers/request";

/**
 * Supported video types for preloading and playback
 */
type VideoType = "hls" | "dash" | "mp4";

/**
 * Video queue item structure
 */
interface VideoQueueItem {
	src: string;
	type: VideoType;
}

/**
 * Player instances for different video formats
 */
interface PlayerInstances {
	hls?: HlsType | undefined;
	dash?: DashInstance | undefined;
}

/**
 * Preloaded content union type
 */
type PreloadedContent =
	| {
			data: HlsType | DashInstance | string | undefined;
			preloaded: boolean;
			error: boolean;
			cause?: Error;
			type: VideoType;
			src: string;
			timestamp: number;
			metadata?: {
				loadStarted?: number;
				loadedAt?: number;
				loadTime?: number;
				url?: string;
				blobUrl?: string;
				size?: number;
				contentLength?: number;
				contentType?: string;
				duration?: number;
				levels?: number;
				bitrateInfoFor?: number;
				streamInfo?: object;
				dummyElement?: HTMLVideoElement;
				actualBytesLoaded?: number;
				totalFileSize?: number;
				isPartialLoad?: boolean;
				loadPercentage?: number;
				rangeRequested?: string;
				rangeSupported?: boolean;
				contentRange?: string | null;
			};
	  }
	| undefined;

type PreloadedContents = Record<string, PreloadedContent>;

export interface PreloadConfig {
	mp4PartialBytes?: number; // Number of bytes to preload for MP4 files
	hlsSegmentCount?: number; // Number of segments to preload for HLS files
	dashInitialBuffer?: number; // Number of segments to preload for DASH files
	timeout?: number; // Timeout for preload requests
}

/**
 * Type guard to check if a string is a blob URL
 * @param str - String to check
 * @returns True if string is a blob URL
 */
function isBlobUrl(str: string): boolean {
	return str.startsWith("blob:");
}

/**
 * Type guard to check if a value is an Hls instance
 */
function isHlsInstance(value: unknown): value is HlsType {
	return (
		typeof value === "object" &&
		value !== null &&
		"loadSource" in value &&
		typeof (value as HlsType)["loadSource"] === "function" &&
		"attachMedia" in value &&
		typeof (value as HlsType)["attachMedia"] === "function" &&
		"destroy" in value &&
		typeof (value as HlsType)["destroy"] === "function"
	);
}

/**
 * Type guard to check if a value is a DASH.js MediaPlayer instance
 */
export function isDashInstance(value: unknown): value is DashInstance {
	return (
		typeof value === "object" &&
		value !== null &&
		"initialize" in value &&
		typeof (value as DashInstance).initialize === "function" &&
		"reset" in value &&
		typeof (value as DashInstance).reset === "function" &&
		"updateSettings" in value &&
		typeof (value as DashInstance).updateSettings === "function"
	);
}

/**
 * Try to play a video element, handling autoplay restrictions
 * @param video
 */

export async function tryToPlayVideo(
	video: HTMLVideoElement,
	muted = false,
	timeoutMs = 5000,
): Promise<void> {
	const playPromise = new Promise<void>((resolve, reject) => {
		const onError = (e: Event) => {
			video.removeEventListener("error", onError);
			const err = (e.target as HTMLVideoElement).error;
			logger.error("Video failed to load:", err ? (err.message ?? JSON.stringify(err)) : "Unknown error");
			reject(err);
		};

		video.addEventListener("error", onError, { once: true });
		video.muted = muted;
		video.currentTime = 0;

		video
			.play()
			.then(() => {
				video.removeEventListener("error", onError);
				resolve();
			})
			.catch(async (error) => {
				video.removeEventListener("error", onError);
				logger.error("Failed to play video:", error);

				if (error instanceof DOMException && error.name === "NotAllowedError" && !video.muted) {
					logger.warn(TAG, "Autoplay blocked, retrying with muted");
					try {
						await tryToPlayVideo(video, true, timeoutMs);
						resolve();
					} catch (retryError) {
						reject(retryError);
					}
				} else {
					reject(error);
				}
			});
	});

	const timeoutPromise = new Promise<never>((_, reject) => {
		setTimeout(() => {
			reject(new Error(`Video play timeout after ${timeoutMs}ms`));
		}, timeoutMs);
	});

	return Promise.race([playPromise, timeoutPromise]);
}

const TAG = "adv:VideoPreloadManager";

const DEFAULT_PRELOAD_CONFIG: PreloadConfig = {
	timeout: 5 * 1000, // timeout
};

class VideoPreloadManager {
	/** Current active player instances (HLS, DASH) */
	private players: PlayerInstances = {};

	/** Queue of videos to be played in sequence */
	private queue: VideoQueueItem[] = [];

	/** Preloaded content for the next video in queue */
	private preloadedContents: PreloadedContents | undefined = {};

	/**
	 * Creates a new VideoPreloadManager instance
	 * @param videoElement - The HTML video element to use for playback
	 * @param config - Configuration options for dynamic loading
	 */
	constructor() {
		this.players = {};
		this.queue = [];
		this.preloadedContents = {};
	}

	/**
	 * Adds a video to the playback queue
	 * @param src - Video source URL
	 * @param type - Video format type (hls, dash, mp4)
	 */
	public addToQueue(src: string, type: VideoType): void {
		this.queue.push({ src, type });
	}

	/**
	 * Loads and optionally plays a video with the specified format
	 * @param src - Video source URL
	 * @param type - Video format type
	 * @param autoplay - Whether to start playback immediately
	 * @throws {Error} When video type is not supported or loading fails
	 */
	public async load(
		video: HTMLVideoElement,
		src: string,
		type: VideoType,
		autoplay: boolean = true,
	): Promise<void> {
		//await this.cleanup(video);

		const preloadedContent = this.preloadedContents?.[src];
		logger.debug("Preloaded content for", src);
		console.log(this.preloadedContents);

		if (preloadedContent && preloadedContent.preloaded) {
			logger.debug(TAG, `Using preloaded content for ${type} video:`, src);
			if (preloadedContent.error) {
				throw new Error(`Preloaded content has error: ${preloadedContent.cause}`);
			}

			// Use preloaded content if available
			switch (preloadedContent.type) {
				case "hls": {
					if (isSupportNativeHLS()) {
						this.players.hls = undefined;
						video.src = src;
						if (autoplay) {
							await tryToPlayVideo(video);
						}
						return;
					}

					if (isHlsInstance(preloadedContent.data)) {
						this.players.hls = preloadedContent.data;
						this.players.hls?.attachMedia(video);
						if (autoplay) {
							await tryToPlayVideo(video);
						}
						return;
					}
					break;
				}
				case "dash": {
					if (isDashInstance(preloadedContent.data)) {
						this.players.dash = preloadedContent.data;
						this.players.dash?.initialize(video, src, autoplay);
						return;
					}
					break;
				}
				case "mp4": {
					if (typeof preloadedContent.data === "string") {
						video.src = preloadedContent.data;
						if (autoplay) {
							await tryToPlayVideo(video);
						}
						return;
					}
					break;
				}
			}
		}

		switch (type) {
			case "hls": {
				console.log("@@@ Loading HLS video:", src);
				await this.loadHLS(video, src, autoplay);
				break;
			}
			case "dash": {
				console.log("@@@ Loading DASH video:", src);
				await this.loadDASH(video, src, autoplay);
				break;
			}
			case "mp4": {
				await this.loadMP4(video, src, autoplay);
				break;
			}
			default: {
				throw new Error(`Unsupported video type: ${type}`);
			}
		}
	}

	/**
	 * Preloads the next video in background without affecting current playback
	 * @param src - Video source URL to preload
	 * @param type - Video format type
	 */
	public async preloadNext(
		src: string,
		type: VideoType,
		options: PreloadConfig = DEFAULT_PRELOAD_CONFIG,
	): Promise<void> {
		switch (type) {
			case "hls":
				await this.preloadHLS(src, options);
				break;

			case "dash":
				await this.preloadDASH(src, options);
				break;

			case "mp4":
				await this.preloadMP4(src, options);
				break;

			default:
				throw new Error(`Cannot preload unsupported video type: ${type}`);
		}
	}

	/**
	 * Gets preload status for a specific source
	 * @param src - Source URL to check
	 * @returns Preload status information
	 */
	public getPreloadStatus(src: string): PreloadedContent | undefined {
		const content = this.preloadedContents?.[src];

		if (!content) {
			return undefined;
		}

		return content;
	}

	private updatePreloadedContent(src: string, content: PreloadedContent): void {
		if (!this.preloadedContents) {
			this.preloadedContents = {};
		}
		this.preloadedContents[src] = content;
	}

	/**
	 * Loads HLS video using hls.js or native support
	 * @param src - HLS manifest URL
	 * @param autoplay - Whether to start playback
	 * @throws {Error} When HLS is not supported
	 */
	private async loadHLS(video: HTMLVideoElement, src: string, autoplay: boolean = true): Promise<void> {
		if (isSupportNativeHLS()) {
			// Use native HLS support (Safari)
			video.src = src;
			if (autoplay) {
				await tryToPlayVideo(video);
			}
		} else {
			const Hls = VideoLibraryPreloaded.getHlsLibrary() as unknown as
				| typeof import("hls.js").default
				| undefined;
			if (Hls && Hls.isSupported()) {
				this.players.hls = new Hls({ autoStartLoad: autoplay });
				this.players.hls.loadSource(src);
				this.players.hls.attachMedia(video);
				if (autoplay) {
					await tryToPlayVideo(video);
				}
			} else {
				throw new Error("HLS is not supported in this browser and HLS.js could not be loaded");
			}
		}
	}

	/**
	 * Loads DASH video using dash.js
	 * @param src - DASH manifest URL
	 * @param autoplay - Whether to start playback
	 * @throws {Error} When DASH.js is not available
	 */
	private async loadDASH(video: HTMLVideoElement, src: string, autoplay: boolean): Promise<void> {
		const dashjsLib = VideoLibraryPreloaded.getDashLibrary() as DashLibrary | undefined;

		if (!dashjsLib) {
			throw new Error("DASH.js is not available and could not be loaded");
		}

		const player: DashInstance = dashjsLib.MediaPlayer().create();
		this.players.dash = player;
		this.players.dash.initialize(video, src, autoplay);
		if ("updateSettings" in player) {
			player.updateSettings({ streaming: { abr: { autoSwitchBitrate: { video: true } } } });
		}
	}

	/**
	 * Loads MP4 video by fetching and creating blob URL
	 * @param src - MP4 video URL
	 * @param autoplay - Whether to start playback
	 * @throws {Error} When fetch fails or response is not ok
	 */
	private async loadMP4(video: HTMLVideoElement, src: string, autoplay: boolean = true): Promise<void> {
		video.src = src;
		if (autoplay) {
			return tryToPlayVideo(video);
		}
	}

	/**
	 * Preloads HLS video in background
	 * @param src - HLS manifest URL
	 */
	private async preloadHLS(src: string, options: PreloadConfig = DEFAULT_PRELOAD_CONFIG): Promise<void> {
		const timeout = options.timeout || DEFAULT_PRELOAD_CONFIG.timeout || 0;
		return withTimeout(async () => {
			try {
				if (isSupportNativeHLS()) {
					const startTime = Date.now();
					const response = await fetchWithTimeout(src, {
						timeout,
					});

					if (!response.ok) {
						throw new Error(`Failed to preload MP4: ${response.status} ${response.statusText}`);
					}

					const contentLength = response.headers.get("content-length");
					const contentTypeHeader = response.headers.get("content-type");
					const contentType: string | undefined = contentTypeHeader !== null ? contentTypeHeader : undefined;

					const blob = await response.blob();
					const blobUrl = URL.createObjectURL(blob);
					const loadTime = Date.now() - startTime;

					this.updatePreloadedContent(src, {
						data: blobUrl,
						preloaded: true,
						error: false,
						type: "hls",
						src,
						timestamp: Date.now(),
						metadata: {
							loadStarted: startTime,
							loadedAt: Date.now(),
							loadTime,
							url: src,
							blobUrl,
							size: blob.size,
							contentLength: contentLength ? parseInt(contentLength, 10) : undefined,
							contentType,
						},
					});

					return;
				}

				const Hls = VideoLibraryPreloaded.getHlsLibrary() as unknown as
					| typeof import("hls.js").default
					| undefined;

				if (!Hls || !Hls.isSupported()) {
					throw new Error("HLS.js is not supported or available");
				}

				const segmentCount = options.hlsSegmentCount;

				const hls = new Hls({
					autoStartLoad: false,
					...(segmentCount && { maxBufferLength: segmentCount * 10, maxMaxBufferLength: segmentCount * 15 }),
				});

				// Set up error handling
				hls.on(Hls.Events.ERROR, (_event: Events, data: ErrorData) => {
					logger.error(TAG, "HLS preload error:", data);
					if (data.fatal) {
						console.error("Fatal HLS preload error:", data);
						hls.destroy();
						this.updatePreloadedContent(src, {
							data: undefined,
							preloaded: true,
							error: true,
							type: "hls",
							src,
							timestamp: Date.now(),
							cause: new Error(`HLS Fatal Error: ${data.type} - ${data.details}`),
						});
					}
				});

				// Set up manifest loaded event for metadata
				hls.on(Hls.Events.MANIFEST_LOADED, (_event: Events, data: ManifestLoadedData) => {
					logger.debug(TAG, `HLS manifest loaded: ${src}`, data);
					hls.startLoad(0);
					this.updatePreloadedContent(src, {
						data: hls,
						preloaded: true,
						error: false,
						type: "hls",
						src,
						timestamp: Date.now(),
						metadata: {
							loadStarted: Date.now(),
							duration: data.stats.total,
							levels: data.levels?.length || 0,
							url: data.url,
							loadedAt: Date.now(),
						},
					});
				});

				hls.loadSource(src);

				logger.debug(TAG, `Started preloading HLS: ${src}`);
			} catch (error) {
				console.error("Failed to preload HLS:", error);
				this.updatePreloadedContent(src, {
					data: undefined,
					preloaded: true,
					error: true,
					type: "hls",
					src,
					timestamp: Date.now(),
					cause: error instanceof Error ? error : new Error(String(error)),
				});
				throw error;
			}
		}, timeout);
	}

	/**
	 * Preloads DASH video in background
	 * @param src - DASH manifest URL
	 */
	private async preloadDASH(src: string, options: PreloadConfig = DEFAULT_PRELOAD_CONFIG): Promise<void> {
		const timeout = options.timeout || DEFAULT_PRELOAD_CONFIG.timeout || 0;
		return withTimeout(async () => {
			try {
				const dashjsLib = VideoLibraryPreloaded.getDashLibrary() as DashLibrary | undefined;
				const dashInitialBuffer = options.dashInitialBuffer || 10;

				if (!dashjsLib) {
					throw new Error("DASH.js is not available");
				}

				// Create a dummy video element for preloading
				const dummyVideo = document.createElement("video");
				dummyVideo.muted = true;
				dummyVideo.style.display = "none";
				dummyVideo.style.position = "absolute";
				dummyVideo.style.left = "-9999px";
				document.body.appendChild(dummyVideo);

				// Create DASH player instance
				const dash = dashjsLib.MediaPlayer().create();

				dash.updateSettings({
					streaming: {
						buffer: {
							bufferTimeAtTopQuality: dashInitialBuffer,
							bufferTimeAtTopQualityLongForm: dashInitialBuffer,
							initialBufferLevel: Math.min(dashInitialBuffer, 5),
							bufferTimeDefault: dashInitialBuffer,
							stableBufferTime: Math.min(dashInitialBuffer, 12),
							fastSwitchEnabled: false,
						},
						abr: {
							autoSwitchBitrate: {
								video: false, // Disable auto-switching during preload
								audio: false,
							},
							initialBitrate: {
								video: -1, // Let DASH.js choose the lowest bitrate
								audio: -1,
							},
						},
						lowLatencyEnabled: false,
					},
				});

				// Set up error handling
				dash.on("error", (error: unknown) => {
					console.error("DASH preload error:", error);
					if (dummyVideo.parentNode) {
						document.body.removeChild(dummyVideo);
					}
					dummyVideo.remove();
					this.updatePreloadedContent(src, {
						data: undefined,
						preloaded: true,
						error: true,
						type: "dash",
						src,
						timestamp: Date.now(),
						cause: new Error(`DASH Error: ${error instanceof Error ? error.message : String(error)}`),
					});
				});

				// Set up metadata events
				dash.on("streamInitialized", () => {
					const streamInfo = dash.getStreamsInfo();
					this.updatePreloadedContent(src, {
						data: dash,
						preloaded: true,
						error: false,
						type: "dash",
						src,
						timestamp: Date.now(),
						metadata: {
							loadStarted: Date.now(),
							url: src,
							duration: dash.duration(),
							bitrateInfoFor: dash.getBitrateInfoListFor("video")?.length || 0,
							loadedAt: Date.now(),
							streamInfo,
						},
					});
				});

				dash.initialize(dummyVideo, src, false);
				logger.debug(TAG, `Started preloading DASH: ${src}`);
			} catch (error) {
				console.error("Failed to preload DASH:", error);
				this.updatePreloadedContent(src, {
					data: undefined,
					preloaded: true,
					error: true,
					type: "dash",
					src,
					timestamp: Date.now(),
					cause: error instanceof Error ? error : new Error(String(error)),
				});
				throw error;
			}
		}, timeout);
	}

	/**
	 * Preloads MP4 video by fetching and creating blob URL
	 * @param src - MP4 video URL
	 * @throws {Error} When fetch fails
	 */
	private async preloadMP4(src: string, options: PreloadConfig = DEFAULT_PRELOAD_CONFIG): Promise<void> {
		const timeout = options.timeout || DEFAULT_PRELOAD_CONFIG.timeout || 0;
		return withTimeout(async () => {
			try {
				const startTime = Date.now();
				const bytesToPreload = options.mp4PartialBytes;
				const shouldDownloadFull = !bytesToPreload || bytesToPreload <= 0;
				if (shouldDownloadFull) {
					logger.debug(TAG, `Downloading full MP4 file: ${src}`);

					// Download the full file
					const response = await fetchWithTimeout(src, { timeout });

					if (!response.ok) {
						throw new Error(`Failed to preload MP4: ${response.status} ${response.statusText}`);
					}

					const contentLength = response.headers.get("content-length");
					const contentTypeHeader = response.headers.get("content-type");
					const contentType: string | undefined = contentTypeHeader !== null ? contentTypeHeader : undefined;

					const blob = await response.blob();
					const blobUrl = URL.createObjectURL(blob);
					const loadTime = Date.now() - startTime;

					logger.debug(TAG, `Preloaded full MP4: ${src} (${blob.size} bytes in ${loadTime}ms)`);

					this.updatePreloadedContent(src, {
						data: blobUrl,
						preloaded: true,
						error: false,
						type: "mp4",
						src,
						timestamp: Date.now(),
						metadata: {
							loadStarted: startTime,
							loadedAt: Date.now(),
							loadTime,
							url: src,
							blobUrl,
							size: blob.size,
							actualBytesLoaded: blob.size,
							totalFileSize: blob.size,
							isPartialLoad: false,
							loadPercentage: 100,
							rangeRequested: "full-file",
							rangeSupported: false,
							contentLength: contentLength ? parseInt(contentLength, 10) : undefined,
							contentRange: null,
							contentType,
						},
					});
					return;
				}

				let totalSize: number | undefined;
				try {
					const headResponse = await fetch(src, { method: "HEAD" });
					const contentLengthHeader = headResponse.headers.get("content-length");
					if (contentLengthHeader) {
						totalSize = parseInt(contentLengthHeader, 10);
						logger.debug(TAG, `MP4 total size: ${totalSize} bytes`);
					}
				} catch (error) {
					logger.warn(TAG, `Could not get file size for ${src}:`, error);
				}

				// Calculate the range to request
				const rangeEnd = Math.min(bytesToPreload - 1, (totalSize || bytesToPreload) - 1);
				const rangeHeader = `bytes=0-${rangeEnd}`;

				logger.debug(TAG, `Requesting range: ${rangeHeader} for ${src}`);

				const response = await fetchWithTimeout(src, {
					requestInit: {
						headers: {
							Range: rangeHeader,
						},
					},
					timeout,
				});

				// Check if server supports range requests
				if (response.status === 206) {
					// Partial content - range request successful
					logger.debug(TAG, `Server supports range requests for ${src}`);
				} else if (response.status === 200) {
					// Full content - server doesn't support range requests
					logger.warn(TAG, `Server doesn't support range requests for ${src}, downloading full file`);
				} else {
					throw new Error(`Failed to preload MP4: ${response.status} ${response.statusText}`);
				}

				const contentLength = response.headers.get("content-length");
				const contentRange = response.headers.get("content-range");
				const contentTypeHeader = response.headers.get("content-type");
				const contentType: string | undefined = contentTypeHeader !== null ? contentTypeHeader : undefined;

				const blob = await response.blob();
				const blobUrl = URL.createObjectURL(blob);
				const loadTime = Date.now() - startTime;

				// Parse content-range header to get actual range info
				let actualBytesLoaded = blob.size;
				let totalFileSize = totalSize;

				if (contentRange) {
					// Content-Range: bytes 0-1023999/2048000
					const rangeMatch = contentRange.match(/bytes (\d+)-(\d+)\/(\d+|\*)/);
					if (rangeMatch) {
						const [, start, end, total] = rangeMatch;
						actualBytesLoaded = parseInt(end) - parseInt(start) + 1;
						if (total !== "*") {
							totalFileSize = parseInt(total);
						}
					}
				}

				const isPartialLoad = response.status === 206;
				const loadPercentage = totalFileSize ? (actualBytesLoaded / totalFileSize) * 100 : 0;

				logger.debug(TAG, `Preloaded MP4 ${isPartialLoad ? "partially" : "fully"}: ${src}`);
				logger.debug(
					TAG,
					`Loaded: ${actualBytesLoaded} bytes (${loadPercentage.toFixed(1)}%) in ${loadTime}ms`,
				);

				this.updatePreloadedContent(src, {
					data: blobUrl,
					preloaded: true,
					error: false,
					type: "mp4",
					src,
					timestamp: Date.now(),
					metadata: {
						loadStarted: startTime,
						loadedAt: Date.now(),
						loadTime,
						url: src,
						blobUrl,
						size: blob.size,
						actualBytesLoaded,
						totalFileSize,
						isPartialLoad,
						loadPercentage,
						rangeRequested: rangeHeader,
						rangeSupported: response.status === 206,
						contentLength: contentLength ? parseInt(contentLength, 10) : undefined,
						contentRange,
						contentType,
					},
				});
			} catch (error) {
				console.error("Failed to preload MP4:", error);
				this.updatePreloadedContent(src, {
					data: undefined,
					preloaded: true,
					error: true,
					type: "mp4",
					src,
					timestamp: Date.now(),
					cause: error instanceof Error ? error : new Error(String(error)),
				});
				throw error;
			}
		}, timeout);
	}

	/**
	 * Cleans up preloaded content to free memory
	 */
	private cleanupPreloaded(): void {
		if (this.preloadedContents) {
			// Handle object type (PreloadedContents)
			if (typeof this.preloadedContents === "object" && this.preloadedContents.src) {
				const content = this.preloadedContents.src;

				if (typeof content === "string") {
					// Clean up blob URL
					if (isBlobUrl(content)) {
						URL.revokeObjectURL(content);
						console.log("🗑️ Cleaned up blob URL");
					}
				} else if (isHlsInstance(content)) {
					// Clean up HLS instance
					content.destroy();
					console.log("🗑️ Cleaned up HLS instance");
				} else if (isDashInstance(content)) {
					// Clean up DASH instance
					content.reset();
					console.log("🗑️ Cleaned up DASH instance");
				} else {
					console.warn("Unknown preloaded content type:", typeof content);
				}
			}
			this.preloadedContents = undefined;
		}
	}

	/**
	 * Cleans up all active players and resources
	 * Should be called before loading new content or destroying the manager
	 */
	public async cleanup(video?: HTMLVideoElement | undefined): Promise<void> {
		// Clean up HLS player
		if (this.players.hls) {
			this.players.hls.destroy();
			this.players.hls = undefined;
		}

		// Clean up DASH player
		if (this.players.dash) {
			this.players.dash.reset();
			this.players.dash = undefined;
		}

		// Reset video element
		video?.removeAttribute("src");
		video?.load();
	}

	/**
	 * Gets the current queue length
	 * @returns Number of videos in queue
	 */
	public getQueueLength(): number {
		return this.queue.length;
	}

	/**
	 * Clears all videos from the queue
	 */
	public clearQueue(): void {
		this.queue = [];
		this.cleanupPreloaded();
	}

	/**
	 * Destroys the manager and cleans up all resources
	 * Call this when the manager is no longer needed
	 */
	public async destroy(): Promise<void> {
		await this.cleanup();
		this.clearQueue();
	}
}

export { VideoPreloadManager, type VideoType, type VideoQueueItem, type HlsType, type DashType };
