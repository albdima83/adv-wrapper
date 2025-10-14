export type LogLevel = "fatal" | "error" | "warn" | "info" | "debug" | "trace";

type ConsoleFn = (...args: unknown[]) => void;

// interface LogEntry {
// 	timestamp: string;
// 	level: LogLevel;
// 	tag: string;
// 	message: unknown;
// 	args: unknown[];
// }

const LOG_LEVEL_ORDERS: Array<LogLevel> = ["trace", "debug", "info", "warn", "error", "fatal"];

const safeConsole = (fn?: ConsoleFn): ConsoleFn => {
	if (typeof fn === "function") {
		return fn.bind(console);
	}
	return console.log.bind(console);
};

const MAP_CONSOLE_FN: Record<LogLevel, keyof Console> = {
	debug: "debug",
	info: "info",
	warn: "warn",
	error: "error",
	fatal: "error",
	trace: "trace",
};

/**
 * Simple AdsLogger to formatted log and use speiecific console function if it is supported
 */
class AdsLogger {
	private enable: boolean;
	private level: LogLevel;
	//private buffer: LogEntry[] = [];

	constructor(config: { enable?: boolean; level?: LogLevel }) {
		const debugLocalStorage =
			"localStorage" in globalThis ? Boolean(globalThis.localStorage?.getItem("advDebug") || false) : false;
		this.enable = config.enable || debugLocalStorage;
		this.level = config.level || "info";
	}

	public debug(tag: string, message: string, ...args: unknown[]) {
		this.log("debug", tag, message, ...args);
	}

	public info(tag: string, message: string, ...args: unknown[]) {
		this.log("info", tag, message, ...args);
	}

	public warn(tag: string, message: string, ...args: unknown[]) {
		this.log("warn", tag, message, ...args);
	}

	public error(tag: string, message: string, ...args: unknown[]) {
		this.log("error", tag, message, ...args);
	}

	public setLogLevel(level: LogLevel) {
		this.level = level;
	}

	public setEnable(enable: boolean) {
		this.enable = enable;
	}

	private log(level: LogLevel, tag: string, message: string, ...args: unknown[]) {
		if (!this.enable) {
			return;
		}

		if (LOG_LEVEL_ORDERS.indexOf(level) >= LOG_LEVEL_ORDERS.indexOf(this.level)) {
			const timestamp = new Date().toISOString();
			const fnName = MAP_CONSOLE_FN[level] ?? "log";
			const fn = console[fnName] as (...args: unknown[]) => void;
			if (typeof fn !== "function") {
				return;
			}
			const safeFn = safeConsole(fn);
			// Avoid logging functions directly to prevent potential issues
			const safeMessage = typeof message === "function" ? "[Function]" : message;
			const safeArgs = args.map((a) => (typeof a === "function" ? "[Function]" : a));
			safeFn(`[${timestamp}][${level.toUpperCase()}][${tag}]`, safeMessage, ...safeArgs);
		}
	}
}

const logger = new AdsLogger({
	enable: true, //process.env.NODE_ENV !== "production",
	level: "debug", //(process.env.LOG_LEVEL as LogLevel) ?? "error",
});

export default logger;
