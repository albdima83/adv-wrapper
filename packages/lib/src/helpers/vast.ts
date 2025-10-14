import { Ad, Creative, CreativeLinear, Extension, Icon, MediaFile } from "@dailymotion/vast-client";
import { VASTAdAdEnriched } from "@lib/types/vast";
import { isSupportedNativeVideoFormat, LIST_DASH_MIME_TYPES, LIST_HLS_MIME_TYPES } from "./player";

export interface IABExtension {
	iconUrl?: string;
	clickThroughUrl?: string;
}

export const VAST_ERROR_CODES: Record<number, string> = {
	100: "XML parsing error.",
	101: "VAST schema validation error.",
	102: "VAST version of response not supported.",
	200: "Trafficking error. Media player received an Ad type that it was not expecting and/or cannot play.",
	201: "Media player expecting different linearity.",
	202: "Media player expecting different duration.",
	203: "Media player expecting different size.",
	204: "Ad category was required but not provided.",
	205: "Inline Category violates Wrapper BlockedAdCategories (refer 3.19.2).",
	206: "Ad Break shortened. Ad was not served.",
	300: "General Wrapper error.",
	301: "Timeout of VAST URI provided in Wrapper element, or of VAST URI provided in a subsequent Wrapper element. (URI was either unavailable or reached a timeout as defined by the media player.)",
	302: "Wrapper limit reached, as defined by the media player. Too many Wrapper responses have been received with no InLine response.",
	303: "No VAST response after one or more Wrappers.",
	304: "InLine response returned ad unit that failed to result in ad display within defined time limit.",
	400: "General Linear error. Media player is unable to display the Linear Ad.",
	401: "File not found. Unable to find Linear/MediaFile from URI.",
	402: "Timeout of MediaFile URI.",
	403: "Couldn’t find MediaFile that is supported by this media player, based on the attributes of the MediaFile element.",
	405: "Problem displaying MediaFile. Media player found a MediaFile with supported type but couldn’t display it. MediaFile may include: unsupported codecs, different MIME type than MediaFile@type, unsupported delivery method, etc.",
	406: "Mezzanine was required but not provided. Ad not served.",
	407: "Mezzanine is in the process of being downloaded for the first time. Download may take several hours. Ad will not be served until mezzanine is downloaded and transcoded.",
	408: "Conditional ad rejected. (deprecated along with conditionalAd)",
	409: "Interactive unit in the InteractiveCreativeFile node was not executed.",
	410: "Verification unit in the Verification node was not executed.",
	411: "Mezzanine was provided as required, but file did not meet required specification. Ad not served.",
	500: "General NonLinearAds error.",
	501: "Unable to display NonLinearAd because creative dimensions do not align with creative display area (i.e. creative dimension too large).",
	502: "Unable to fetch NonLinearAds/NonLinear resource.",
	503: "Couldn’t find NonLinear resource with supported type.",
	600: "General CompanionAds error.",
	601: "Unable to display Companion because creative dimensions do not fit within Companion display area (i.e., no available space).",
	602: "Unable to display required Companion.",
	603: "Unable to fetch CompanionAds/Companion resource.",
	604: "Couldn’t find Companion resource with supported type.",
	900: "Undefined Error.",
	901: "General VPAID error.",
	902: "General InteractiveCreativeFile error code",
};

/**
 * Converts the extensions of a VAST ad into a VastVariation object.
 * @param data - The extensions data from the VAST ad.
 * @returns A VastVariation object containing tracking URLs or undefined if no tracking URLs are found.
 */
export function extractTrackingUrls(extensions: Extension[] | undefined): Record<string, string> | undefined {
	if (!extensions || !Array.isArray(extensions)) {
		return undefined;
	}
	let trackingEvents: Record<string, string> = {};
	for (const node of extensions) {
		if (node.name !== "Extension") {
			continue;
		}
		const findTrackingUrl = (children: Extension[]): Record<string, string> | undefined => {
			for (const child of children) {
				const event = child.attributes?.type;
				if (child.name === "Tracking" && event && child.value) {
					return { [event]: child.value as unknown as string };
				}
				const deeper = findTrackingUrl(child.children || []);
				if (deeper) return deeper;
			}
			return undefined;
		};
		const trackMap = node.children ? findTrackingUrl(node.children) : undefined;
		if (trackMap) {
			trackingEvents = { ...trackingEvents, ...trackMap };
		}
	}

	return trackingEvents;
}

export function isPodAd(ad: Ad): boolean {
	return "sequence" in ad && !!ad.sequence && ad.sequence > 0;
}

/**
 * Get slots for VAST ad
 * @param ad - The VAST ad to extract slots from.
 * @returns An object containing ad pods and standalone ads.
 */
export function getSlotFromAds(
	ads: Array<Ad>,
): { podAds?: Array<Ad>; standaloneAds?: Array<Ad> } | undefined {
	const podAds = ads.filter((ad) => isPodAd(ad)).sort((a, b) => a.sequence! - b.sequence!);
	const standaloneAds = ads.filter((ad) => !isPodAd(ad));
	return {
		podAds,
		standaloneAds,
	};
}

/**
 * Get Creative from VAST Ad
 * A playable ad must have at least one linear creative with a media file with a valid URL and a supported MIME type.
 * @param ad
 * @returns
 */
export function getLinearCreativeFromAd(ad: Ad): CreativeLinear | undefined {
	const creatives = ad.creatives;
	if (creatives && creatives.length > 0) {
		for (const creative of creatives) {
			if (
				isLinearCreative(creative) &&
				typeof creative.duration === "number" &&
				creative.duration > 0 &&
				creative.mediaFiles &&
				creative.mediaFiles.length > 0
			) {
				return creative;
			}
		}
	}
	return undefined;
}

/**
 * Get all creativities from a VAST ad.
 * This function filters the creatives to return only those that are linear and have a media file with
 * @param ad
 * @returns creatives that are linear and have a media file with a valid URL and a supported MIME type.
 */
export function getLinearCreativitiesFromAd(
	ad: Ad,
	mimeTypesSupported: Array<string> = ["video/mp4"],
): Array<CreativeLinear> {
	const creatives = [];
	const adCreatives = ad.creatives;
	if (adCreatives && adCreatives.length > 0) {
		for (const creative of adCreatives) {
			if (isLinearCreative(creative)) {
				const linearCreative = creative;
				const mediaFiles = linearCreative.mediaFiles;
				if (mediaFiles && mediaFiles.length > 0) {
					for (const mediaFile of mediaFiles) {
						const mimeType = mediaFile.mimeType;
						if (mimeType && mimeTypesSupported.includes(mimeType.toLowerCase()) && mediaFile.fileURL) {
							creatives.push(creative);
							break;
						}
					}
				}
			}
		}
	}
	return creatives;
}

export function isLinearCreative(creative: Creative): creative is CreativeLinear {
	return creative && creative.type === "linear";
}

/**
 * Function to get the media URL from a VAST creative.
 * This function checks the media files of the creative and returns the first one that matches the
 * supported MIME types. If no media file matches, it returns undefined.
 * @param creative
 * @param mimeTypesSupported
 * @returns
 */
export function getMediaFileFromCreative({
	creative,
	mimeTypesSupported = ["application/x-mpegurl", "video/mp4"],
	dimensions,
	maxBandwidth = undefined,
	streamingSupport = { hls: false, dash: false },
}: {
	creative: Creative;
	mimeTypesSupported?: Array<string>;
	dimensions?: { width: number; height: number };
	maxBandwidth?: number; // in kbps
	streamingSupport?: { hls?: boolean; dash?: boolean };
}): MediaFile[] | undefined {
	if (!isLinearCreative(creative) || !creative.mediaFiles?.length) {
		return undefined;
	}

	const mediaList = creative.mediaFiles;

	// Helper functions
	const aspectRatio = (media: MediaFile): number =>
		media.width && media.height ? media.width / media.height : 0;

	const targetAspectRatio =
		dimensions?.width && dimensions?.height ? dimensions.width / dimensions.height : undefined;

	const getDimensionScore = (media: MediaFile): number => {
		if (!dimensions || !media.width || !media.height) return 0;

		// Calculate how close the media dimensions are to target dimensions
		const widthDiff = Math.abs(media.width - dimensions.width) / dimensions.width;
		const heightDiff = Math.abs(media.height - dimensions.height) / dimensions.height;
		const aspectDiff = targetAspectRatio
			? Math.abs(aspectRatio(media) - targetAspectRatio) / targetAspectRatio
			: 0;

		// Lower score is better (closer to target)
		return (widthDiff + heightDiff + aspectDiff) / 3;
	};

	const streamingFiles: MediaFile[] = [];
	const progressiveFiles: MediaFile[] = [];

	for (const media of mediaList) {
		if (!media.mimeType || !media.fileURL) continue;

		const mimeType = media.mimeType.toLowerCase();
		const delivery = media.deliveryType ? media.deliveryType.toLowerCase() : "progressive";
		if (!mimeTypesSupported.includes(mimeType)) {
			continue;
		}
		if (delivery === "streaming") {
			if (LIST_HLS_MIME_TYPES.includes(mimeType) && streamingSupport.hls) {
				streamingFiles.push(media);
			} else if (LIST_DASH_MIME_TYPES.includes(mimeType) && streamingSupport.dash) {
				streamingFiles.push(media);
			}
		} else {
			// Check dimension constraints (if specified)
			if (dimensions) {
				if (media.width && media.height) {
					const scaleX = media.width / dimensions.width;
					const scaleY = media.height / dimensions.height;
					if (scaleX > 2 || scaleY > 2) {
						continue;
					}
				}
			}
			progressiveFiles.push(media);
		}
	}

	console.log(streamingFiles);
	const allValidFiles = [...streamingFiles, ...progressiveFiles];

	if (allValidFiles.length === 0) {
		return undefined;
	}

	const sortedFiles = allValidFiles.sort((a, b) => {
		// 1. Prioritize streaming files over progressive
		const aIsStreaming = streamingFiles.includes(a) ? 1 : 0;
		const bIsStreaming = streamingFiles.includes(b) ? 1 : 0;
		if (aIsStreaming !== bIsStreaming) {
			return bIsStreaming - aIsStreaming;
		}

		// 2. Apply bandwidth filtering and scoring
		if (maxBandwidth !== undefined && !isNaN(maxBandwidth)) {
			const aBandwidth = a.bitrate || 0;
			const bBandwidth = b.bitrate || 0;
			const bandwidth = Math.max(maxBandwidth, 0);

			if (bandwidth === 0) {
				if (aBandwidth > 0 !== bBandwidth > 0) {
					return aBandwidth > 0 ? -1 : 1;
				}
				if (aBandwidth > 0 && bBandwidth > 0) {
					return aBandwidth - bBandwidth; // Lower bitrate first
				}
			} else {
				// Filter out files that exceed maxBandwidth (if bitrate is specified)
				const aExceedsBandwidth = aBandwidth > 0 && aBandwidth > bandwidth;
				const bExceedsBandwidth = bBandwidth > 0 && bBandwidth > bandwidth;

				// Prefer files that don't exceed bandwidth limit
				if (aExceedsBandwidth !== bExceedsBandwidth) {
					return aExceedsBandwidth ? 1 : -1;
				}

				// If both are within limits (or both don't have bitrate info), prefer closest to maxBandwidth
				if (!aExceedsBandwidth && !bExceedsBandwidth && aBandwidth > 0 && bBandwidth > 0) {
					const aBandwidthDiff = Math.abs(bandwidth - aBandwidth);
					const bBandwidthDiff = Math.abs(bandwidth - bBandwidth);
					const bandwidthDiffThreshold = bandwidth * 0.1; // 10% threshold

					if (Math.abs(aBandwidthDiff - bBandwidthDiff) > bandwidthDiffThreshold) {
						return aBandwidthDiff - bBandwidthDiff;
					}
				}
			}
		}

		// 3. Apply dimension scoring
		if (dimensions) {
			const aDimensionScore = getDimensionScore(a);
			const bDimensionScore = getDimensionScore(b);
			const dimensionDiff = aDimensionScore - bDimensionScore;
			if (Math.abs(dimensionDiff) > 0.1) {
				// Significant difference
				return dimensionDiff;
			}
		}

		// 4. Final fallback: prefer higher bitrate if available
		const aBitrate = a.bitrate || 0;
		const bBitrate = b.bitrate || 0;
		if (aBitrate !== bBitrate) {
			return bBitrate - aBitrate; // Higher bitrate first
		}

		return 0;
	});

	const maxResults = Math.min(2, sortedFiles.length);
	console.log("Sorted media files:", sortedFiles);
	return sortedFiles.slice(0, maxResults);
}
/**
 *  get
 * @param param0
 * @param
 * @param creative
 */
export function getCreativeAndMediaFileFromAd(
	ad: VASTAdAdEnriched,
	{
		mimeTypesSupported = ["application/x-mpegurl", "video/mp4"],
		dimensions,
		maxBandwidth,
		streamingSupport,
	}: {
		mimeTypesSupported?: Array<string>;
		dimensions?: { width: number; height: number };
		maxBandwidth?: number; // in kbps
		streamingSupport?: { hls?: boolean; dash?: boolean };
	},
): { creative?: CreativeLinear; mediaFiles?: MediaFile[] } {
	const creative = getLinearCreativeFromAd(ad);
	if (!creative) {
		return { creative: undefined, mediaFiles: undefined };
	}

	const mediaFiles = getMediaFileFromCreative({
		creative,
		dimensions,
		mimeTypesSupported,
		maxBandwidth,
		streamingSupport,
	});

	return { creative, mediaFiles };
}

/**
 * Function to get the media URL from a VAST creative.
 * This function checks the media files of the creative and returns the first one that matches the
 * supported MIME types. If no media file matches, it returns undefined.
 * @param creative
 * @param mimeTypesSupported
 * @returns
 */
export function getVASTAdEnriched(ad: Ad, adsSlotStandalone: Array<Ad> | undefined): VASTAdAdEnriched {
	return {
		...ad,
		uuid:
			(crypto && typeof crypto.randomUUID === "function" && crypto.randomUUID()) ||
			Math.random().toString(36).substring(2, 15),
		adsSlotStandalone,
	};
}

/**
 * Check id Ad Vast supports specific attribute
 * @param vastAd
 * @param name
 * @returns
 */
export function hasExtension(vastAd: VASTAdAdEnriched | Ad, name: string): Extension | undefined {
	const extensions = vastAd.extensions || [];
	for (const extension of extensions) {
		for (const [key, value] of Object.entries(extension.attributes || {})) {
			if (key === "type" && value?.toLowerCase() === name.toLowerCase()) {
				return extension;
			}
		}
	}
	return undefined;
}

/**
 * Check if Ad has waterfall attribute and manage fallback_index
 * @param vastAd
 * @returns
 */
export function hasWaterfall(vastAd: VASTAdAdEnriched | Ad): boolean {
	const attributes = hasExtension(vastAd, "waterfall")?.attributes;
	const fallbackIndex = attributes?.fallback_index;
	return !!attributes && Number(fallbackIndex) > 0;
}

/**
 * Get IABExtensions
 * @param ad
 * @returns
 */
export function getIABExtension(ad: VASTAdAdEnriched): IABExtension | undefined {
	const extension = hasExtension(ad, "companion_about_this_ad");
	if (extension?.children?.length) {
		const iconChild = extension.children.find((c) => c.name === "Icon");
		if (iconChild?.children?.length) {
			const staticRes = iconChild.children.find((c) => c.name === "StaticResource");
			const iconUrl = staticRes?.value?.trim();

			const iconClicks = iconChild.children.find((c) => c.name === "IconClicks");
			const clickThrough = iconClicks?.children?.find((c) => c.name === "IconClickThrough");
			const clickThroughUrl = clickThrough?.value?.trim();

			if (iconUrl || clickThroughUrl) {
				return { iconUrl, clickThroughUrl };
			}
		}
	}
	if (ad.creatives && ad.creatives.length > 0) {
		for (const creative of ad.creatives) {
			if ("icons" in creative && creative.icons.length > 0) {
				const icon: Icon = creative.icons[0];
				const iconUrl = icon.staticResource?.trim();
				const clickThroughUrl = icon.iconClickThroughURLTemplate?.url?.trim();
				if (iconUrl || clickThroughUrl) {
					return { iconUrl, clickThroughUrl };
				}
			}
		}
	}
	return undefined;
}
