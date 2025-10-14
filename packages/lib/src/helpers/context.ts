/**
 * Check if context inside in iFrame
 * @returns
 */
export function isInIframe(): boolean {
	return window.self !== window.top;
}
