export interface MessageResponse<Data> {
	data: {
		id?: string;
		result: {
			type: typeof HTMLVideoElement;
			payload?: Data;
		};
	};
}

export type IFrameMessageEvent = MessageEvent<MessageData>;

export interface AppMessageParams {
	setAppToReload?: boolean;
	removeFromHistory?: boolean;
}

export type MessageData = IframeMessagePlayerRequest;

export interface IframeMessagePlayerRequestLoadParams {
	src: string;
	mimeType: string | undefined;
}

export type IframeMessagePlayerRequest = {
	type: "player";
} & (
	| {
			action: "load";
			params?: IframeMessagePlayerRequestLoadParams;
	  }
	| {
			action: "skip" | "pause" | "play" | "stop";
	  }
);
