/**
 * @my-second-brain/shared
 *
 * Core utilities shared across all packages and services.
 */

// Result type for explicit error handling
export {
	type Result,
	type Ok,
	type Err,
	ok,
	err,
	isOk,
	isErr,
	unwrap,
	unwrapOr,
	unwrapErr,
	map,
	mapErr,
	flatMap,
	tryCatch,
	tryCatchAsync,
	all,
	match,
} from "./result.ts";

// Error types and helpers
export {
	AppError,
	ValidationError,
	NotFoundError,
	AuthenticationError,
	AuthorizationError,
	ConflictError,
	RateLimitError,
	ExternalServiceError,
	InternalError,
	isAppError,
	toAppError,
	createErrorMapper,
} from "./errors.ts";

// Logger
export {
	logger,
	createChildLogger,
	createModuleLogger,
	createRequestLogger,
	logError,
	logTiming,
	type LogLevel,
	type LoggerConfig,
	type Logger,
} from "./logger.ts";

// Environment variable access
export {
	getRequiredEnv,
	getOptionalEnv,
	getMaybeEnv,
	getRequiredEnvAsNumber,
	getOptionalEnvAsNumber,
	getEnvAsBoolean,
	getEnvironment,
	isProduction,
	isDevelopment,
	isTest,
	type Environment,
	db,
	api,
	publishing,
	service,
	logging,
} from "./env.ts";

// Telemetry (OpenTelemetry instrumentation)
export {
	// Setup
	initTelemetry,
	shutdownTelemetry,
	type TelemetryConfig,
	// Tracing
	withSpan,
	withSpanAsync,
	createSpan,
	recordException,
	setSpanAttribute,
	setSpanAttributes,
	getActiveSpan,
	getTraceId,
	type SpanOptions,
	// Metrics
	createCounter,
	createHistogram,
	createUpDownCounter,
	createObservableGauge,
	recordMetric,
	incrementCounter,
	type MetricOptions,
	// Operations
	createOperationLogger,
	withOperation,
	withOperationAsync,
	type OperationContext,
	type OperationResult,
} from "./telemetry/index.ts";

// =============================================================================
// AI Pricing
// =============================================================================

export {
	calculateAiCost,
	getModelPricing,
	getModelProvider,
	listKnownModels,
	type ModelPricing,
	type AiUsageCost,
} from "./ai-pricing.ts";
