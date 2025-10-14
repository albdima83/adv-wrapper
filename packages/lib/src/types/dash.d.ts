export type BitrateInfo = {
	bitrate: number;
	width?: number;
	height?: number;
	index: number;
	qualityIndex: number;
	mediaType: string;
	mimeType: string;
	codecs: string[];
};

export type StreamInfo = {
	id: string;
	index: number;
	type: "video" | "audio" | "text";
	isText: boolean;
	isActive: boolean;
	bitrateList?: BitrateInfo[];
};

export type DashInstance = {
	on(event: string | number, listener: (data?: unknown) => void): void;
	off(event: string | number, listener: (data?: unknown) => void): void;
	duration(): number | undefined;
	initialize(video: HTMLVideoElement, src: string, autoplay: boolean): void;
	reset(): void;
	updateSettings(settings: unknown): void;
	getBitrateInfoListFor(mediaType: "video" | "audio"): BitrateInfo[];
	getStreamsInfo(): StreamInfo[];
};

export type DashLibrary = {
	MediaPlayer: {
		(): { create(): DashInstance }; // callable factory
		new (): { create(): DashInstance }; // also callable with 'new'
	};
};
