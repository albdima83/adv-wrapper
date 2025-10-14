import { Creative, MediaFile } from "@dailymotion/vast-client";
import { PreloadConfig, VideoPreloadManager, VideoType } from "./VideoPreloadManager";
import { VASTAdAdEnriched } from "../types/vast";
import { getCreativeAndMediaFileFromAd } from "../helpers/vast";
import logger from "../helpers/logger";
import { BandwidthManager } from "./BandwithManager";
import { VideoLibraryPreloaded } from "./VideoLibraryPreloaded";
import { isSupportNativeHLS } from "../helpers/player";
import { types } from "util";

/**
 * VAST media file MIME type to VideoType mapping
 * Maps common video MIME types found in VAST ads to supported video types
 */
const VAST_MIME_TYPE_MAP: Record<string, VideoType> = {
	// HLS formats
	"application/vnd.apple.mpegurl": "hls",
	"application/x-mpegurl": "hls",
	"application/mpegurl": "hls",
	"video/m3u8": "hls",

	// DASH formats
	"application/dash+xml": "dash",
	"video/vnd.mpeg.dash.mpd": "dash",
	"application/xml+dash": "dash",

	// MP4 formats
	"video/mp4": "mp4",
	"video/mpeg4": "mp4",
	"video/mp4v-es": "mp4",
	"video/x-m4v": "mp4",

	// Other common formats that can be treated as MP4
	"video/quicktime": "mp4",
	"video/x-msvideo": "mp4", // AVI - may work in some browsers
	"video/webm": "mp4", // WebM - treat as direct video
	"video/ogg": "mp4", // OGG - treat as direct video
	"video/3gpp": "mp4", // 3GP
	"video/x-flv": "mp4", // FLV - may not work in all browsers
};

export interface AdCreativePreload {
	creative?: Creative | undefined;
	mediaFile?: MediaFile | undefined;
	preloaded?: boolean | undefined;
	dimensions?: { width: number; height: number };
	index?: number | undefined;
	fileURL?: string | undefined;
	mimeType?: string | undefined;
	error?: Error | undefined;
}

export type VideoMimeType = "video/mp4" | "application/x-mpegurl" | "application/dash+xml";

export type VideoMimeTypes = Array<VideoMimeType>;

export interface AdVideoQueuePlayerProps {
	timeout?: number | undefined;
	enablePreloading?: boolean | undefined;
	mimeTypes?: VideoMimeTypes | undefined;
}

const TAG = "adv:AdsVideoPreloadManager";

export class AdsVideoManager {
	/** Configuration options for ad playback */
	private options: AdVideoQueuePlayerProps;
	/** Create a video preload manager */
	private videoPreloadManger: VideoPreloadManager;
	/** Manage bandwidth for video ads */
	private bandwidthManager: BandwidthManager;
	/** Queue cache ads preloaded */
	private adsPreloaded: Map<string, AdCreativePreload> = new Map();

	constructor(
		options: AdVideoQueuePlayerProps = {
			timeout: 8000,
			enablePreloading: true,
			mimeTypes: ["video/mp4", "application/x-mpegurl"],
		},
	) {
		this.options = options;
		this.bandwidthManager = new BandwidthManager();
		this.videoPreloadManger = new VideoPreloadManager();
		console.log("@@@@@@@@@@@@ AdsVideoManager constructor");
		this.bandwidthManager.startContinuousMonitoring();
	}

	public updateConfig(options: Partial<AdVideoQueuePlayerProps>) {
		this.options = { ...this.options, ...options };
	}

	public async playAd(
		ad: VASTAdAdEnriched,
		video: HTMLVideoElement,
		dimensions?: { width: number; height: number },
	) {
		const preloadedContent = this.adsPreloaded.get(ad.uuid);
		if (preloadedContent && preloadedContent.preloaded) {
			logger.debug(TAG, `Using preloaded content for ad id=${ad.id} title="${ad.title}"`);

			if (preloadedContent.error) {
				logger.error(
					TAG,
					`Error in preloaded content for ad id=${ad.id} title="${ad.title}":`,
					preloadedContent.error,
				);
				throw preloadedContent.error;
			}

			if (
				preloadedContent.mediaFile &&
				preloadedContent.creative &&
				preloadedContent.fileURL &&
				preloadedContent.mimeType
			) {
				const { fileURL, mimeType } = preloadedContent;
				const videoType = VAST_MIME_TYPE_MAP[(mimeType || "video/mp4").toLowerCase()] || "mp4";
				try {
					await this.videoPreloadManger.load(video, fileURL, videoType);
					return;
				} catch (e) {
					logger.error(TAG, `Error preloading video for ad id=${ad.id} title="${ad.title}":`, e);
					throw e;
				}
			}
			throw new Error(`Preloaded content is missing loadable media file or creative.`);
		}
		const maxBandwidth = this.bandwidthManager.getAverage();
		const streamingSupport = {
			hls: isSupportNativeHLS() || VideoLibraryPreloaded.getHlsLibrary() !== undefined,
			dash: VideoLibraryPreloaded.getDashLibrary() !== undefined,
		};
		logger.debug(TAG, `Streaming support: HLS=${streamingSupport.hls}, DASH=${streamingSupport.dash}`);
		logger.debug(TAG, `PlayAd maxBandwidth [${maxBandwidth} kbps]`);

		const { creative = undefined, mediaFiles = undefined } = getCreativeAndMediaFileFromAd(ad, {
			dimensions,
			maxBandwidth,
			mimeTypesSupported: this.options.mimeTypes || undefined,
			streamingSupport,
		});

		console.log(creative);
		console.log(mediaFiles);

		if (!creative || !mediaFiles || mediaFiles.length === 0) {
			return new Error("No valid creative or media file found in the ad.");
		}
		logger.debug(TAG, `Found ${mediaFiles.length} media files in the ad creative.`);
		console.log(mediaFiles);

		for (const mediaFile of mediaFiles) {
			if (!mediaFile.fileURL) {
				continue;
			}
			try {
				logger.debug(TAG, `===== PLAYING AD =====`);
				logger.debug(TAG, `Playing ad id=${ad.id} title="${ad.title}"`);
				logger.debug(TAG, `Creative id: ${creative.id}, type: ${creative.type}`);
				logger.debug(TAG, `Media file URL: ${mediaFile.fileURL}`);
				logger.debug(TAG, `Media file MIME type: ${mediaFile.mimeType}`);
				logger.debug(TAG, `Media file bitrate: ${mediaFile.bitrate}`);
				logger.debug(TAG, `Media file size: ${mediaFile.width}x${mediaFile.height}`);
				logger.debug(TAG, `Media file codec: ${mediaFile.codec}`);

				const { fileURL, mimeType } = mediaFile;
				const videoType = VAST_MIME_TYPE_MAP[(mimeType || "video/mp4").toLowerCase()] || "mp4";
				await this.videoPreloadManger.load(video, fileURL, videoType);
				return;
			} catch (e) {
				logger.error(TAG, `Error playing ad id=${ad.id} title="${ad.title}":`, e);
			}
		}
		throw new Error("No playable media file found in the ad.");
	}

	public async preloadAds(
		ads: VASTAdAdEnriched[],
		dimensions?: { width: number; height: number },
		options?: PreloadConfig | undefined,
	): Promise<Array<void | Error>> {
		const maxBandwidth = this.bandwidthManager.getAverage();
		const streamingSupport = {
			hls: isSupportNativeHLS() || VideoLibraryPreloaded.getHlsLibrary() !== undefined,
			dash: VideoLibraryPreloaded.getDashLibrary() !== undefined,
		};
		logger.debug(TAG, `Streaming support: HLS=${streamingSupport.hls}, DASH=${streamingSupport.dash}`);
		logger.debug(TAG, `Preloading maxBandwidth [${maxBandwidth} kbps]`);
		let contentPreloaded = false;
		for (let i = 0; i < ads.length; i++) {
			const ad = ads[i];
			contentPreloaded = false;
			const { creative = undefined, mediaFiles = undefined } = getCreativeAndMediaFileFromAd(ad, {
				dimensions,
				maxBandwidth,
				mimeTypesSupported: this.options.mimeTypes || undefined,
				streamingSupport,
			});

			if (!creative || !mediaFiles || mediaFiles.length === 0) {
				logger.debug(TAG, `Skipping ad at index ${i} due to missing creative or media file.`);
				this.adsPreloaded.set(ad.uuid, {
					error: new Error("No playable creative or media file found in the ad."),
					preloaded: true,
					dimensions,
					index: i,
				});
				continue;
			}
			for (const mediaFile of mediaFiles) {
				if (!mediaFile.fileURL) {
					continue;
				}
				try {
					const { fileURL, mimeType } = mediaFile;
					const videoType = VAST_MIME_TYPE_MAP[(mimeType || "video/mp4").toLowerCase()] || "mp4";
					logger.debug(TAG, `===== PRELOADING AD =====`);
					logger.debug(TAG, `Playing ad id=${ad.id} title="${ad.title}"`);
					logger.debug(TAG, `Creative id: ${creative.id}, type: ${creative.type}`);
					logger.debug(TAG, `Video type: ${videoType}`);
					logger.debug(TAG, `Media file URL: ${fileURL}`);
					logger.debug(TAG, `Media file MIME type: ${mediaFile.mimeType}`);
					logger.debug(TAG, `Media file bitrate: ${mediaFile.bitrate}`);
					logger.debug(TAG, `Media file size: ${mediaFile.width}x${mediaFile.height}`);
					logger.debug(TAG, `Media file codec: ${mediaFile.codec}`);
					await this.videoPreloadManger.preloadNext(fileURL, videoType, options);
					this.adsPreloaded.set(ad.uuid, {
						creative,
						mediaFile,
						preloaded: true,
						dimensions,
						index: i,
						fileURL,
						mimeType,
					});
					contentPreloaded = true;
					logger.debug(TAG, `Preloaded ad id=${ad.id} title="${ad.title}" successfully.`);
					break;
				} catch (e) {
					logger.error(TAG, `Error playing ad id=${ad.id} title="${ad.title}":`, e);
				}
			}
			if (!contentPreloaded) {
				this.adsPreloaded.set(ad.uuid, {
					creative,
					error: new Error("No playable media file found in the ad."),
					preloaded: true,
					dimensions,
					index: i,
				});
			}
		}
		throw new Error("No playable media file found in the ad.");
	}

	public destroy() {
		this.videoPreloadManger.destroy();
	}
}
