/**
 * Unit tests for PostgreSQL error types.
 */

import { describe, expect, test } from "bun:test";
import {
	DatabaseConnectionError,
	DatabaseQueryError,
	DuplicateKeyError,
	ForeignKeyError,
	mapDatabaseError,
} from "../../../../packages/clients/src/postgres/errors.ts";

describe("PostgreSQL Error Types", () => {
	describe("DatabaseConnectionError", () => {
		test("should create error with correct properties", () => {
			const error = new DatabaseConnectionError("Connection refused");

			expect(error.code).toBe("DATABASE_CONNECTION_ERROR");
			expect(error.statusCode).toBe(503);
			expect(error.message).toContain("Connection refused");
			expect(error.name).toBe("DatabaseConnectionError");
		});

		test("should include context in error", () => {
			const error = new DatabaseConnectionError("Timeout", { host: "localhost", port: 5432 });

			expect(error.context).toEqual({ host: "localhost", port: 5432 });
		});

		test("should serialize to JSON", () => {
			const error = new DatabaseConnectionError("Test error");
			const json = error.toJSON();

			expect(json["name"]).toBe("DatabaseConnectionError");
			expect(json["code"]).toBe("DATABASE_CONNECTION_ERROR");
			expect(json["statusCode"]).toBe(503);
		});
	});

	describe("DatabaseQueryError", () => {
		test("should create error with operation context", () => {
			const error = new DatabaseQueryError("findById", "Record not found");

			expect(error.code).toBe("DATABASE_QUERY_ERROR");
			expect(error.statusCode).toBe(500);
			expect(error.message).toContain("findById");
			expect(error.message).toContain("Record not found");
		});
	});

	describe("DuplicateKeyError", () => {
		test("should create error with entity and key info", () => {
			const error = new DuplicateKeyError("document", "abc-123");

			expect(error.code).toBe("DUPLICATE_KEY_ERROR");
			expect(error.statusCode).toBe(409);
			expect(error.message).toContain("document");
			expect(error.message).toContain("abc-123");
		});
	});

	describe("ForeignKeyError", () => {
		test("should create error with constraint message", () => {
			const error = new ForeignKeyError("documents_id_fk constraint violated");

			expect(error.code).toBe("FOREIGN_KEY_ERROR");
			expect(error.statusCode).toBe(400);
			expect(error.message).toContain("constraint");
		});
	});

	describe("mapDatabaseError", () => {
		test("should map PostgreSQL unique violation", () => {
			const pgError = { code: "23505", message: "duplicate key" };
			const mapped = mapDatabaseError(pgError, "create");

			expect(mapped).toBeInstanceOf(DuplicateKeyError);
		});

		test("should map PostgreSQL foreign key violation", () => {
			const pgError = { code: "23503", message: "violates foreign key" };
			const mapped = mapDatabaseError(pgError, "create");

			expect(mapped).toBeInstanceOf(ForeignKeyError);
		});

		test("should map connection refused errors", () => {
			const connError = { code: "ECONNREFUSED", message: "Connection refused" };
			const mapped = mapDatabaseError(connError, "connect");

			expect(mapped).toBeInstanceOf(DatabaseConnectionError);
		});

		test("should map unknown errors to DatabaseQueryError", () => {
			const unknownError = new Error("Something went wrong");
			const mapped = mapDatabaseError(unknownError, "update");

			expect(mapped).toBeInstanceOf(DatabaseQueryError);
		});

		test("should preserve AppError instances", () => {
			const original = new DuplicateKeyError("doc", "123");
			const mapped = mapDatabaseError(original, "create");

			expect(mapped).toBe(original);
		});
	});
});
