import { EventEmitter } from "../../helpers/eventEmitter";
import logger from "../../helpers/logger";
import { preloadVideo } from "../../helpers/player";
import { getTimeOffset } from "../../helpers/time";
import { AdDisplayContainer } from "./AdDisplayContainer";
import { AdEvent } from "./AdEvent";
import { AdsRequest } from "./AdsRequest";

import { Ad, Creative, VASTClient, VastResponse, VASTTracker } from "@dailymotion/vast-client";
import VMAP, { AdBreak } from "@dailymotion/vmap";
import { VASTAdAdEnriched } from "@lib/types/vast";
import { fetchWithTimeout } from "../../helpers/request";
import {
	getLinearCreativeFromAd,
	getSlotFromAds,
	getVASTAdEnriched,
	hasWaterfall,
	isLinearCreative,
} from "../../helpers/vast";
import { Ad as GoogleImaAd } from "./Ad";

const ADS_VIDEO_EVENTS: Array<keyof HTMLMediaElementEventMap> = [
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

/** Threadshould to request new vast xml in milleseconds */
const CUE_THREAD_SHOULD_REQUEST_MS = 500;

/** Default timeout for loading video in milliseconds */
const DEFAULT_LOAD_VIDEO_TIMEOUT = 8000;

const TAG = "ima:AdsManager";
export class AdsManager implements google.ima.AdsManager {
	private adsRequest: AdsRequest;
	private adDisplayContainer: AdDisplayContainer;
	private adsRenderingSettings: google.ima.AdsRenderingSettings | undefined = undefined;
	private vastTracker: VASTTracker | null;
	private content: object | null;
	private eventEmitter: EventEmitter;
	private cuePoints: Array<number>;
	private cueMapPoints: Record<number, Array<AdBreak>>;
	private started: boolean = false;
	private nextAds: Array<VASTAdAdEnriched> = [];
	private totalAds = 0;
	private totalTimeAds = 0;
	private currentPodIndex = 0; // 0 = PREROLL, -1 = POSTROLL, 1 = MIDROLL
	private currentPodTimeOffset = 0;
	private canBeAdSkippable = false;
	private currentAdVast: VASTAdAdEnriched | undefined = undefined;
	private currentExtensionsTrackingUrls: Record<string, string> | undefined = undefined;
	private currentAd: GoogleImaAd | undefined = undefined;
	private currentCreative: Creative | undefined = undefined;
	private queueCreatives: Array<Creative> = [];
	private processingAdv = false;
	private timerUpdateContentTime: ReturnType<typeof setTimeout> | undefined = undefined;
	private adRemainingTime: number = -1;
	private adDuration: number = -1;

	private quartilesFired = {
		impression: false,
		start: false,
		firstQuartile: false,
		midpoint: false,
		thirdQuartile: false,
		complete: false,
	};

	constructor(adsRequest: AdsRequest, adDisplayContainer: AdDisplayContainer) {
		this.vastTracker = null;
		this.content = null;
		this.adsRequest = adsRequest;
		this.adDisplayContainer = adDisplayContainer;
		this.eventEmitter = new EventEmitter();
		this.cuePoints = [];
		this.cueMapPoints = {};
		this.adsRenderingSettings = undefined;
		this.started = false;
		this.processingAdv = false;
		this.canBeAdSkippable = false;
		this.adRemainingTime = -1;
		this.adDuration = -1;
		this.fetchVmap = this.fetchVmap.bind(this);
		this.attachContentMediaEventListeners = this.attachContentMediaEventListeners.bind(this);
		this.detachContentMediaEventListeners = this.detachContentMediaEventListeners.bind(this);
		this.handleContentTimeUpdate = this.handleContentTimeUpdate.bind(this);
		this.adsVideoEventsListener = this.adsVideoEventsListener.bind(this);
		this.adsVideoErrorListener = this.adsVideoErrorListener.bind(this);
	}

	public collapse(): void {
		throw new Error("Method not implemented.");
	}
	public configureAdsManager(
		content: object,
		adsRenderingSettings?: google.ima.AdsRenderingSettings | null,
	): void {
		this.content = content;
		this.adsRenderingSettings = adsRenderingSettings || undefined;
	}

	public destroy(): void {
		logger.debug(TAG, "destroy");

		// Stop timers
		this.clearTimerUpdateContentTime();

		// Remove media listeners
		this.removeVideoListeners();
		this.detachContentMediaEventListeners();

		// Destroy display container (clears video, spinner, container, style)
		this.adDisplayContainer.destroy();

		// Clear event emitter listeners
		this.eventEmitter.clearAllEventListeners();
		// Drop strong references for GC
		this.vastTracker = null;
		this.currentAdVast = undefined;
		this.currentAd = undefined;
		this.currentCreative = undefined;
		this.currentExtensionsTrackingUrls = undefined;
		this.queueCreatives = [];
		this.nextAds = [];

		// Reset state
		this.content = null;
		this.adsRenderingSettings = undefined;
		this.started = false;
		this.processingAdv = false;
		this.canBeAdSkippable = false;
		this.adRemainingTime = -1;
		this.adDuration = -1;
	}

	public discardAdBreak(): void {}
	public expand(): void {}
	public focus(): void {}
	public getAdSkippableState(): boolean {
		return this.canBeAdSkippable;
	}
	public getCuePoints(): number[] {
		return this.cuePoints;
	}
	public getRemainingTime(): number {
		const creative = this.currentCreative;
		if (!creative) {
			return -1;
		}
		return this.adRemainingTime;
	}
	public getVolume(): number {
		return this.adDisplayContainer.getVideoAdsElement()?.volume || -1;
	}
	public init(
		width: number,
		height: number,
		viewMode: "Fullscreen" | "Normal" | "Thumbnail" | "PictureInPicture",
		videoElement?: HTMLVideoElement | null,
	): void {}

	public isCustomClickTrackingUsed(): boolean {
		throw new Error("Method not implemented.");
	}
	public isCustomPlaybackUsed(): boolean {
		throw new Error("Method not implemented.");
	}
	public pause(): void {}
	public resize(
		width: number,
		height: number,
		viewMode: "Fullscreen" | "Normal" | "Thumbnail" | "PictureInPicture",
	): void {}
	public resume(): void {}
	public setVolume(volume: number): void {
		const videoAdsElement = this.adDisplayContainer.getVideoAdsElement();
		if (!videoAdsElement) {
			return;
		}
		videoAdsElement.volume = volume;
	}
	public skip(): void {
		const videoAdsElement = this.adDisplayContainer.getVideoAdsElement();
		if (!this.currentCreative || (this.currentCreative && !isLinearCreative(this.currentCreative))) {
			return;
		}
		const skipDelay = "skipDelay" in this.currentCreative ? this.currentCreative?.skipDelay || 0 : 0;
		if (
			!videoAdsElement ||
			skipDelay <= 0 ||
			(this.adRemainingTime > skipDelay && this.adRemainingTime < this.adDuration)
		) {
			return;
		}
		try {
			videoAdsElement.pause();
		} finally {
			logger.debug(TAG, `video user skipped`);
			this.vastTracker?.skip();
			this.dispatchAdsEvent(google.ima.AdEvent.Type.SKIPPED);
			this.playCreativities();
		}
	}
	public start(): void {
		if (this.started) {
			return;
		}
		logger.debug(TAG, `start`);
		this.started = true;
		this.fetchVastAds(0);
		this.attachContentMediaEventListeners();
	}

	public stop(): void {
		this.started = false;
	}
	public updateAdsRenderingSettings(adsRenderingSettings: google.ima.AdsRenderingSettings): void {
		this.adsRenderingSettings = adsRenderingSettings;
	}
	public addEventListener(
		type: string,
		handler: null | object,
		capture?: boolean,
		handlerScope?: object | null,
	): void {
		this.eventEmitter.addEventListener(type, handler, capture, handlerScope);
	}
	public removeEventListener(
		type: string,
		handler: null | object,
		capture?: boolean,
		handlerScope?: object | null,
	): void {
		this.eventEmitter.removeEventListener(type, handler, capture);
	}
	public dispatchEvent(event: Event): boolean {
		return true;
	}

	public fetchVmap(): Promise<AdsManager> {
		const adTagUrl = this.adsRequest?.adTagUrl;
		const timeout = this.adsRequest?.vastLoadTimeout || 8000;
		logger.debug(TAG, `fetchVmap: `);
		logger.debug(TAG, adTagUrl);
		// eslint-disable-next-line no-async-promise-executor
		return new Promise<AdsManager>(async (resolve, reject) => {
			try {
				const response = await fetchWithTimeout(adTagUrl, { requestInit: { method: "GET" }, timeout });
				if (!response || !response.ok) {
					return reject(new Error(`HTTP error: ${response?.status || 503}`));
				}
				this.cuePoints = [];
				const text = await response.text();
				logger.debug(TAG, `VMAP response: ${text}`);
				const parser = new DOMParser();
				const xmlDoc = parser.parseFromString(text, "text/xml");
				const vmap = new VMAP(xmlDoc);
				const adBreaks = vmap.adBreaks;
				if (!adBreaks || adBreaks.length === 0) {
					return reject(new Error("No AdBreaks found in VMAP response"));
				}
				adBreaks.forEach((adBreak) => {
					const timeOffset = adBreak.timeOffset;
					if (timeOffset) {
						const time = getTimeOffset(timeOffset);
						if (!isNaN(time) && this.isValidVMAPAdBreak(adBreak)) {
							logger.debug(TAG, `vmap adBreak timeOffset [${timeOffset}]:`, time);
							if (!this.cuePoints.includes(time)) {
								this.cuePoints.push(time);
							}
							const adBreaks = this.cueMapPoints[time] || [];
							adBreaks.push(adBreak);
							this.cueMapPoints[time] = adBreaks;
						}
					}
				});
				logger.debug(TAG, "cuePoints:", this.cuePoints);
				return resolve(this);
			} catch (err: unknown) {
				if (err instanceof Error && err.name === "AbortError") {
					reject(new Error(`Request timed out after ${timeoutMs}ms`));
				} else {
					reject(err);
				}
			}
		});
	}

	private isValidVMAPAdBreak(adBreak: AdBreak): boolean {
		const isLinear = adBreak.breakType?.toLowerCase() !== "nonlinear";
		const adSource = adBreak.adSource;
		if (!isLinear || !adSource) {
			return false;
		}
		logger.debug(TAG, "isValidVMAPAdBreak adSource:", adSource);
		logger.debug(TAG, "isValidVMAPAdBreak adTagURI:", adSource.adTagURI);
		const adTagUrl = adSource.adTagURI?.uri?.trim();
		if (!adTagUrl) {
			return false;
		}
		return true;
	}

	private isValidContentObject(content: object | null): content is object & { currentTime: number } {
		return !!content && (content instanceof HTMLVideoElement || "currentTime" in content);
	}

	private allAdsCompleted(): void {
		this.removeVideoListeners();
		if (!this.cuePoints || this.cuePoints.length === 0) {
			this.dispatchAdsEvent(google.ima.AdEvent.Type.ALL_ADS_COMPLETED);
		}
		this.nextAds = [];
		this.queueCreatives = [];
		this.vastTracker = null;
		this.currentAdVast = undefined;
		this.currentAd = undefined;
		this.currentCreative = undefined;
		this.currentExtensionsTrackingUrls = undefined;
		this.adRemainingTime = -1;
		this.canBeAdSkippable = false;
		this.adDisplayContainer?.hide();
		this.processingAdv = false;
		this.dispatchAdsEvent(google.ima.AdEvent.Type.CONTENT_RESUME_REQUESTED);
	}

	private playCreativities(): void {}

	private handleContentTimeUpdate(): void {
		const content = this.content;
		if (!this.isValidContentObject(content) || this.cuePoints.length === 0) {
			return;
		}
		if (this.processingAdv) {
			return;
		}

		if (this.nextAds && this.nextAds.length > 0) {
			this.processingAdv = true;
			this.playCreativities();
			return;
		}
		const currentTime = content.currentTime * 1000;
		logger.debug(TAG, `Content current time: [${currentTime}]`);
		const nextCue = this.cuePoints.find((cue) => Math.abs(cue - currentTime) <= CUE_THREAD_SHOULD_REQUEST_MS);
		if (nextCue) {
			this.fetchVastAds(nextCue);
		}
	}

	private clearTimerUpdateContentTime(): void {
		if (this.timerUpdateContentTime) {
			clearTimeout(this.timerUpdateContentTime);
			this.timerUpdateContentTime = undefined;
		}
	}

	private startTimerUpdateContentTime(): void {
		this.clearTimerUpdateContentTime();
		this.timerUpdateContentTime = setTimeout(() => {
			this.handleContentTimeUpdate();
			this.startTimerUpdateContentTime();
		}, 300);
	}

	private attachContentMediaEventListeners(): void {
		const content = this.content;
		if (!content) {
			return;
		}
		if (content instanceof HTMLVideoElement) {
			const videoElement = content as HTMLVideoElement;
			videoElement.addEventListener("timeupdate", this.handleContentTimeUpdate);
		} else if ("currentTime" in content) {
			this.startTimerUpdateContentTime();
		}
	}

	private detachContentMediaEventListeners(): void {
		const content = this.content;
		if (!content) {
			return;
		}
		if (content instanceof HTMLVideoElement) {
			const videoElement = content as HTMLVideoElement;
			videoElement.removeEventListener("timeupdate", this.handleContentTimeUpdate);
		} else if ("currentTime" in content) {
			this.clearTimerUpdateContentTime();
		}
	}

	private trackingExtensionEvent(event: string) {
		const traclingUrls = this.currentExtensionsTrackingUrls;
		if (!traclingUrls) {
			return;
		}
		const url = traclingUrls[event];
		if (url) {
			this.trackUrl(url);
		}
	}

	private trackUrl(uri: string): void {
		try {
			if (window) {
				const i = new Image();
				i.src = uri;
			}
		} catch (ex) {}
	}

	private getPromiseVastClient(adTagUrl: string, allowMultipleAds: boolean = true): Promise<VastResponse> {
		const vastClient = new VASTClient();
		return vastClient
			.get(adTagUrl, {
				timeout: this.adsRequest.vastLoadTimeout,
				resolveAll: true,
				allowMultipleAds: allowMultipleAds,
			})
			.catch((ex) => {
				logger.error(TAG, `VASTClient error [${adTagUrl}]: `, ex);
				throw ex;
			});
	}

	private processVastResponses(responses: PromiseSettledResult<VastResponse>[]): {
		adsSlot: VASTAdAdEnriched[];
		totalDuration: number;
		totalAds: number;
	} {
		const adsSlot: VASTAdAdEnriched[] = [];
		let totalDuration = 0;
		let totalAds = 0;

		for (const response of responses) {
			if (response.status === "rejected") {
				continue;
			}

			const vastResponse = response.value;
			if (!vastResponse?.ads?.length) {
				vastResponse.errorURLTemplates?.forEach((errorUrl: string) => {
					this.trackUrl(errorUrl);
				});
				continue;
			}

			const slotAds = getSlotFromAds(vastResponse.ads);
			logger.debug(TAG, "fetchVast vastResponse:", vastResponse);

			if (slotAds?.standaloneAds?.length && hasWaterfall(slotAds.standaloneAds[0])) {
				logger.debug(TAG, "fetchVast Creating WaterfallAdSource:", slotAds.standaloneAds);
				const ad = slotAds.standaloneAds.shift();
				if (ad) {
					const adEnrich = getVASTAdEnriched(ad, slotAds.standaloneAds);
					adsSlot.push(adEnrich);
					const creative = getLinearCreativeFromAd(adEnrich);
					totalDuration += creative?.duration || 0;
					totalAds += 1;
				}
			} else if (slotAds?.podAds?.length) {
				logger.debug(TAG, "fetchVast podAds:", slotAds.podAds);
				for (const ad of slotAds.podAds) {
					const adEnrich = getVASTAdEnriched(ad, slotAds.standaloneAds);
					adsSlot.push(adEnrich);
					const creative = getLinearCreativeFromAd(adEnrich);
					totalDuration += creative?.duration || 0;
					totalAds += 1;
				}
			} else if (slotAds?.standaloneAds?.length) {
				logger.debug(TAG, "fetchVast standaloneAds:", slotAds.standaloneAds);
				const ad = slotAds.standaloneAds.shift();
				if (ad) {
					const adEnrich = getVASTAdEnriched(ad, slotAds.standaloneAds);
					adsSlot.push(adEnrich);
					const creative = getLinearCreativeFromAd(adEnrich);
					totalDuration += creative?.duration || 0;
					totalAds += 1;
				}
			}
		}

		return { adsSlot, totalDuration, totalAds };
	}
	private async fetchVastAds(time: number): Promise<void> {
		if (!this.started) {
			return;
		}
		try {
			logger.debug(TAG, `time: [${time}]`);
			this.currentPodIndex = time > 0 ? this.currentPodIndex + 1 : time;
			this.currentPodTimeOffset = time;
			const adBreaks = this.cueMapPoints[time];
			delete this.cueMapPoints[time];
			if (adBreaks) {
				const promiseVastFetch = adBreaks
					.map((adBreak) => {
						const adSource = adBreak.adSource;
						const adTagUrl = adSource?.adTagURI?.uri?.trim();
						if (adSource && adTagUrl) {
							const allowMultipleAds = Boolean(adSource.allowMultipleAds ?? true);
							logger.debug(
								TAG,
								`fetchVast adBreak adTagUrl: [${adTagUrl}], allowMultipleAds: [${allowMultipleAds}]`,
							);
							return this.getPromiseVastClient(adTagUrl, allowMultipleAds);
						}
						return null;
					})
					.filter((promise): promise is Promise<VastResponse> => promise !== null);
				const responses = await Promise.allSettled(promiseVastFetch);
				const { adsSlot, totalDuration, totalAds } = this.processVastResponses(responses);
				this.nextAds = adsSlot;
				this.totalAds = totalAds;
				this.totalTimeAds = totalDuration;
				/** Fires when an ad rule or a VMAP ad break would have played if autoPlayAdBreaks is false.*/
				//this.dispatchAdsEvent(google.ima.AdEvent.Type.AD_BREAK_READY);
				logger.debug(
					TAG,
					`fetchVastAds: [${this.nextAds.length}] ads found, total duration: [${this.totalTimeAds}]`,
				);
				if (this.nextAds.length === 0) {
					this.allAdsCompleted();
				} else {
					/** Fires when an ads list is loaded. */
					this.dispatchAdsEvent(google.ima.AdEvent.Type.AD_METADATA);
					this.adDisplayContainer.loadAds(this.nextAds);
				}
			}
		} catch (error) {
			logger.error(TAG, "fetchVastAds error:", error);
		}
	}

	private handleQuartiles(percentage: number) {
		if (!this.quartilesFired.impression) {
			this.quartilesFired.impression = true;
			this.dispatchAdsEvent(google.ima.AdEvent.Type.IMPRESSION);
		}
		if (!this.quartilesFired.start) {
			this.quartilesFired.start = true;
			this.dispatchAdsEvent(google.ima.AdEvent.Type.STARTED);
		}

		if (!this.quartilesFired.firstQuartile && percentage >= 0.25) {
			this.quartilesFired.firstQuartile = true;
			this.dispatchAdsEvent(google.ima.AdEvent.Type.FIRST_QUARTILE);
		}

		if (!this.quartilesFired.midpoint && percentage >= 0.5) {
			this.quartilesFired.midpoint = true;
			this.dispatchAdsEvent(google.ima.AdEvent.Type.MIDPOINT);
		}

		if (!this.quartilesFired.thirdQuartile && percentage >= 0.75) {
			this.quartilesFired.thirdQuartile = true;
			this.dispatchAdsEvent(google.ima.AdEvent.Type.THIRD_QUARTILE);
		}
	}

	// REGION: ADS EVENTS
	private dispatchAdsEvent(name: google.ima.AdEvent.Type): void {
		try {
			logger.debug(TAG, "dispatchAdsEvent: ", name);
			this.eventEmitter.emit(name, new AdEvent(name, this.currentAd));
		} catch (ex) {
			logger.error(TAG, "dispatchAdsEvent error: ", ex);
		}
	}

	//END REGION

	// REGION: VIDEO ADS EVENTS
	private adsVideoEventsListener(ev: Event): void {
		const videoAdsElement = this.adDisplayContainer.getVideoAdsElement();
		if (!videoAdsElement) {
			return;
		}
		switch (ev.type) {
			case "canplay": {
				this.dispatchAdsEvent(google.ima.AdEvent.Type.AD_CAN_PLAY);
				this.vastTracker?.trackImpression();
				break;
			}
			case "durationchange": {
				const newDuration = videoAdsElement.duration;
				if (this.currentAd?.getDuration() !== newDuration) {
					this.dispatchAdsEvent(google.ima.AdEvent.Type.DURATION_CHANGE);
				}
				break;
			}

			case "loadstart":
			case "loadeddata":
			case "loadedmetadata": {
				/** Fires when the impression URL has been pinged. */
				this.vastTracker?.load();
				if (!this.quartilesFired.impression) {
					this.quartilesFired.impression = true;
					this.dispatchAdsEvent(google.ima.AdEvent.Type.IMPRESSION);
				}
				break;
			}
			case "play":
			case "playing": {
				this.vastTracker?.setPaused(false);
				/** Fires when the impression URL has been pinged. */
				if (!this.quartilesFired.impression) {
					this.quartilesFired.impression = true;
					this.dispatchAdsEvent(google.ima.AdEvent.Type.IMPRESSION);
				}
				if (!this.quartilesFired.start) {
					this.quartilesFired.start = true;
					this.dispatchAdsEvent(google.ima.AdEvent.Type.STARTED);
				}
				break;
			}

			case "pause": {
				//this.dispatchAdsEvent(AdEvent.Type.PAUSED);
				//this.vastTracker?.setPaused(true);
				break;
			}
			case "timeupdate": {
				const videoDuration = videoAdsElement.duration || -1;
				if (!isNaN(videoDuration) && videoDuration >= 0) {
					const currentTime = videoAdsElement.currentTime || 0;
					const percentage = currentTime / videoDuration;
					const remainingTime = videoDuration - currentTime;
					const skipDelay =
						this.currentCreative && isLinearCreative(this.currentCreative)
							? "skipDelay" in this.currentCreative
								? this.currentCreative?.skipDelay || 0
								: 0
							: 0;
					this.adRemainingTime = remainingTime;
					this.adDuration = videoDuration;
					logger.debug(
						TAG,
						`video adv currentTime: ${currentTime}, Percentage: ${percentage}%, SkipDelay: ${skipDelay}`,
					);

					this.dispatchAdsEvent(google.ima.AdEvent.Type.AD_PROGRESS);

					this.handleQuartiles(percentage);

					this.vastTracker?.setProgress(currentTime);
					if (!this.canBeAdSkippable && skipDelay > 0 && currentTime >= skipDelay) {
						this.canBeAdSkippable = true;
						logger.debug(
							TAG,
							`video adv can be skippable: [${currentTime}] [${videoDuration}] [${skipDelay}]`,
						);
						this.dispatchAdsEvent(google.ima.AdEvent.Type.SKIPPABLE_STATE_CHANGED);
					}
				}
				break;
			}
			case "ended": {
				logger.debug(TAG, `video adv ended`);
				this.adRemainingTime = -1;
				this.adDuration = -1;
				if (!this.quartilesFired.complete) {
					this.quartilesFired.complete = true;
					this.dispatchAdsEvent(google.ima.AdEvent.Type.COMPLETE);
				}
				this.vastTracker?.complete();
				this.playCreativities();
				break;
			}
		}
	}

	private adsVideoErrorListener(ev: Event): void {
		logger.error(TAG, "adsVideoErrorListener:", ev);
		this.playCreativities();
	}

	private resetQuartilesFired(): void {
		this.quartilesFired = {
			impression: false,
			start: false,
			firstQuartile: false,
			midpoint: false,
			thirdQuartile: false,
			complete: false,
		};
	}

	private playNextInWaterfall(): boolean {
		const currentAdVast = this.currentAdVast;
		if (!currentAdVast?.adsSlotStandalone?.length) {
			return false;
		}

		let nextAd: Ad | undefined;
		while ((nextAd = currentAdVast.adsSlotStandalone.shift())) {
			const creative = getLinearCreativeFromAd(nextAd);
			if (creative) {
				this.currentAdVast = getVASTAdEnriched(nextAd, currentAdVast.adsSlotStandalone);
				this.playCreative(creative);
				return true;
			}
		}

		return false;
	}

	private async playAdsContent(src: string, mimeType: string | undefined): Promise<void> {
		logger.debug(TAG, `playAdsContent: ${src}`);

		const videoAdsElement = this.adDisplayContainer.getVideoAdsElement();
		if (!videoAdsElement) {
			logger.error(TAG, "playAdsContent no Video Ads Element");
			return this.playCreativities();
		}
		logger.debug(TAG, `playAdsContent: ${src} , currentAdVast:`, this.currentAdVast);

		this.adRemainingTime = -1;
		this.adDuration = -1;
		this.canBeAdSkippable = false;

		this.resetQuartilesFired();
		this.removeVideoListeners();
		this.adDisplayContainer?.show();
		videoAdsElement.autoplay = true;
		videoAdsElement.src = src;

		const tryToPlay = async (): Promise<boolean> => {
			try {
				await videoAdsElement.play();
				return true;
			} catch (error: unknown) {
				if (error instanceof DOMException && error.name === "NotAllowedError" && !videoAdsElement.muted) {
					logger.warn(TAG, "Autoplay blocked, retrying with muted");
					videoAdsElement.muted = true;
					try {
						await videoAdsElement.play();
						return true;
					} catch (mutedError) {
						logger.error(TAG, "Muted play failed:", mutedError);
					}
				} else {
					logger.error(TAG, "Video play error:", error);
				}
				return false;
			}
		};

		try {
			this.trackingExtensionEvent("show_ad");
			let timeout = this.adsRenderingSettings?.loadVideoTimeout || DEFAULT_LOAD_VIDEO_TIMEOUT;
			timeout = timeout <= 0 ? DEFAULT_LOAD_VIDEO_TIMEOUT : timeout;
			await preloadVideo(videoAdsElement, src, timeout);
			/*Fires when ad data is available.*/
			this.dispatchAdsEvent(google.ima.AdEvent.Type.LOADED);
			this.vastTracker?.load();
			this.trackingExtensionEvent("loaded");
			const played = await tryToPlay();
			if (played) {
				this.vastTracker?.trackImpression();
				//TODO: on ctv apps the player is already viewable
				//if (this.adDisplayContainer.isViewable()) use this method to check if the ad is viewable
				this.vastTracker?.trackViewableImpression();
				this.addVideoListeners();
				this.dispatchAdsEvent(google.ima.AdEvent.Type.AD_CAN_PLAY);
			} else {
				this.dispatchAdsEvent(google.ima.AdEvent.Type.LOG);
				this.playCreativities();
			}
		} catch (error) {
			logger.error(TAG, "preload or playback setup failed:", (error as Error)?.message ?? "unknown");
			this.vastTracker?.error();
			this.dispatchAdsEvent(google.ima.AdEvent.Type.LOG);
			if (!this.playNextInWaterfall()) {
				logger.debug(TAG, "No more standalone ads to play, continuing...");
				this.playCreativities();
				return;
			} else {
				this.playCreativities();
			}
		}
	}

	private addVideoListeners() {
		const videoAdsElement = this.adDisplayContainer.getVideoAdsElement();
		if (!videoAdsElement) {
			return;
		}
		logger.debug(TAG, "addVideoListeners");
		ADS_VIDEO_EVENTS.forEach((type) => {
			logger.debug(TAG, "addVideoListener: ", type);
			videoAdsElement.addEventListener(type, this.adsVideoEventsListener);
		});
		videoAdsElement.addEventListener("error", this.adsVideoErrorListener);
	}

	private removeVideoListeners() {
		const videoAdsElement = this.adDisplayContainer.getVideoAdsElement();
		if (!videoAdsElement) {
			return;
		}
		ADS_VIDEO_EVENTS.forEach((type) =>
			videoAdsElement.removeEventListener(type, this.adsVideoEventsListener),
		);
		videoAdsElement.removeEventListener("error", this.adsVideoErrorListener);
	}

	// END REGION: VIDEO ADS EVENTS
}
