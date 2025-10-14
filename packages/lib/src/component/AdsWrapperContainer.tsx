import { useEffect, useRef, useState } from "preact/compat";
import { Loader } from "./Loader";
import { loadScript } from "../helpers/script";

const TAG = "adv:AdsWrapperContainer";

const IMA_SRC = "https://adv.eu.ngrok.io/ima3.js";

const styles = {
	videoContent: {
		position: "absolute",
		top: 0,
		left: 0,
		right: 0,
		bottom: 0,
		border: 0,
		padding: 0,
		margin: 0,
		inset: 0,
		width: "100%",
		height: "100%",
		objectFit: "cover",
		background: "black",
	},
};

export const AdsWrapperContainer = () => {
	const containerAdsRef = useRef<HTMLDivElement>(null);
	const playerContent = useRef<HTMLVideoElement>(null);
	const [loading, setLoading] = useState(true);

	let adsManager: google.ima.AdsManager;
	let adsLoader: google.ima.AdsLoader;
	let adDisplayContainer: google.ima.AdDisplayContainer;
	let isAdPlaying: boolean = false;
	let isContentFinished: boolean = false;
	let playButton: HTMLElement;
	let adContainer: HTMLElement;
	const tester: unknown | undefined = undefined;
	const timeoutId: ReturnType<typeof setTimeout> | undefined = undefined;

	useEffect(() => {
		const videoContent = playerContent.current;
		if (!videoContent) {
			console.error(TAG, "videoContent ref is null");
			return;
		}

		const onAdError = (adErrorEvent: google.ima.AdErrorEvent): void => {
			console.log("@@@@ onAdError");
			console.error(adErrorEvent.getError());
			if (adsManager) {
				adsManager.destroy();
			}
		};

		const onContentPauseRequested = (): void => {
			isAdPlaying = true;
			videoContent.pause();
			// setupUIForAds();
		};

		const onContentResumeRequested = (): void => {
			isAdPlaying = false;
			if (!isContentFinished) {
				videoContent.play();
			}
			// setupUIForContent();
		};

		const onAdLoaded = (adEvent: google.ima.AdEvent): void => {
			console.log("@@@@ onAdLoaded");
			const ad = adEvent.getAd();
			if (!ad?.isLinear()) {
				videoContent.play();
			} else {
				setLoading(false);
			}
		};

		const onAdsManagerLoaded = (adsManagerLoadedEvent: google.ima.AdsManagerLoadedEvent): void => {
			const adsRenderingSettings = new google.ima.AdsRenderingSettings();
			adsRenderingSettings.restoreCustomPlaybackStateOnAdBreakComplete = true;
			console.log("@@@@ onAdsManagerLoaded");

			adsManager = adsManagerLoadedEvent.getAdsManager(videoContent, adsRenderingSettings);

			console.log("@@@@ adsManager");
			console.log(adsManager);

			adsManager.start();

			adsManager.addEventListener(google.ima.AdErrorEvent.Type.AD_ERROR, onAdError);
			adsManager.addEventListener(google.ima.AdEvent.Type.CONTENT_PAUSE_REQUESTED, onContentPauseRequested);
			adsManager.addEventListener(google.ima.AdEvent.Type.CONTENT_RESUME_REQUESTED, onContentResumeRequested);
			adsManager.addEventListener(google.ima.AdEvent.Type.LOADED, onAdLoaded);
		};

		const setUpIMA = (): void => {
			adDisplayContainer = new google.ima.AdDisplayContainer(
				document.getElementById("adm-adv-root") as HTMLElement,
				videoContent,
			);

			adsLoader = new google.ima.AdsLoader(adDisplayContainer);

			console.log("@@@@ setUpIMA");
			adsLoader.addEventListener(
				google.ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED,
				onAdsManagerLoaded,
				false,
			);
			adsLoader.addEventListener(google.ima.AdErrorEvent.Type.AD_ERROR, onAdError, false);

			videoContent.onended = () => {
				if (isAdPlaying) {
					return;
				}
				isContentFinished = true;
				adsLoader.contentComplete();
			};

			const adsRequest = new google.ima.AdsRequest();

			adsRequest.adTagUrl = "https://streams.ngrok.app/static/ima/vmap-multiple.xml";
			//"https://pubads.g.doubleclick.net/gampad/ads?iu=/21775744923/external/vmap_ad_samples&sz=640x480&cust_params=sample_ar%3Dpremidpostpod&ciu_szs=300x250&gdfp_req=1&ad_rule=1&output=vmap&unviewed_position_start=1&env=vp&cmsid=496&vid=short_onecue&correlator=";
			//"https://pubads.g.doubleclick.net/gampad/ads?iu=/21775744923/external/vmap_ad_samples&sz=640x480&cust_params=sample_ar%3Dpreonly&ciu_szs=300x250%2C728x90&gdfp_req=1&ad_rule=1&output=vmap&unviewed_position_start=1&env=vp&correlator=";
			//"https://pubads.g.doubleclick.net/gampad/ads?iu=/21775744923/external/vmap_ad_samples&sz=640x480&cust_params=sample_ar%3Dpreonly&ciu_szs=300x250%2C728x90&gdfp_req=1&ad_rule=1&output=vmap&unviewed_position_start=1&env=vp&correlator=";

			//Vast
			//adsRequest.adTagUrl = `https://pubads.g.doubleclick.net/gampad/ads?iu=/21775744923/external/single_preroll_skippable&sz=640x480&ciu_szs=300x250%2C728x90&gdfp_req=1&output=vast&unviewed_position_start=1&env=vp&impl=s&correlator=`;

			adsRequest.linearAdSlotWidth = 640;
			adsRequest.linearAdSlotHeight = 400;
			adsRequest.nonLinearAdSlotWidth = 640;
			adsRequest.nonLinearAdSlotHeight = 150;

			console.log("@@@@ adTagUrl ===> ", adsRequest.adTagUrl);

			adsLoader.requestAds(adsRequest);
		};

		const loadIma = async () => {
			await loadScript(IMA_SRC);
			console.log(TAG, "IMA SDK loaded");
			setUpIMA();
		};

		loadIma();
	}, []);

	return (
		<div ref={containerAdsRef}>
			{loading && <Loader />}
			<video
				autoPlay
				id="adm-video-content"
				playsInline
				controls
				src="https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4"
				ref={playerContent}
				style={styles.videoContent}
				onPlay={() => {
					setLoading(false);
				}}
			></video>
		</div>
	);
};
