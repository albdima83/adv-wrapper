import { debug } from "console";
import logger from "../helpers/logger";

type MessageHandler = (data: any, event: MessageEvent) => void;

interface AdsWrapperIFrameOptions {
	width?: string;
	height?: string;
	className?: string;
	origin?: string; // expected iframe origin
	handshakeTimeout?: number;
	maxHandshakeRetries?: number;
}

interface RequestCallbacks {
	resolve: (value: any) => void;
	reject: (reason?: any) => void;
	timeoutId: number;
}

function generateUniqueIframeId(): string {
	let id = "";
	if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
		id = `${crypto.randomUUID()}`;
	} else {
		id = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
	}
	return `adm-adv-iframe-${id}`;
}

const TAG = "AdsWrapperIFrame";

class AdsWrapperIFrame {
	private iframe: HTMLIFrameElement | null = null;
	private observer: IntersectionObserver | null = null;
	private handlers: Map<string, MessageHandler> = new Map();
	private queue: { action: string; payload?: any }[] = [];
	private isReady = false;
	private handshakeTimer: number | null = null;
	private handshakeAttempts = 0;
	private readyPromise: Promise<void>;
	private readyResolve?: () => void;
	private readyReject?: (reason?: any) => void;
	private requestIdCounter = 0;
	private pendingRequests = new Map<string, RequestCallbacks>();
	private id: string;

	constructor(
		private container: HTMLElement,
		private src: string,
		private options: AdsWrapperIFrameOptions = {},
	) {
		this.id = generateUniqueIframeId();
		this.readyPromise = new Promise<void>((resolve, reject) => {
			this.readyResolve = resolve;
			this.readyReject = reject;
		});
	}

	public init() {
		// if ("IntersectionObserver" in window) {
		// 	this.observer = new IntersectionObserver((entries) => {
		// 		entries.forEach((entry) => {
		// 			if (entry.isIntersecting) {
		// 				this.loadIframe();
		// 				this.observer?.disconnect();
		// 			}
		// 		});
		// 	});
		// 	this.observer.observe(this.container);
		// } else {
		// 	this.loadIframe();
		// }
		this.loadIframe();
		window.addEventListener("message", this.onMessage);
	}

	public async waitUntilReady(): Promise<void> {
		return this.readyPromise;
	}

	public postMessage(action: string, payload?: any) {
		if (!this.isReady || !this.iframe?.contentWindow) {
			this.queue.push({ action, payload });
			return;
		}
		this.iframe.contentWindow.postMessage({ action, payload }, this.options.origin || "*");
	}

	public show(): void {
		const iframe = this.iframe;
		if (!iframe) {
			return;
		}
		iframe.style.display = "block";
		iframe.style.visibility = "visible";
		iframe.style.opacity = "1";
	}

	public hide(): void {
		const iframe = this.iframe;
		if (!iframe) {
			return;
		}
		iframe.style.display = "block";
		iframe.style.visibility = "visible";
		iframe.style.opacity = "1";
	}

	private serializePayload(payload: any): any {
		if (payload === null || payload === undefined) {
			return payload;
		}

		try {
			// For arrays, don't double-stringify them
			if (Array.isArray(payload)) {
				logger.debug(TAG, `Sending array with ${payload.length} items directly`);
				// Ensure each item is serializable
				return payload
					.map((item, index) => {
						try {
							// Test serialization
							JSON.stringify(item);
							return item;
						} catch (error) {
							logger.warn(TAG, `Failed to validate array item at index ${index}:`, error);
							return null;
						}
					})
					.filter((item) => item !== null);
			}

			// For other objects, serialize normally
			if (typeof payload === "object") {
				return JSON.parse(JSON.stringify(payload));
			}

			return payload;
		} catch (error) {
			logger.error(TAG, "Failed to serialize payload:", error);
			return null;
		}
	}

	/**
	 * Request/response API: returns a Promise resolved by child reply
	 */
	public request(action: string, payload?: any, timeout = 5000): Promise<any> {
		logger.debug(
			TAG,
			"request",
			action,
			Array.isArray(payload) ? `array[${payload.length}]` : typeof payload,
		);

		return new Promise((resolve, reject) => {
			const requestId = `req_${++this.requestIdCounter}`;

			try {
				// Use improved serialization
				const serializedPayload = this.serializePayload(payload);
				const msg = { action, payload: serializedPayload, requestId };

				logger.debug(TAG, "Sending request:", {
					action,
					requestId,
					payloadType: Array.isArray(serializedPayload)
						? `array[${serializedPayload.length}]`
						: typeof serializedPayload,
					payloadSize: JSON.stringify(serializedPayload).length,
				});

				if (!this.isReady || !this.iframe?.contentWindow) {
					this.queue.push(msg);
				} else {
					this.iframe.contentWindow.postMessage(msg, this.options.origin || "*");
				}

				const timeoutId = window.setTimeout(() => {
					this.pendingRequests.delete(requestId);
					reject(new Error(`Request timeout: ${action}`));
				}, timeout);

				this.pendingRequests.set(requestId, { resolve, reject, timeoutId });
			} catch (error) {
				logger.error(TAG, "Failed to create request:", error);
				reject(error);
			}
		});
	}

	public on(action: string, handler: MessageHandler) {
		this.handlers.set(action, handler);
	}

	public destroy() {
		this.observer?.disconnect();
		window.removeEventListener("message", this.onMessage);
		if (this.handshakeTimer) {
			window.clearTimeout(this.handshakeTimer);
		}
		this.container.innerHTML = "";
		this.iframe = null;
		this.handlers.clear();
		this.queue = [];
		this.isReady = false;
		this.handshakeAttempts = 0;

		this.pendingRequests.forEach((req) => {
			clearTimeout(req.timeoutId);
			req.reject("Destroyed before reply");
		});
		this.pendingRequests.clear();

		this.readyReject?.("Destroyed before ready");
	}

	// --- Private methods ---

	private loadIframe() {
		console.log("loadIframe");
		if (this.iframe) {
			return;
		}
		this.iframe = document.createElement("iframe");
		this.iframe.src = this.src;
		this.iframe.id = this.id;
		this.iframe.allow = "autoplay";
		this.iframe.width = this.options.width || "100%";
		this.iframe.height = this.options.height || "100%";
		this.iframe.style.border = "0";
		this.iframe.style.overflow = "hidden";
		this.iframe.style.position = "absolute";
		this.iframe.style.zIndex = "9999";
		this.iframe.style.left = "0";
		this.iframe.style.top = "0";
		this.iframe.style.right = "0";
		this.iframe.style.bottom = "0";
		if (this.options.className) {
			this.iframe.className = this.options.className;
		}
		const container = this.container || window.document.body;
		this.container = container;
		this.container.appendChild(this.iframe);
		this.startHandshakeCheck();
	}

	private startHandshakeCheck() {
		const timeout = this.options.handshakeTimeout ?? 3000;
		const maxRetries = this.options.maxHandshakeRetries ?? 3;

		this.handshakeTimer = window.setTimeout(() => {
			if (!this.isReady && this.iframe?.contentWindow) {
				this.handshakeAttempts++;
				console.warn(`[LazyLoadIframeMessenger] Handshake attempt ${this.handshakeAttempts}`);
				this.iframe.contentWindow.postMessage({ action: "ping" }, this.options.origin || "*");
				if (this.handshakeAttempts < maxRetries) {
					this.startHandshakeCheck();
				} else {
					this.readyReject?.(new Error("Handshake failed: child did not respond"));
				}
			}
		}, timeout);
	}

	private onMessage = (event: MessageEvent) => {
		if (this.options.origin && event.origin !== this.options.origin) return;
		const { action, payload, height, requestId, replyTo, error } = event.data || {};
		// Handshake
		if (action === "ready") {
			this.isReady = true;
			if (this.handshakeTimer) {
				window.clearTimeout(this.handshakeTimer);
			}

			// Flush queued messages
			while (this.queue.length > 0 && this.iframe?.contentWindow) {
				const msg = this.queue.shift()!;
				this.iframe.contentWindow.postMessage(msg, this.options.origin || "*");
			}

			this.readyResolve?.();
			return;
		}

		// Handle request reply
		if (replyTo) {
			const cb = this.pendingRequests.get(replyTo);
			if (cb) {
				clearTimeout(cb.timeoutId);
				this.pendingRequests.delete(replyTo);
				if (error) {
					cb.reject(error);
				} else {
					cb.resolve(payload);
				}
			}
			return;
		}

		// Handle resize
		if (action === "resize" && this.iframe) {
			if (typeof height === "number") {
				this.iframe.style.height = `${height}px`;
			}
			return;
		}

		// Handle normal subscribed events
		if (action && this.handlers.has(action)) {
			this.handlers.get(action)?.(payload, event);
		}
	};
}

export { AdsWrapperIFrameOptions, AdsWrapperIFrame };
