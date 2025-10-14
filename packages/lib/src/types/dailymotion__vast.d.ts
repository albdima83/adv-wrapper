import { EventEmitter } from "events";

declare module "@dailymotion/vast-client" {
	export class VASTClient {
		constructor(cappingFreeLunch?: number, cappingMinimumTimeInterval?: number, customStorage?: Storage);

		get(url: string, opts?: GetOptions): Promise<VastResponse>;
		parseVAST(vastXml: Document, opts?: ClientParseOptions): Promise<VastResponse>;
		hasRemainingAds(): boolean;
		getNextAds(): Promise<VastResponse>;
		getParser(): VASTParser;
		addURLTemplateFilter(filter: URLTemplateFilter): void;
		removeLastURLTemplateFilter(): void;
		countURLTemplateFilters(): number;
		clearURLTemplateFilters(): void;
	}

	export class VASTParser extends EventEmitter {
		on(type: VastParseEvent, listener: VastListener): this;
		trackVastError(urlTemplates: URLTemplate[], errorCode: GenericObject, ...data: GenericObject[]): void;
		fetchVAST(url: string, wrapperDepth?: number, previousUrl?: string, wrapperAd?: Ad): Promise<string>;
		parseVAST(vastXml: Document, opts?: ParserParseOptions): Promise<VastResponse>;
		getEstimatedBitrate(): number;
	}

	export function parseDuration(duration: string): number;

	export type GenericObject = Record<string, unknown>;

	export class VASTTracker extends EventEmitter {
		constructor(
			client: VASTClient | undefined,
			ad: Ad,
			creative: Creative,
			variation?: CompanionAd | NonLinearAd | undefined,
			muted?: boolean,
		);

		error(macros?: Macros, isCustomCode?: boolean): void;
		load(macros?: Macros): void;
		complete(macros?: Macros): void;
		click(fallbackClickThroughURL?: string, macros?: Macros): void;
		close(macros?: Macros): void;
		skip(macros?: Macros): void;
		setDuration(duration: number): void;
		setExpand(expanded: boolean, macros?: Macros): void;
		setFullscreen(fullscreen: boolean, macros?: Macros): void;
		setMuted(muted: boolean, macros?: Macros): void;
		setPaused(paused: boolean, macros?: Macros): void;
		setProgress(progress: number, macros?: Macros, trackOnce?: boolean): void;
		setSkipDelay(delay: number): void;
		trackImpression(macros?: Macros): void;
		trackViewableImpression(macros?: Macros): void;
		trackNotViewableImpression(macros?: Macros): void;
		trackUndeterminedImpression(macros?: Macros): void;
		notUsed(macros?: Macros): void;
		otherAdInteraction(macros?: Macros): void;
		acceptInvitation(macros?: Macros): void;
		adExpand(macros?: Macros): void;
		adCollapse(macros?: Macros): void;
		minimize(macros?: Macros): void;
		convertToTimecode(seconds: number): string;
		overlayViewDuration(duration: string, macros?: Macros): void;
		verificationNotExecuted(macros?: Macros): void;
		track(eventName: string, macros?: Macros, once?: boolean): void;
	}

	export class Storage {
		getItem(key: string): string | undefined;
		setItem(key: string, value: unknown): void;
		removeItem(key: string): void;
		clear(): void;
	}

	export interface GetOptions {
		timeout?: number;
		withCredentials?: boolean;
		wrapperLimit?: number;
		urlHandler?: URLHandler;
		resolveAll?: boolean;
		allowMultipleAds?: boolean;
		followAdditionalWrappers?: boolean;
	}

	export interface ClientParseOptions {
		timeout?: number;
		withCredentials?: boolean;
		wrapperLimit?: number;
		urlHandler?: URLHandler;
		allowMultipleAds?: boolean;
		followAdditionalWrappers?: boolean;
		requestDuration?: number;
		byteLength?: number;
	}

	export interface ParserParseOptions {
		allowMultipleAds?: boolean;
		byteLength?: number;
		resolveAll?: boolean;
	}

	export interface URLHandler {
		get: (url: string, opts: URLHandlerOptions) => Promise<URLHandlerResponse>;
	}

	export interface URLHandlerOptions {
		timeout?: number;
		withCredentials?: boolean;
	}

	export interface URLHandlerResponse {
		error?: Error;
		statusCode?: number;
		xml?: Document;
		details?: URLHandlerResponseDetails;
	}

	export interface URLHandlerResponseDetails {
		byteLength: number;
		statusCode: number;
		rawXml: string;
	}

	export type Macros = Record<string, string>;

	export type URLTemplateFilter = (url: string) => string;

	export type VastParseEvent =
		| "VAST-error"
		| "VAST-warning"
		| "VAST-resolving"
		| "VAST-resolved"
		| "VAST-ad-parsed";

	export interface VastResponse {
		ads: Ad[];
		errorURLTemplates: string[];
		version: string;
	}

	export interface Ad {
		id: string | undefined;
		sequence: number | undefined;
		adType: string | undefined;
		adServingId: string | undefined;
		categories: Category[];
		expires: number | undefined;
		viewableImpression: ViewableImpression[];
		system: AdSystem | undefined;
		title: string | undefined;
		description: string | undefined;
		advertiser: string | undefined;
		pricing: string | undefined;
		survey: Survey | undefined;
		errorURLTemplates: string[];
		impressionURLTemplates: URLTemplate[];
		creatives: Creative[];
		extensions: Extension[];
		adVerifications: AdVerification[];
		blockedAdCategories: BlockedAdCategories[];
		followAdditionalWrappers: boolean | undefined;
		allowMultipleAds: boolean | undefined;
		fallbackOnNoAd: boolean | undefined;
	}

	export interface AdSystem {
		value: string | undefined;
		version: string | undefined;
	}

	export interface URLTemplate {
		id: string | undefined;
		url: string;
	}

	export interface CreativeBase {
		id: string | undefined;
		adId: string | undefined;
		sequence: number | undefined;
		apiFramework: string | undefined;
		universalAdIds: UniversalAdId[];
		creativeExtensions?: Extension[];
	}

	export interface CreativeLinear extends CreativeBase {
		type: string;
		duration: number;
		skipDelay: number | undefined;
		mediaFiles: MediaFile[];
		mezzanine: Mezzanine | undefined;
		interactiveCreativeFile: InteractiveCreativeFile | undefined;
		closedCaptionFiles: ClosedCaptionFile[];
		videoClickThroughURLTemplate: URLTemplate | undefined;
		videoClickTrackingURLTemplates: URLTemplate[];
		videoCustomClickURLTemplates: URLTemplate[];
		adParameters: AdParameters | undefined;
		icons: Icon[];
		trackingEvents: TrackingEvents;
	}

	export type TrackingEvents = Record<string, string[]>;

	export interface CreativeNonLinear extends CreativeBase {
		type: string;
		variations: NonLinearAd[];
		trackingEvents: TrackingEvents;
	}

	export interface CreativeCompanion extends CreativeBase {
		type: string;
		required: string | undefined;
		variations: CompanionAd[];
	}

	export type Creative = CreativeLinear | CreativeNonLinear | CreativeCompanion;

	export interface MediaFile {
		id: string | undefined;
		fileURL: string | undefined;
		deliveryType: string;
		mimeType: string | undefined;
		codec: string | undefined;
		bitrate: number;
		minBitrate: number;
		maxBitrate: number;
		width: number;
		height: number;
		fileSize: number | undefined;
		mediaType: string | undefined;
		apiFramework: string | undefined;
		scalable: boolean | undefined;
		maintainAspectRatio: boolean | undefined;
	}

	export interface Mezzanine {
		delivery: string;
		type: string;
		width: number;
		height: number;
		codec: string | undefined;
		id: string | undefined;
		fileSize: number | undefined;
		mediaType: string | undefined;
		fileURL: string | undefined;
	}

	export interface InteractiveCreativeFile {
		type: string | undefined;
		apiFramework: string | undefined;
		variableDuration: boolean | undefined;
		fileURL: string | undefined;
	}

	export interface ClosedCaptionFile {
		type: string | undefined;
		language: string | undefined;
		fileURL: string | undefined;
	}

	export interface NonLinearAd {
		id: string | undefined;
		width: number;
		height: number;
		expandedWidth: number;
		expandedHeight: number;
		scalable: boolean;
		maintainAspectRatio: boolean;
		minSuggestedDuration: number;
		apiFramework: string;
		type: string | undefined;
		staticResource: string | undefined;
		htmlResource: string | undefined;
		iframeResource: string | undefined;
		nonlinearClickThroughURLTemplate: URLTemplate | undefined;
		nonlinearClickTrackingURLTemplates: URLTemplate[];
		adParameters: AdParameters | undefined;
	}

	export interface CompanionAd {
		id: string | undefined;
		width: number;
		height: number;
		assetWidth: number | undefined;
		assetHeight: number | undefined;
		expandedWidth: number | undefined;
		expandedHeight: number | undefined;
		apiFramework: string | undefined;
		adSlotId: string | undefined;
		pxratio: string;
		renderingMode: string;
		staticResources: StaticResource[];
		htmlResources: string[];
		iframeResources: string[];
		altText: string | undefined;
		companionClickThroughURLTemplate: URLTemplate | undefined;
		companionClickTrackingURLTemplates: URLTemplate[];
		trackingEvents: TrackingEvents;
		adParameters: AdParameters | undefined;
	}

	export interface StaticResource {
		url: string;
		creativeType: string | undefined;
	}

	export interface Icon {
		program: string | undefined;
		height: number;
		width: number;
		xPosition: number;
		yPosition: number;
		apiFramework: string | undefined;
		offset: string | undefined;
		duration: number;
		type: string | undefined;
		pxratio: string;
		staticResource: string | undefined;
		htmlResource: string | undefined;
		iframeResource: string | undefined;
		iconClickThroughURLTemplate: URLTemplate | undefined;
		iconClickTrackingURLTemplates: URLTemplate[];
		iconViewTrackingURLTemplate: URLTemplate | undefined;
		iconClickFallbackImages: IconClickFallbackImage[];
		altText: string | undefined;
		hoverText: string | undefined;
	}

	export interface Extension {
		name: string | undefined;
		value: string | undefined;
		attributes: ExtensionAttributes;
		children: Extension[];
	}

	export interface ExtensionAttributes {
		type?: string | undefined;
		vendor?: string | undefined;
		apiFramework?: string | undefined;
		browserOptional?: string | undefined;
		[key: string]: string | undefined;
	}

	export interface UniversalAdId {
		idRegistry: string;
		idValue: string;
	}

	export interface AdVerification {
		apiFramework: string | undefined;
		browserOptional: boolean;
		resource: string | undefined;
		vendor: string | undefined;
		type: string | undefined;
		parameters: string | undefined;
		trackingEvents: TrackingEvents;
	}

	export interface Category {
		authority: string;
		value: string;
	}

	export interface ViewableImpression {
		id: string | undefined;
		viewable: string[];
		notViewable: string[];
		viewUndetermined: string[];
	}

	export interface BlockedAdCategories {
		authority: string;
		value: string;
	}

	export interface AdParameters {
		value: string;
		xmlEncoded: string | undefined;
	}

	export interface Survey {
		value: string;
		type: string | undefined;
	}

	export interface IconClickFallbackImage {
		url: string | undefined;
		width: string | undefined;
		height: string | undefined;
	}

	export type VastListener = (values: EventValues) => void;

	export interface EventValues {
		ERRORCODE?: number;
		ERRORMESSAGE?: string;
		extensions?: Extension[];
		system?: AdSystem;
		message?: string;
		parentElement?: string;
		specVersion?: number;
		url?: string;
		previousUrl?: string;
		wrapperDepth?: number;
		maxWrapperDepth?: number;
		timeout?: number;
		wrapperAd?: Ad;
		error?: Error;
		duration?: number;
		byteLength?: number;
		statusCode?: number;
		type?: string;
		adIndex?: number;
	}
}
