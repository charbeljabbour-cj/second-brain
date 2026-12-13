/**
 * Centralized error types and helpers for the application.
 * All domain errors should extend AppError for consistent handling.
 */

/**
 * Base error class for all application errors
 */
export abstract class AppError extends Error {
	abstract readonly code: string;
	abstract readonly statusCode: number;
	readonly timestamp: Date;
	readonly context: Record<string, unknown> | undefined;

	constructor(message: string, context?: Record<string, unknown>) {
		super(message);
		this.name = this.constructor.name;
		this.timestamp = new Date();
		this.context = context;
		Error.captureStackTrace(this, this.constructor);
	}

	toJSON(): Record<string, unknown> {
		return {
			name: this.name,
			code: this.code,
			message: this.message,
			statusCode: this.statusCode,
			timestamp: this.timestamp.toISOString(),
			context: this.context,
		};
	}
}

/**
 * Error for validation failures (invalid input, schema violations)
 */
export class ValidationError extends AppError {
	readonly code = "VALIDATION_ERROR";
	readonly statusCode = 400;
}

/**
 * Error for resource not found scenarios
 */
export class NotFoundError extends AppError {
	readonly code = "NOT_FOUND";
	readonly statusCode = 404;

	constructor(resource: string, identifier: string, context?: Record<string, unknown>) {
		super(`${resource} not found: ${identifier}`, { resource, identifier, ...context });
	}
}

/**
 * Error for authentication failures
 */
export class AuthenticationError extends AppError {
	readonly code = "AUTHENTICATION_ERROR";
	readonly statusCode = 401;

	constructor(message = "Authentication required", context?: Record<string, unknown>) {
		super(message, context);
	}
}

/**
 * Error for authorization failures (user lacks permission)
 */
export class AuthorizationError extends AppError {
	readonly code = "AUTHORIZATION_ERROR";
	readonly statusCode = 403;

	constructor(message = "Access denied", context?: Record<string, unknown>) {
		super(message, context);
	}
}

/**
 * Error for conflicts (duplicate resources, optimistic locking failures)
 */
export class ConflictError extends AppError {
	readonly code = "CONFLICT";
	readonly statusCode = 409;
}

/**
 * Error for rate limiting
 */
export class RateLimitError extends AppError {
	readonly code = "RATE_LIMIT_EXCEEDED";
	readonly statusCode = 429;
	readonly retryAfter: number | undefined;

	constructor(
		message = "Rate limit exceeded",
		retryAfter?: number,
		context?: Record<string, unknown>,
	) {
		super(message, { retryAfter, ...context });
		this.retryAfter = retryAfter;
	}
}

/**
 * Error for external service failures
 */
export class ExternalServiceError extends AppError {
	readonly code = "EXTERNAL_SERVICE_ERROR";
	readonly statusCode = 502;
	readonly serviceName: string;

	constructor(serviceName: string, message: string, context?: Record<string, unknown>) {
		super(`${serviceName}: ${message}`, { serviceName, ...context });
		this.serviceName = serviceName;
	}
}

/**
 * Error for internal/unexpected errors
 */
export class InternalError extends AppError {
	readonly code = "INTERNAL_ERROR";
	readonly statusCode = 500;

	constructor(message = "An unexpected error occurred", context?: Record<string, unknown>) {
		super(message, context);
	}
}

/**
 * Type guard to check if an error is an AppError
 */
export function isAppError(error: unknown): error is AppError {
	return error instanceof AppError;
}

/**
 * Converts unknown errors to AppError instances
 */
export function toAppError(error: unknown): AppError {
	if (isAppError(error)) {
		return error;
	}

	if (error instanceof Error) {
		return new InternalError(error.message, {
			originalName: error.name,
			stack: error.stack,
		});
	}

	return new InternalError(String(error));
}

/**
 * Creates an error mapper function for use with Result.tryCatch
 */
export function createErrorMapper<T extends AppError>(
	ErrorClass: new (message: string, context?: Record<string, unknown>) => T,
	defaultMessage?: string,
): (e: unknown) => T {
	return (e: unknown) => {
		if (e instanceof Error) {
			return new ErrorClass(e.message, { originalError: e.name });
		}
		return new ErrorClass(defaultMessage ?? String(e));
	};
}
