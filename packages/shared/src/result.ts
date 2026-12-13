/**
 * Result type for explicit error handling.
 * Inspired by Rust's Result<T, E> and functional programming patterns.
 *
 * Use this instead of throwing exceptions for expected errors.
 * Exceptions should only be used for truly exceptional/unexpected situations.
 */

/**
 * Represents a successful result containing a value of type T
 */
export interface Ok<T> {
	readonly ok: true;
	readonly value: T;
}

/**
 * Represents a failed result containing an error of type E
 */
export interface Err<E> {
	readonly ok: false;
	readonly error: E;
}

/**
 * A Result type that can be either Ok<T> or Err<E>
 */
export type Result<T, E> = Ok<T> | Err<E>;

/**
 * Creates a successful Result containing the given value
 */
export function ok<T>(value: T): Ok<T> {
	return { ok: true, value };
}

/**
 * Creates a failed Result containing the given error
 */
export function err<E>(error: E): Err<E> {
	return { ok: false, error };
}

/**
 * Type guard to check if a Result is Ok
 */
export function isOk<T, E>(result: Result<T, E>): result is Ok<T> {
	return result.ok;
}

/**
 * Type guard to check if a Result is Err
 */
export function isErr<T, E>(result: Result<T, E>): result is Err<E> {
	return !result.ok;
}

/**
 * Unwraps a Result, returning the value if Ok or throwing if Err
 * Use sparingly - prefer pattern matching with isOk/isErr
 */
export function unwrap<T, E>(result: Result<T, E>): T {
	if (isOk(result)) {
		return result.value;
	}
	throw new Error(`Attempted to unwrap an Err: ${JSON.stringify(result.error)}`);
}

/**
 * Unwraps a Result, returning the value if Ok or a default value if Err
 */
export function unwrapOr<T, E>(result: Result<T, E>, defaultValue: T): T {
	if (isOk(result)) {
		return result.value;
	}
	return defaultValue;
}

/**
 * Unwraps a Result, returning the error if Err or throwing if Ok
 */
export function unwrapErr<T, E>(result: Result<T, E>): E {
	if (isErr(result)) {
		return result.error;
	}
	throw new Error("Attempted to unwrapErr an Ok result");
}

/**
 * Maps a Result<T, E> to Result<U, E> by applying a function to Ok value
 */
export function map<T, E, U>(result: Result<T, E>, fn: (value: T) => U): Result<U, E> {
	if (isOk(result)) {
		return ok(fn(result.value));
	}
	return result;
}

/**
 * Maps a Result<T, E> to Result<T, F> by applying a function to Err value
 */
export function mapErr<T, E, F>(result: Result<T, E>, fn: (error: E) => F): Result<T, F> {
	if (isErr(result)) {
		return err(fn(result.error));
	}
	return result;
}

/**
 * Chains Result operations, returning the result of fn if Ok
 */
export function flatMap<T, E, U>(
	result: Result<T, E>,
	fn: (value: T) => Result<U, E>,
): Result<U, E> {
	if (isOk(result)) {
		return fn(result.value);
	}
	return result;
}

/**
 * Wraps a function that may throw into a Result-returning function
 */
export function tryCatch<T, E = Error>(fn: () => T, errorMapper?: (e: unknown) => E): Result<T, E> {
	try {
		return ok(fn());
	} catch (e) {
		if (errorMapper) {
			return err(errorMapper(e));
		}
		return err(e as E);
	}
}

/**
 * Wraps an async function that may throw into a Result-returning async function
 */
export async function tryCatchAsync<T, E = Error>(
	fn: () => Promise<T>,
	errorMapper?: (e: unknown) => E,
): Promise<Result<T, E>> {
	try {
		const value = await fn();
		return ok(value);
	} catch (e) {
		if (errorMapper) {
			return err(errorMapper(e));
		}
		return err(e as E);
	}
}

/**
 * Combines multiple Results into a single Result containing an array of values
 * Returns Err with the first error encountered
 */
export function all<T, E>(results: Result<T, E>[]): Result<T[], E> {
	const values: T[] = [];
	for (const result of results) {
		if (isErr(result)) {
			return result;
		}
		values.push(result.value);
	}
	return ok(values);
}

/**
 * Pattern matching helper for Result type
 */
export function match<T, E, U>(
	result: Result<T, E>,
	handlers: {
		ok: (value: T) => U;
		err: (error: E) => U;
	},
): U {
	if (isOk(result)) {
		return handlers.ok(result.value);
	}
	return handlers.err(result.error);
}
