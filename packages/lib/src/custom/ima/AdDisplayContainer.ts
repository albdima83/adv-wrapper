import { getCurrentScriptUrl } from "../../helpers/script";
import { AdsWrapperIFrame } from "../../component/AdsWrapperIFrame";
import logger from "../../helpers/logger";
import { VASTAdAdEnriched } from "@lib/types/vast";

const TAG = "ima:AdDisplayContainer";
export class AdDisplayContainer implements google.ima.AdDisplayContainer {
	private adContainer: HTMLElement;
	private videoElement: HTMLVideoElement;
	private contentElement: HTMLVideoElement | undefined;
	private adsWrapperIFrame: AdsWrapperIFrame | undefined;

	/**
	 * Constructor.
	 * @param containerElement The element to display the ads in.
	 *     The element must be inserted into the DOM before creating
	 * AdDisplayContainer.
	 * @param videoElement Specifies the alternative video ad playback element.
	 *     We recommend always passing in your content video player.
	 * @param clickTrackingElement Specifies the alternative video ad click
	 *     element. Leave this null to let the SDK handle clicks. Even if
	 *     supplied, the SDK will only use the custom click tracking element
	 * when non-AdSense/AdX creatives are displayed in environments that do not
	 *     support UI elements overlaying a video player (for example, iPhone or
	 *     pre-4.0 Android). <b>The custom click tracking element should never
	 * be rendered over the video player</b> because it can intercept clicks to
	 *     UI elements that the SDK renders. Also note that the SDK will not
	 *     modify the visibility of the custom click tracking element. This
	 * means that if a custom click tracking element is supplied, it must be
	 *     properly displayed when the linear ad is played. You can check
	 *     ima.AdsManager.isCustomClickTrackingUsed when the
	 *     ima.AdEvent.Type.STARTED event is fired to determine whether or not
	 * to display your custom click tracking element. If appropriate for your
	 * UI, you should hide the click tracking element when the
	 *     ima.AdEvent.Type.CONTENT_RESUME_REQUESTED event fires.
	 */
	constructor(adContainer: HTMLElement, videoElement: HTMLVideoElement, contentElement?: HTMLVideoElement) {
		this.adContainer = adContainer;
		this.videoElement = videoElement;
		this.contentElement = contentElement;
		const scriptOrigin = getCurrentScriptUrl("ima3.js");
		const iframeUrl = new URL("iframe.html", scriptOrigin);
		this.adsWrapperIFrame = new AdsWrapperIFrame(this.adContainer, iframeUrl.toString());
		this.adsWrapperIFrame.init();
	}

	public initialize(): void {
		logger.debug(TAG, "initialize");
	}

	public destroy(): void {
		logger.debug(TAG, "destroy");
		this.adsWrapperIFrame?.destroy();
		this.adsWrapperIFrame = undefined;
	}

	public addEventListener(
		type: string,
		listener: (event: google.ima.AdEvent) => void,
		useCapture?: boolean,
	): void {
		logger.debug(TAG, `addEventListener [${type}] listener [${listener}] useCapture [${useCapture}]`);
	}

	public removeEventListener(
		type: string,
		listener: (event: google.ima.AdEvent) => void,
		useCapture?: boolean,
	): void {
		logger.debug(TAG, `removeEventListener [${type}] listener [${listener}] useCapture [${useCapture}]`);
	}

	public dispatchEvent(event: google.ima.AdEvent): boolean {
		logger.debug(TAG, `dispatchEvent [${event}`);
		return true;
	}
	public getVideoAdsElement(): HTMLVideoElement | undefined {
		return undefined; //this.videoAdsElement || this.videoElement;
	}

	public loadAds(ads: VASTAdAdEnriched[]) {
		this.adsWrapperIFrame?.request("loadAds", ads);
	}

	public show(): void {
		this.adsWrapperIFrame?.show();
	}

	public hide(): void {
		this.adsWrapperIFrame?.hide();
	}
}
