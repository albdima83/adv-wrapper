import { useCallback, useEffect, useState } from "preact/hooks";
import { VASTAdAdEnriched } from "../types/vast";
import { AdsContainer } from "./AdsContainer";
import { JSX } from "preact/jsx-runtime";
import logger from "../helpers/logger";
import { VideoLibraryPreloaded } from "../manager/VideoLibraryPreloaded";
import { isLowDevice } from "../helpers/device";

const TAG = "adv:AdsIframeContainer";

const styles = {
	adsContainer: {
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

function unserializePayload<T>(payload: unknown): T | undefined {
	try {
		// Check if payload is already an array (parsed) or a string (needs parsing)
		if (typeof payload === "string") {
			return JSON.parse(payload) as T;
		} else if (Array.isArray(payload) || typeof payload === "object") {
			return payload as T;
		} else {
			logger.error(TAG, "Invalid payload format, expected string or array");
			return undefined;
		}
	} catch {
		return undefined;
	}
}

const AdsIframeContainer = (): JSX.Element => {
	const [ads, setAds] = useState<VASTAdAdEnriched[] | undefined>(undefined);

	const handleMessage = useCallback((event: MessageEvent) => {
		const data = event.data;
		if (!data) {
			return;
		}
		const action = data.action;
		logger.debug(TAG, "Received message:", data);

		if (action === "loadAds" && data.payload) {
			try {
				const adsReceived = unserializePayload<VASTAdAdEnriched[]>(data.payload);
				logger.debug(TAG, "Received ads to load:", adsReceived?.length);
				console.log(adsReceived);
				setAds(adsReceived);
			} catch (e) {
				logger.error(TAG, "Error parsing ads payload:", e);
				setAds(undefined);
			}
		}
	}, []);

	useEffect(() => {
		if (isLowDevice().isLowDevice) {
			return;
		}
		VideoLibraryPreloaded.setup({
			loadHlsUmd: true,
			loadDashUmd: false,
		})
			.then(() => {
				logger.debug(TAG, "Video libraries preloaded successfully");
				const libsInfo = VideoLibraryPreloaded.getLibraryInfo();
				logger.debug(TAG, "Library status:", libsInfo);
			})
			.catch((e) => {
				logger.error(TAG, "Error preloading video libraries:", e);
			});
	}, []);

	useEffect(() => {
		const readyMessage = {
			action: "ready",
			payload: {
				eventType: "iframe-ready",
				metadata: {
					timestamp: Date.now(),
					source: "ads-iframe-container",
				},
			},
		};

		if (window.parent && window.parent !== window) {
			window.parent.postMessage(readyMessage, "*");
		}
		window.addEventListener("message", handleMessage);

		// Cleanup listener on unmount
		return () => {
			window.removeEventListener("message", handleMessage);
		};
	}, []);

	return <div style={styles.adsContainer}>{ads && ads.length > 0 && <AdsContainer ads={ads} />}</div>;
};

export { AdsIframeContainer };
