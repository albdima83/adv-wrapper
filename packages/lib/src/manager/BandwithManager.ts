import { fetchWithTimeout } from "../helpers/request";

const BANDWIDTH_FILE_URL = "https://adv.eu.ngrok.io/assets/bandwidth-100kb.bin";
const BANDWIDTH_FILE_SIZE_BYTES = 100 * 1024; // 100 KB

type MediaType =
	| "mean"
	| "median"
	| "geometric"
	| "harmonic"
	| "ema"
	| "medianEma"
	| "trimmedMedianEma"
	| "dynamicTrimMedianEma";

interface BandwidthManagerOptions {
	maxSamples: number;
	mediaType: MediaType;
	alpha?: number;
	trimPercent?: number;
	dynamicTrimFactor?: number;
	fileUrl?: string;
	fileSizeBytes?: number;
	timeoutMs?: number; // Added timeout option
}

/**
 * BandwidthManager class to measure and manage bandwidth using different statistical methods.
 * It supports mean, median, geometric mean, harmonic mean, and exponential moving average (EMA).
 * The class maintains a list of recent measurements and provides methods to compute the average bandwidth.
 */
class BandwidthManager {
	private measurements: number[] = [];
	private maxSamples: number;
	private mediaType: MediaType;
	private alpha: number; // coefficient for EMA
	private emaValue: number | undefined = undefined;
	private trimPercent: number;
	private dynamicTrimFactor: number;
	private fileUrl: string;
	private fileSizeBytes: number;
	private timeoutMs: number; // Added timeout property
	private measurementInProgress: boolean = false; // Track if measurement is in progress
	private intervalId: ReturnType<typeof setInterval> | undefined = undefined;

	constructor(
		{
			maxSamples,
			mediaType,
			alpha,
			trimPercent, // 10% outlier low/high scartati
			dynamicTrimFactor,
			fileUrl,
			fileSizeBytes,
			timeoutMs, // Added timeout parameter
		}: BandwidthManagerOptions = {
			maxSamples: 5,
			mediaType: "mean",
			alpha: 0.5,
			trimPercent: 0.1,
			dynamicTrimFactor: 1.5,
			fileUrl: BANDWIDTH_FILE_URL,
			fileSizeBytes: BANDWIDTH_FILE_SIZE_BYTES,
			timeoutMs: 3000, // Default 3 seconds timeout
		},
	) {
		this.maxSamples = maxSamples;
		this.mediaType = mediaType;
		this.alpha = alpha || 0.5;
		this.trimPercent = trimPercent || 0.1;
		this.dynamicTrimFactor = dynamicTrimFactor || 1.5;
		this.fileSizeBytes = fileSizeBytes || BANDWIDTH_FILE_SIZE_BYTES;
		this.fileUrl = this.getFileNameFromUrl(fileUrl || BANDWIDTH_FILE_URL);
		this.timeoutMs = timeoutMs || 3000;
	}

	private async measureSingle(timeoutMs?: number): Promise<number> {
		const timeout = timeoutMs || this.timeoutMs;
		const startTime = new Date().getTime();
		const response = await fetchWithTimeout(this.fileUrl, {
			requestInit: {
				method: "GET",
				cache: "no-store",
			},
			timeout,
		});

		if (!response.ok) {
			throw new Error(`Unable to download the test file: ${response.statusText}`);
		}
		await response.blob();
		const endTime = new Date().getTime();
		const durationSeconds = (endTime - startTime) / 1000;

		const bandwidthKbps = (this.fileSizeBytes * 8) / durationSeconds / 1000;
		// Reduce occasional spikes slightly
		const adjustedBandwidth = bandwidthKbps * 0.9;
		return adjustedBandwidth;
	}

	/**
	 * Measure bandwidth with optional timeout override
	 * @param timeoutMs - Optional timeout override for this specific measurement
	 * @returns Promise<number> - Bandwidth in Kbps
	 */
	public async measure(timeoutMs?: number): Promise<number> {
		// Prevent multiple simultaneous measurements
		if (this.measurementInProgress) {
			console.warn("Bandwidth measurement already in progress, skipping...");
			return this.getAverage() || 500; // Return current average or fallback
		}

		this.measurementInProgress = true;

		try {
			const bandwidth = await this.measureSingle(timeoutMs);
			this.measurements.push(bandwidth);

			// Keep only the latest `maxSamples` measurements
			if (this.measurements.length > this.maxSamples) {
				this.measurements.shift();
			}

			let result: number;

			switch (this.mediaType) {
				case "dynamicTrimMedianEma": {
					const dynTrimMedian = this.computeDynamicTrimMedian(this.measurements, this.dynamicTrimFactor);
					result = this.applyEma(dynTrimMedian);
					break;
				}
				case "trimmedMedianEma": {
					const trimmedMedian = this.computeTrimmedMedian(this.measurements, this.trimPercent);
					result = this.applyEma(trimmedMedian);
					break;
				}
				case "medianEma": {
					const medianValue = this.computeMedian(this.measurements);
					result = this.applyEma(medianValue);
					break;
				}
				case "ema": {
					result = this.applyEma(bandwidth);
					break;
				}
				default: {
					result = this.getAverage();
					break;
				}
			}

			console.log(`Bandwidth measured: ${bandwidth.toFixed(2)} Kbps, Average: ${result.toFixed(2)} Kbps`);
			return result;
		} finally {
			this.measurementInProgress = false;
		}
	}

	/**
	 * Measure bandwidth multiple times with timeout
	 * @param count - Number of measurements to take
	 * @param intervalMs - Interval between measurements in milliseconds
	 * @param timeoutMs - Timeout for each individual measurement
	 * @returns Promise<number[]> - Array of bandwidth measurements
	 */
	public async measureMultiple(
		count: number,
		intervalMs: number = 1000,
		timeoutMs?: number,
	): Promise<number[]> {
		const results: number[] = [];

		for (let i = 0; i < count; i++) {
			try {
				const bandwidth = await this.measure(timeoutMs);
				results.push(bandwidth);

				// Wait before next measurement (except for the last one)
				if (i < count - 1) {
					await new Promise((resolve) => setTimeout(resolve, intervalMs));
				}
			} catch (error) {
				console.error(`Measurement ${i + 1} failed:`, error);
				results.push(500); // Fallback value
			}
		}

		return results;
	}

	/**
	 * Start continuous bandwidth monitoring
	 * @param intervalMs - Interval between measurements in milliseconds
	 * @param timeoutMs - Timeout for each measurement
	 * @returns Function to stop monitoring
	 */
	public startContinuousMonitoring(intervalMs: number = 3000): void {
		this.stopContinuousMonitoring();
		console.log("@@@@@@@@@@@@ startContinuousMonitoring: ", intervalMs);
		this.intervalId = setInterval(async () => {
			try {
				await this.measure();
			} catch (error) {
				console.error("Continuous bandwidth monitoring error:", error, intervalMs);
			}
		}, intervalMs);
	}

	public stopContinuousMonitoring(): void {
		clearInterval(this.intervalId as ReturnType<typeof setInterval>);
		this.intervalId = undefined;
	}

	/**
	 * Get the current timeout setting
	 */
	public getTimeout(): number {
		return this.timeoutMs;
	}

	/**
	 * Update the default timeout
	 * @param timeoutMs - New timeout in milliseconds
	 */
	public setTimeout(timeoutMs: number): void {
		this.timeoutMs = timeoutMs;
	}

	/**
	 * Check if measurement is currently in progress
	 */
	public isMeasuring(): boolean {
		return this.measurementInProgress;
	}

	public getAverage(): number {
		const values = [...this.measurements];
		if (values.length === 0) return 0;

		switch (this.mediaType) {
			case "median": {
				values.sort((a, b) => a - b);
				const mid = Math.floor(values.length / 2);
				return values.length % 2 !== 0 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
			}
			case "geometric": {
				return Math.pow(
					values.reduce((acc, val) => acc * val, 1),
					1 / values.length,
				);
			}
			case "harmonic": {
				return values.length / values.reduce((acc, val) => acc + 1 / val, 0);
			}
			case "mean":
			default: {
				return values.reduce((acc, val) => acc + val, 0) / values.length;
			}
		}
	}

	private getFileNameFromUrl(url: string): string {
		if (url.startsWith("http") || url.startsWith("https")) {
			return url;
		}
		const currentScript =
			document.currentScript ||
			(() => {
				// Fallback: last script in document
				const scripts = document.getElementsByTagName("script");
				return scripts[scripts.length - 1];
			})();
		console.log("currentScript", currentScript);
		const scriptUrl =
			"src" in currentScript ? currentScript.src || window.location.href : window.location.href;

		return new URL(url, scriptUrl).href.toString();
	}

	private applyEma(value: number): number {
		if (this.emaValue) {
			this.emaValue = this.alpha * value + (1 - this.alpha) * this.emaValue;
		} else {
			this.emaValue = value;
		}
		return this.emaValue;
	}

	private computeMedian(values: number[]): number {
		const sorted = [...values].sort((a, b) => a - b);
		const mid = Math.floor(sorted.length / 2);
		return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
	}

	private computeTrimmedMedian(values: number[], trimPercent: number): number {
		if (values.length === 0) return 0;
		const sorted = [...values].sort((a, b) => a - b);
		const trimCount = Math.floor(values.length * trimPercent);
		const trimmed = sorted.slice(trimCount, sorted.length - trimCount);
		return this.computeMedian(trimmed);
	}

	private computeDynamicTrimMedian(values: number[], k: number): number {
		if (values.length === 0) return 0;
		const sorted = [...values].sort((a, b) => a - b);
		const q1Index = Math.floor((sorted.length - 1) * 0.25);
		const q3Index = Math.floor((sorted.length - 1) * 0.75);
		const q1 = sorted[q1Index];
		const q3 = sorted[q3Index];
		const iqr = q3 - q1;

		const lowerBound = q1 - k * iqr;
		const upperBound = q3 + k * iqr;
		const filtered = sorted.filter((v) => v >= lowerBound && v <= upperBound);

		return this.computeMedian(filtered.length ? filtered : sorted); // fallback se tutto scartato
	}
}

export { MediaType, BandwidthManagerOptions, BandwidthManager };
