import { render } from "preact";
import { forwardRef } from "preact/compat";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import logger from "../helpers/logger";
import { generateQRCodeWithLogo } from "../helpers/qrcode";
import { debounce } from "../helpers/timer";
import { getIABExtension } from "../helpers/vast";
import { AdsVideoManager, VideoMimeTypes } from "../manager/AdsVideoManager";
import { VASTAdAdEnriched } from "../types/vast";
import { Loader } from "./Loader";

export interface AdsVideoMessageEventPayload {
	type?: "play" | "pause" | undefined;
	payload: unknown;
}

export interface AdsQueue {
	ads: Array<VASTAdAdEnriched>;
}

export interface AdsContainerRef {
	loadQueue: (queue: AdsQueue) => void;
}

export interface AdVideoQueuePlayerProps {
	ads: VASTAdAdEnriched[];
	timeout?: number | undefined;
	prefetchCount?: number;
	onAdStart?: (ad: VASTAdAdEnriched, index: number) => void;
	onAdEnd?: (ad: VASTAdAdEnriched, index: number) => void;
}

const TAG = "adv:AdsContainer";

const styles = {
	videoContainer: {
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
	iabLogoContainer: {
		position: "absolute",
		bottom: "10px",
		right: "10px",
		width: "80px",
		height: "80px",
		zIndex: 1000,
	},
	countDownContainer: {
		position: "absolute",
		bottom: "10px",
		left: "10px",
		padding: "5px 10px",
		backgroundColor: "rgba(0, 0, 0, 0.7)",
		color: "white",
		fontSize: "14px",
		borderRadius: "8px",
		zIndex: 1000,
	},
	labelCountDown: {},
	labelAdsIndex: {
		marginLeft: "10px",
	},
};

const getDimensions = (element: HTMLElement) => {
	const rect = element.getBoundingClientRect();
	const computedStyle = window.getComputedStyle(element);
	const width = rect.width || parseFloat(computedStyle.width) || element.clientWidth || window.innerWidth;
	const height =
		rect.height || parseFloat(computedStyle.height) || element.clientHeight || window.innerHeight;

	console.log("Dimensions updated:", { width, height });
	return { width, height };
};

const useAdsVideoManager = (options: {
	timeout: number;
	enablePreloading: boolean;
	mimeTypes?: VideoMimeTypes | undefined;
}) => {
	const manager = useRef<AdsVideoManager | null>(null);

	if (!manager.current) {
		manager.current = new AdsVideoManager(options);
	}

	useEffect(() => {
		return () => {
			manager.current?.destroy();
		};
	}, []);

	return manager.current;
};

const AdsContainer = forwardRef<AdsContainerRef, AdVideoQueuePlayerProps>(
	({ ads, prefetchCount = 1, timeout = 8000, onAdStart, onAdEnd }: AdVideoQueuePlayerProps, ref) => {
		const containerAdsRef = useRef<HTMLDivElement>(null);
		const videoRef = useRef<HTMLVideoElement>(null);
		const [currentIndex, setCurrentIndex] = useState(0);
		const currentAd = ads[currentIndex];
		const [loading, setLoading] = useState(true);
		const iabExtension = currentAd ? getIABExtension(currentAd) : undefined;
		const [countDown, setCountDown] = useState(0);
		const [preload, setPreload] = useState(false);
		const [qrCodeImage, setQrCodeImage] = useState<HTMLImageElement | null>(null); // Add this state
		const [qrCodeLoading, setQrCodeLoading] = useState(false);
		const debouncedTimeUpdateRef = useRef<ReturnType<typeof debounce> | null>(null);
		const adsVideoManager = useAdsVideoManager({
			timeout,
			enablePreloading: true,
			mimeTypes: ["video/mp4", "application/x-mpegurl"],
		});

		useEffect(() => {
			return () => {
				adsVideoManager.destroy();
			};
		}, []);

		// Generate QR code when iabExtension changes
		useEffect(() => {
			const generateQR = async () => {
				if (iabExtension?.clickThroughUrl && iabExtension?.iconUrl) {
					setQrCodeLoading(true);
					setQrCodeImage(null);

					try {
						const qrImg = await generateQRCodeWithLogo(
							iabExtension.clickThroughUrl,
							80, // Size matches container
							iabExtension.iconUrl,
							20, // Logo size
						);
						setQrCodeImage(qrImg);
					} catch (error) {
						console.error("Failed to generate QR code:", error);
						// Optionally generate QR without logo as fallback
						try {
							const qrImg = await generateQRCodeWithLogo(iabExtension.clickThroughUrl, 80);
							setQrCodeImage(qrImg);
						} catch (fallbackError) {
							console.error("Failed to generate fallback QR code:", fallbackError);
						}
					} finally {
						setQrCodeLoading(false);
					}
				} else {
					setQrCodeImage(null);
					setQrCodeLoading(false);
				}
			};

			generateQR();
		}, [iabExtension?.clickThroughUrl, iabExtension?.iconUrl]);

		const handleTimeUpdate = useCallback(() => {
			const currentTime = videoRef.current?.currentTime || 0;
			const duration = videoRef.current?.duration || 0;
			if (duration > 0) {
				const delta = duration - currentTime;
				const cDown = Math.ceil(delta);
				const percentage = currentTime / duration;
				setCountDown(() => cDown);
				setPreload(percentage >= 0.5);
			}
		}, [videoRef.current]);

		useEffect(() => {
			// Clean up previous debounced function
			if (debouncedTimeUpdateRef.current) {
				debouncedTimeUpdateRef.current.cancel();
			}

			// Create new debounced function that fires immediately on first call
			debouncedTimeUpdateRef.current = debounce(handleTimeUpdate, 250, true);

			return () => {
				if (debouncedTimeUpdateRef.current) {
					debouncedTimeUpdateRef.current.cancel();
				}
			};
		}, [currentAd, handleTimeUpdate]);

		useEffect(() => {
			const onTimeUpdate = () => {
				if (debouncedTimeUpdateRef.current) {
					debouncedTimeUpdateRef.current();
				}
			};
			const onDurationchange = () => {
				// let duration = videoRef.current?.duration || 0;
				// if (creative && isLinearCreative(creative)) {
				// 	duration = creative.duration;
				// 	const videoDuration = videoRef.current?.duration ?? 0;
				// 	duration = duration > videoDuration ? videoDuration : duration;
				// }
			};
			const onEnded = () => {
				logger.debug(TAG, `@@@@@@ onEnded currentIndex [${currentIndex}] ads [${ads.length}]`);
				onAdEnd?.(currentAd, currentIndex);
				if (currentIndex + 1 < ads.length) {
					logger.debug(TAG, "@@@@@@ loading next ad");
					setPreload(false);
					setCountDown(0);
					setCurrentIndex(() => currentIndex + 1);
				} else {
					logger.debug(TAG, "@@@@@@ All ads finished");
					// All ads finished
					setPreload(false);
					setCountDown(0);
					setLoading(false);
				}
			};

			const onError = (event: Event) => {
				const video = event.target as HTMLVideoElement | null;
				const error = video?.error;
				const errorCode = error?.code;
				logger.error(TAG, "Video ad playback error:", errorCode);
				if (currentIndex + 1 < ads.length) {
					logger.debug(TAG, "@@@@@@ loading next ad after error");
					setCountDown(0);
					setPreload(false);
					setCurrentIndex(() => currentIndex + 1);
				} else {
					logger.debug(TAG, "@@@@@@ All ads finished after error");
					// All ads finished
					setLoading(false);
				}
			};

			const loadCurrentAd = async () => {
				const video = videoRef.current;
				if (!video) {
					return;
				}
				console.log("Current ad to play:", currentAd);
				const dimensions = getDimensions(video);

				logger.debug(TAG, "Playing ad:", currentAd, "with dimensions:", dimensions);
				try {
					await adsVideoManager.playAd(currentAd, video, dimensions);
					video.addEventListener("error", onError);
					video.addEventListener("timeupdate", onTimeUpdate);
					video.addEventListener("durationchange", onDurationchange);
					video.addEventListener("ended", onEnded);
					setLoading(false);
					onAdStart?.(currentAd, currentIndex);
				} catch (e) {
					logger.error(TAG, "Error playing ad:", e);
					setLoading(false);
					setCurrentIndex(() => currentIndex + 1);
					return;
				}
			};
			loadCurrentAd();

			return () => {
				const video = videoRef.current;
				if (!video) {
					return;
				}
				video.removeEventListener("error", onError);
				video.removeEventListener("timeupdate", onTimeUpdate);
				video.removeEventListener("durationchange", onDurationchange);
				video.removeEventListener("ended", onEnded);
			};
		}, [currentAd, currentIndex]);

		useEffect(() => {
			if (!preload) {
				return;
			}
			const preloadNextAds = async () => {
				if (preload && currentIndex + 1 < ads.length) {
					logger.debug(TAG, "Ad preloading:", preload);
					const video = videoRef.current;
					if (!adsVideoManager || prefetchCount <= 0 || !video) {
						return;
					}
					const dimensions = getDimensions(video);
					console.log("Preloading next ads from index:", currentIndex + 1);
					const startIndex = currentIndex + 1;
					const preloadAds = ads.slice(startIndex, startIndex + prefetchCount);
					adsVideoManager.preloadAds(preloadAds, dimensions).catch((e) => {
						logger.error(TAG, "Error preloading ads:", e);
					});
				}
			};
			preloadNextAds().catch((e) => logger.error(TAG, e));

			return () => {};
		}, [currentIndex, ads, preload, prefetchCount]);

		if (!currentAd) {
			return <></>;
		}

		return (
			<div ref={containerAdsRef}>
				{loading && <Loader fullscreen={false} />}
				{currentAd && (
					<video
						id="adm-video-ads"
						ref={videoRef}
						style={styles.videoContainer}
						playsInline={false}
						disablePictureInPicture
						disableRemotePlayback
					/>
				)}
				{countDown > 0 && (
					<div style={styles.countDownContainer}>
						<span>- {countDown} s</span>
						{ads.length > 1 && currentAd && (
							<span style={styles.labelAdsIndex}>
								{currentIndex + 1} of {ads.length}
							</span>
						)}
					</div>
				)}
				{iabExtension && iabExtension.iconUrl && iabExtension.clickThroughUrl && (
					<div style={styles.iabLogoContainer}>
						{qrCodeLoading ? (
							<Loader size={24} fullscreen={false} overlay={false} />
						) : qrCodeImage ? (
							<img
								src={qrCodeImage.src}
								alt="QR Code"
								style={{
									width: "100%",
									height: "100%",
									objectFit: "contain",
									cursor: "pointer",
								}}
								onClick={() => {
									if (iabExtension?.clickThroughUrl) {
										window.open(iabExtension.clickThroughUrl, "_blank");
									}
								}}
							/>
						) : (
							<div
								style={{
									width: "100%",
									height: "100%",
									backgroundColor: "rgba(255, 255, 255, 0.1)",
									border: "1px dashed rgba(255, 255, 255, 0.3)",
									display: "flex",
									alignItems: "center",
									justifyContent: "center",
									fontSize: "10px",
									color: "white",
									textAlign: "center",
								}}
							>
								QR
							</div>
						)}
					</div>
				)}
			</div>
		);
	},
);

function loadAdsContainer(adsContainer: HTMLElement, ads: VASTAdAdEnriched[]) {
	render(<AdsContainer ads={ads} />, adsContainer);
}

export { AdsContainer, loadAdsContainer };
