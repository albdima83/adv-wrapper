import { options } from "preact";

/**
 * Get an AbortSignal that aborts after the specified timeout.
 * Uses AbortSignal.timeout if available, otherwise creates a custom AbortController.
 * @param timeout
 * @returns
 */
export const getSignalTimeout = (timeout: number): AbortSignal | undefined => {
	if (typeof AbortController === "undefined") {
		return undefined;
	}

	if (timeout in AbortSignal && typeof AbortSignal.timeout === "function") {
		return AbortSignal.timeout(timeout);
	}
	const controller = new AbortController();
	setTimeout(() => controller.abort(), timeout);
	return controller.signal;
};

/**
 * Fetch utility with timeout support.
 * Uses AbortController if available, otherwise falls back to Promise.race.
 *
 * @param {string} url - The URL to fetch.
 * @param {Object} options - Fetch options (method, headers, body, etc.).
 * @param {number} timeout - Timeout in milliseconds.
 * @returns {Promise<Response>}
 */
export async function fetchWithTimeout(
	url: string,
	options: { requestInit?: RequestInit | undefined; timeout?: number | undefined } = {
		requestInit: {},
		timeout: 5000,
	},
): Promise<Response> {
	// If AbortController is supported
	const timeout = options.timeout || 5000;
	const requestInit = options.requestInit || {};
	if (typeof AbortController !== "undefined") {
		const signal = getSignalTimeout(timeout);
		const fetchPromise = fetch(url, { ...requestInit, signal });
		try {
			const response = await fetchPromise;
			return response;
		} catch (err) {
			if (
				err &&
				typeof err === "object" &&
				"name" in err &&
				(err as { name?: unknown }).name === "AbortError"
			) {
				throw new Error("Request timed out");
			}
			throw err;
		}
	} else {
		// Fallback: Use Promise.race to implement timeout
		const fetchPromise = fetch(url, requestInit);
		const timeoutPromise = new Promise<never>((_, reject) =>
			setTimeout(() => reject(new Error("Request timed out")), timeout),
		);
		return Promise.race([fetchPromise, timeoutPromise]) as Promise<Response>;
	}
}
