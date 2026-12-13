/**
 * PostgreSQL-specific error types for database operations.
 */

import { AppError } from "@my-second-brain/shared";

/**
 * Error for database connection failures
 */
export class DatabaseConnectionError extends AppError {
	readonly code = "DATABASE_CONNECTION_ERROR";
	readonly statusCode = 503;

	constructor(message: string, context?: Record<string, unknown>) {
		super(`Database connection failed: ${message}`, context);
	}
}

/**
 * Error for database query failures
 */
export class DatabaseQueryError extends AppError {
	readonly code = "DATABASE_QUERY_ERROR";
	readonly statusCode = 500;

	constructor(operation: string, message: string, context?: Record<string, unknown>) {
		super(`Database ${operation} failed: ${message}`, { operation, ...context });
	}
}

/**
 * Error for unique constraint violations
 */
export class DuplicateKeyError extends AppError {
	readonly code = "DUPLICATE_KEY_ERROR";
	readonly statusCode = 409;

	constructor(entity: string, key: string, context?: Record<string, unknown>) {
		super(`${entity} with key '${key}' already exists`, { entity, key, ...context });
	}
}

/**
 * Error for foreign key constraint violations
 */
export class ForeignKeyError extends AppError {
	readonly code = "FOREIGN_KEY_ERROR";
	readonly statusCode = 400;

	constructor(message: string, context?: Record<string, unknown>) {
		super(`Foreign key constraint violation: ${message}`, context);
	}
}

/**
 * Union type of all database errors for Result typing
 */
export type DatabaseError =
	| DatabaseConnectionError
	| DatabaseQueryError
	| DuplicateKeyError
	| ForeignKeyError;

/**
 * Maps a database error to the appropriate DatabaseError type
 */
export function mapDatabaseError(error: unknown, operation: string): DatabaseError {
	if (error instanceof AppError) {
		return error as DatabaseError;
	}

	const errorMessage = error instanceof Error ? error.message : String(error);
	const errorCode = (error as { code?: string }).code;

	// PostgreSQL error codes
	if (errorCode === "23505") {
		// unique_violation
		return new DuplicateKeyError("record", "unknown", { originalError: errorMessage });
	}

	if (errorCode === "23503") {
		// foreign_key_violation
		return new ForeignKeyError(errorMessage);
	}

	if (errorCode === "ECONNREFUSED" || errorCode === "ENOTFOUND") {
		return new DatabaseConnectionError(errorMessage);
	}

	return new DatabaseQueryError(operation, errorMessage, {
		code: errorCode,
	});
}
