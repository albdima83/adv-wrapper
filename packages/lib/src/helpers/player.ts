import type Hls from "hls.js";
import { loadScript } from "./script";

export const LIST_HLS_MIME_TYPES = ["application/x-mpegurl", "application/vnd.apple.mpegurl"];

export const LIST_DASH_MIME_TYPES = [
	"application/dash+xml",
	"video/vnd.mpeg.dash.mpd",
	"application/xml+dash",
];

export const ERROR_MESSAGE_FROM_CODE: Record<number, string> = {
	[MediaError.MEDIA_ERR_ABORTED]: "Media playback aborted",
	[MediaError.MEDIA_ERR_NETWORK]: "Network error occurred while fetching media",
	[MediaError.MEDIA_ERR_DECODE]: "Media decoding error",
	[MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED]: "Media source not supported",
};

export const ADS_VIDEO_EVENTS: Array<keyof HTMLMediaElementEventMap> = [
	"play",
	"playing",
	"pause",
	"ended",
	"waiting",
	"stalled",
	"canplay",
	"playing",
	"seeking",
	"seeked",
	"timeupdate",
	"durationchange",
	"loadeddata",
	"loadstart",
	"loadedmetadata",
	"suspend",
	"abort",
];

/**
 * Check if the HLS.js library is loaded
 * @returns
 */
export function hasHLSLibrary(): boolean {
	return "Hls" in window && typeof window.Hls !== "undefined";
}

/**
 * Load the HLS.js library dynamically if not already loaded
 * @returns Promise that resolves to the Hls object when the HLS.js library is loaded
 */
export function hlsPromise(
	timeoutMs = 3000,
	cdnUrl = "https://cdn.jsdelivr.net/npm/hls.js@latest/dist/hls.min.js",
): Promise<typeof import("hls.js").default | undefined | undefined> {
	return new Promise((resolve, reject) => {
		if (hasHLSLibrary()) {
			return resolve(window.Hls);
		}
		return loadScript(cdnUrl, timeoutMs)
			.then(() => {
				return resolve(window.Hls);
			})
			.catch(reject);
	});
}

/**
 * Check if the hls library is supported
 * @returns
 */
export function isSupportHLSLibrary(): boolean {
	return hasHLSLibrary() && !!window.Hls && window.Hls?.isSupported();
}

/**
 * Check if the browser supports Video format
 * @param mimeTypes
 * @returns
 */
export function isSupportedNativeVideoFormat(types: string | Array<string>): boolean {
	try {
		const video = document.createElement("video");
		const typeArray = Array.isArray(types) ? types : [types];
		const canPlay = typeArray.some((type) => {
			const canPlayType = video.canPlayType(type);
			return canPlayType === "probably" || canPlayType === "maybe";
		});
		video.remove();
		return canPlay;
	} catch {
		return false;
	}
}

/**
 * Utility functions for check if hls native supported
 * @returns true if HLS is natively supported, false otherwise
 */
export function isSupportNativeHLS() {
	return isSupportedNativeVideoFormat(LIST_HLS_MIME_TYPES);
}

/**
 * Get error description from error code
 * @param code
 * @returns
 */
export function getVideoErrorDescriptionFromCode(code: number): string {
	const messageError = ERROR_MESSAGE_FROM_CODE[code] || "Video playback error unknown occurred";
	return messageError;
}

/**
 * Preload html video element (native format supported)
 * @param video
 * @param timeout
 * @returns
 */
export function preloadHTMLElementVideo(
	video: HTMLVideoElement,
	src: string,
	timeout: number = 8000,
): Promise<void> {
	return Promise.race([
		new Promise<void>((resolve, reject) => {
			const onCanPlay = () => {
				cleanup();
				resolve();
			};
			const onError = () => {
				cleanup();
				const errorMessage = getVideoErrorDescriptionFromCode(video.error?.code || -1);
				reject(new Error(errorMessage));
			};
			const cleanup = () => {
				video.removeEventListener("canplaythrough", onCanPlay);
				video.removeEventListener("error", onError);
			};

			video.addEventListener("canplay", onCanPlay);
			video.addEventListener("error", onError);
			video.preload = "auto";
			video.src = src;
			video.load();
		}),

		new Promise<void>((_, reject) => setTimeout(() => reject(new Error("Video preload timed out")), timeout)),
	]);
}

/**
 * Preload html video element (native format supported)
 * @param video
 * @param timeout
 * @returns
 */
export function preloadHlsLibVideo(
	video: HTMLVideoElement,
	src: string,
	hlsInstance: Hls,
	timeout: number = 8000,
): Promise<void> {
	if (!hlsInstance) {
		throw Error("Hls not loaded");
	}
	return Promise.race([
		new Promise<void>((resolve, reject) => {
			const Hls = window.Hls;
			if (!Hls) {
				return reject(new Error("Hls not loaded"));
			}

			const cleanup = () => {
				hlsInstance.off(Hls.Events.MANIFEST_PARSED, onManifestParsed);
				hlsInstance.off(Hls.Events.ERROR, onError);
			};

			const onManifestParsed = () => {
				cleanup();
				resolve();
			};
			const onError = (_event: string, data: unknown) => {
				cleanup();
				reject(new Error(`HLS preload error: ${(data as { type?: string }).type || "unknown"}`));
			};
			hlsInstance.on(Hls.Events.MANIFEST_PARSED, onManifestParsed);
			hlsInstance.on(Hls.Events.ERROR, onError);
			hlsInstance.loadSource(src);
			hlsInstance.attachMedia(video);
		}),
		new Promise<void>((_, reject) => setTimeout(() => reject(new Error("Video preload timed out")), timeout)),
	]);
}

/**
 * Utility to preload Video
 * @param video @type {HTMLVideoElement}
 * @returns
 */
export function preloadVideo(
	video: HTMLVideoElement,
	src: string,
	timeout: number = 8000,
	hlsInstance?: Hls,
): Promise<void> {
	video.preload = "auto";
	video.muted = true;
	video.playsInline = false;
	video.autoplay = false;
	if (hlsInstance) {
		return preloadHlsLibVideo(video, src, hlsInstance, timeout);
	}

	return preloadHTMLElementVideo(video, src, timeout);
}
