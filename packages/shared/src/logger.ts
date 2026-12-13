/**
 * Centralized logging configuration using Pino.
 * Provides structured JSON logging with context support.
 */

import { createRequire } from "node:module";
import type { LoggerOptions, Logger as PinoLogger, TransportSingleOptions } from "pino";

const require = createRequire(import.meta.url);

type PinoStatic = ((options?: LoggerOptions) => PinoLogger) & {
	readonly stdTimeFunctions: {
		readonly isoTime: () => string;
	};
};

function createFallbackLogger(context: Record<string, unknown> = {}): PinoLogger {
	const noop = () => {};

	const logger = {
		level: "info",
		child(childContext: Record<string, unknown>) {
			return createFallbackLogger({ ...context, ...childContext });
		},
		trace: noop,
		debug: noop,
		info: noop,
		warn: noop,
		error: noop,
		fatal: noop,
	} as unknown as PinoLogger;

	return logger;
}

/**
 * Log levels available in the application
 */
export type LogLevel = "fatal" | "error" | "warn" | "info" | "debug" | "trace";

/**
 * Configuration options for the logger
 */
export interface LoggerConfig {
	level: LogLevel;
	name: string;
	prettyPrint: boolean;
}

/**
 * Default logger configuration
 */
const defaultConfig: LoggerConfig = {
	level: (process.env["LOG_LEVEL"] as LogLevel | undefined) ?? "info",
	name: "my-second-brain",
	prettyPrint: process.env["NODE_ENV"] !== "production",
};

/**
 * Creates the transport configuration based on environment
 */
function createTransport(prettyPrint: boolean): TransportSingleOptions | null {
	if (prettyPrint) {
		return {
			target: "pino-pretty",
			options: {
				colorize: true,
				translateTime: "SYS:standard",
				ignore: "pid,hostname",
			},
		};
	}
	return null;
}

/**
 * Creates a configured pino logger instance
 */
function createLogger(config: LoggerConfig = defaultConfig): PinoLogger {
	try {
		const pino = require("pino") as PinoStatic;
		const transport = createTransport(config.prettyPrint);

		const options: LoggerOptions = {
			name: config.name,
			level: config.level,
			formatters: {
				level: (label) => ({ level: label }),
			},
			timestamp: pino.stdTimeFunctions.isoTime,
		};

		if (transport !== null) {
			options.transport = transport;
		}

		return pino(options);
	} catch {
		return createFallbackLogger({ module: config.name });
	}
}

let loggerInstance: PinoLogger | null = null;

function getLogger(): PinoLogger {
	if (loggerInstance === null) {
		loggerInstance = createLogger();
	}
	return loggerInstance;
}

function createLoggerProxy(): PinoLogger {
	return new Proxy({} as PinoLogger, {
		get(_target, prop, receiver) {
			const logger = getLogger() as unknown as object;
			const value = Reflect.get(logger, prop, receiver);
			return typeof value === "function" ? value.bind(logger) : value;
		},
		set(_target, prop, value, receiver) {
			return Reflect.set(getLogger() as unknown as object, prop, value, receiver);
		},
	});
}

/**
 * Main logger instance for the application
 */
export const logger = createLoggerProxy();

/**
 * Creates a child logger with additional context
 * Useful for adding request IDs, user context, etc.
 */
export function createChildLogger(context: Record<string, unknown>): PinoLogger {
	return getLogger().child(context);
}

/**
 * Creates a logger for a specific module/service
 */
export function createModuleLogger(moduleName: string): PinoLogger {
	return getLogger().child({ module: moduleName });
}

/**
 * Logs an error with full context
 */
export function logError(
	log: PinoLogger,
	error: Error,
	message: string,
	context?: Record<string, unknown>,
): void {
	log.error(
		{
			err: {
				name: error.name,
				message: error.message,
				stack: error.stack,
			},
			...context,
		},
		message,
	);
}

/**
 * Creates a request logger with correlation ID
 */
export function createRequestLogger(requestId: string, userId?: string): PinoLogger {
	return getLogger().child({
		requestId,
		...(userId !== undefined ? { userId } : {}),
	});
}

/**
 * Performance timing helper
 */
export function logTiming(
	log: PinoLogger,
	operation: string,
	startTime: number,
	metadata?: Record<string, unknown>,
): void {
	const duration = Date.now() - startTime;
	log.info({ operation, durationMs: duration, ...metadata }, `${operation} completed`);
}

/**
 * Re-export pino types for convenience
 */
export type { Logger } from "pino";
