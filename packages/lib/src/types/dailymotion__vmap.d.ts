declare module "@dailymotion/vmap" {
	interface AdTagURI {
		templateType: string | null;
		uri: string;
	}

	interface CustomData {
		[key: string]: unknown;
	}

	export class AdSource {
		id: string | null;
		allowMultipleAds: string | null;
		followRedirects: string | null;
		vastAdData: Node | null;
		adTagURI: AdTagURI | null;
		customData: CustomData | null;

		constructor(element: Element);
	}

	interface TrackingEvent {
		event: string;
		uri: string;
	}

	export class AdBreak {
		timeOffset: string | null;
		breakType: string | null;
		breakId: string | null;
		repeatAfter: string | null;
		adSource: AdSource | null;
		trackingEvents: TrackingEvent[];
		extensions: unknown[];

		constructor(element: Element);

		track(event: string, errorCode?: string): void;
		tracker(uri: string): void;
	}

	export class VMAP {
		version: string | null;
		adBreaks: AdBreak[];
		extensions: unknown[];

		constructor(xmlDocument: Document);
	}

	const VMAPExport: typeof VMAP;
	export default VMAPExport;
}
