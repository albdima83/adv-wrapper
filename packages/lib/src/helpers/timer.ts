/**
 * Function to debounce another function
 * @param func
 * @param delay
 * @param immediate
 * @returns
 */
export function debounce<T extends (...args: unknown[]) => void>(
	func: T,
	delay: number,
	immediate: boolean = false,
): T & { cancel: () => void } {
	let timeoutId: NodeJS.Timeout | null = null;
	let isFirstCall = true;

	const debouncedFunction = ((...args: Parameters<T>) => {
		const callNow = immediate && isFirstCall;

		if (timeoutId) {
			clearTimeout(timeoutId);
		}

		if (callNow) {
			isFirstCall = false;
			func(...args);
		}

		timeoutId = setTimeout(() => {
			timeoutId = null;
			if (!callNow) {
				func(...args);
			}
		}, delay);
	}) as T & { cancel: () => void };

	debouncedFunction.cancel = () => {
		if (timeoutId) {
			clearTimeout(timeoutId);
			timeoutId = null;
		}
		isFirstCall = true;
	};

	return debouncedFunction;
}

/**
 * Creates a timeout wrapper for preload operations
 * @param operation - The async operation to execute
 * @param timeout - Timeout in milliseconds (0 = no timeout)
 * @param src - Source URL for error messages
 * @param type - Video type for error messages
 * @returns Promise that resolves/rejects based on operation or timeout
 */
export function withTimeout<T>(operation: () => Promise<T>, timeout: number): Promise<T> {
	if (timeout <= 0) {
		// No timeout, execute operation directly
		return operation();
	}

	return new Promise<T>((resolve, reject) => {
		let isCompleted = false;

		// Set up timeout
		const timeoutId = setTimeout(() => {
			if (!isCompleted) {
				isCompleted = true;
				reject(new Error(`Operation timed out after ${timeout} ms`));
			}
		}, timeout);

		// Execute the operation
		operation()
			.then((result) => {
				if (!isCompleted) {
					isCompleted = true;
					clearTimeout(timeoutId);
					resolve(result);
				}
			})
			.catch((error) => {
				if (!isCompleted) {
					isCompleted = true;
					clearTimeout(timeoutId);
					reject(error);
				}
			});
	});
}
