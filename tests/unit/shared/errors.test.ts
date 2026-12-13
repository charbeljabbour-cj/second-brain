import { describe, expect, test } from "bun:test";
import {
	AuthenticationError,
	AuthorizationError,
	ConflictError,
	ExternalServiceError,
	InternalError,
	NotFoundError,
	RateLimitError,
	ValidationError,
	createErrorMapper,
	isAppError,
	toAppError,
} from "@my-second-brain/shared";

describe("Error types", () => {
	describe("ValidationError", () => {
		test("creates error with correct properties", () => {
			const error = new ValidationError("Invalid input", { field: "email" });

			expect(error.message).toBe("Invalid input");
			expect(error.code).toBe("VALIDATION_ERROR");
			expect(error.statusCode).toBe(400);
			expect(error.context).toEqual({ field: "email" });
			expect(error.timestamp).toBeInstanceOf(Date);
		});
	});

	describe("NotFoundError", () => {
		test("creates error with formatted message", () => {
			const error = new NotFoundError("User", "123");

			expect(error.message).toBe("User not found: 123");
			expect(error.code).toBe("NOT_FOUND");
			expect(error.statusCode).toBe(404);
			expect(error.context).toEqual({ resource: "User", identifier: "123" });
		});
	});

	describe("AuthenticationError", () => {
		test("creates error with default message", () => {
			const error = new AuthenticationError();

			expect(error.message).toBe("Authentication required");
			expect(error.code).toBe("AUTHENTICATION_ERROR");
			expect(error.statusCode).toBe(401);
		});
	});

	describe("AuthorizationError", () => {
		test("creates error with default message", () => {
			const error = new AuthorizationError();

			expect(error.message).toBe("Access denied");
			expect(error.code).toBe("AUTHORIZATION_ERROR");
			expect(error.statusCode).toBe(403);
		});
	});

	describe("ConflictError", () => {
		test("creates error with correct status code", () => {
			const error = new ConflictError("Resource already exists");

			expect(error.message).toBe("Resource already exists");
			expect(error.code).toBe("CONFLICT");
			expect(error.statusCode).toBe(409);
		});
	});

	describe("RateLimitError", () => {
		test("creates error with retry after", () => {
			const error = new RateLimitError("Too many requests", 60);

			expect(error.message).toBe("Too many requests");
			expect(error.code).toBe("RATE_LIMIT_EXCEEDED");
			expect(error.statusCode).toBe(429);
			expect(error.retryAfter).toBe(60);
		});
	});

	describe("ExternalServiceError", () => {
		test("creates error with service name in message", () => {
			const error = new ExternalServiceError("Readwise", "API timeout");

			expect(error.message).toBe("Readwise: API timeout");
			expect(error.code).toBe("EXTERNAL_SERVICE_ERROR");
			expect(error.statusCode).toBe(502);
			expect(error.serviceName).toBe("Readwise");
		});
	});

	describe("InternalError", () => {
		test("creates error with default message", () => {
			const error = new InternalError();

			expect(error.message).toBe("An unexpected error occurred");
			expect(error.code).toBe("INTERNAL_ERROR");
			expect(error.statusCode).toBe(500);
		});
	});

	describe("toJSON", () => {
		test("serializes error to JSON", () => {
			const error = new ValidationError("Invalid", { field: "name" });
			const json = error.toJSON();

			expect(json).toEqual({
				name: "ValidationError",
				code: "VALIDATION_ERROR",
				message: "Invalid",
				statusCode: 400,
				timestamp: expect.any(String),
				context: { field: "name" },
			});
		});
	});

	describe("isAppError", () => {
		test("returns true for AppError instances", () => {
			expect(isAppError(new ValidationError("test"))).toBe(true);
			expect(isAppError(new InternalError())).toBe(true);
		});

		test("returns false for non-AppError values", () => {
			expect(isAppError(new Error("test"))).toBe(false);
			expect(isAppError("error")).toBe(false);
			expect(isAppError(null)).toBe(false);
		});
	});

	describe("toAppError", () => {
		test("returns AppError unchanged", () => {
			const original = new ValidationError("test");
			expect(toAppError(original)).toBe(original);
		});

		test("wraps Error in InternalError", () => {
			const error = toAppError(new Error("test"));
			expect(error).toBeInstanceOf(InternalError);
			expect(error.message).toBe("test");
		});

		test("wraps string in InternalError", () => {
			const error = toAppError("string error");
			expect(error).toBeInstanceOf(InternalError);
			expect(error.message).toBe("string error");
		});
	});

	describe("createErrorMapper", () => {
		test("creates mapper that wraps errors", () => {
			const mapper = createErrorMapper(ValidationError, "Default message");

			const result = mapper(new Error("Original error"));
			expect(result).toBeInstanceOf(ValidationError);
			expect(result.message).toBe("Original error");
		});

		test("uses string representation for non-Error values when no default", () => {
			const mapper = createErrorMapper(ValidationError);

			const result = mapper("string error");
			expect(result.message).toBe("string error");
		});

		test("uses default message for non-Error values when provided", () => {
			const mapper = createErrorMapper(ValidationError, "Default message");

			const result = mapper(null);
			expect(result.message).toBe("Default message");
		});
	});
});
