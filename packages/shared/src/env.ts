/**
 * Type-safe environment variable access.
 * All modules should use these getters instead of accessing process.env directly.
 *
 * Note: Bun automatically loads .env files, so dotenv is not needed.
 */

import { ValidationError } from "./errors.ts";

/**
 * Gets a required environment variable or throws
 */
export function getRequiredEnv(key: string): string {
	const value = process.env[key];
	if (value === undefined || value === "") {
		throw new ValidationError(`Missing required environment variable: ${key}`, { key });
	}
	return value;
}

/**
 * Gets an optional environment variable with a default value
 */
export function getOptionalEnv(key: string, defaultValue: string): string {
	return process.env[key] ?? defaultValue;
}

/**
 * Gets an optional environment variable that may be undefined
 */
export function getMaybeEnv(key: string): string | undefined {
	return process.env[key];
}

/**
 * Gets an environment variable as a number or throws
 */
export function getRequiredEnvAsNumber(key: string): number {
	const value = getRequiredEnv(key);
	const num = Number(value);
	if (Number.isNaN(num)) {
		throw new ValidationError(`Environment variable ${key} must be a number`, { key, value });
	}
	return num;
}

/**
 * Gets an environment variable as a number with a default
 */
export function getOptionalEnvAsNumber(key: string, defaultValue: number): number {
	const value = process.env[key];
	if (value === undefined || value === "") {
		return defaultValue;
	}
	const num = Number(value);
	if (Number.isNaN(num)) {
		throw new ValidationError(`Environment variable ${key} must be a number`, { key, value });
	}
	return num;
}

/**
 * Gets an environment variable as a boolean
 */
export function getEnvAsBoolean(key: string, defaultValue: boolean): boolean {
	const value = process.env[key];
	if (value === undefined || value === "") {
		return defaultValue;
	}
	return value.toLowerCase() === "true" || value === "1";
}

/**
 * Current environment type
 */
export type Environment = "development" | "test" | "production";

/**
 * Gets the current environment
 */
export function getEnvironment(): Environment {
	const env = process.env["NODE_ENV"];
	if (env === "production") return "production";
	if (env === "test") return "test";
	return "development";
}

/**
 * Checks if running in production
 */
export function isProduction(): boolean {
	return getEnvironment() === "production";
}

/**
 * Checks if running in development
 */
export function isDevelopment(): boolean {
	return getEnvironment() === "development";
}

/**
 * Checks if running in test
 */
export function isTest(): boolean {
	return getEnvironment() === "test";
}

// =============================================================================
// Application-specific environment getters
// =============================================================================

/**
 * Database configuration
 */
export const db = {
	postgresUrl: () => getRequiredEnv("POSTGRES_URL"),
	qdrantUrl: () => getRequiredEnv("QDRANT_URL"),
	qdrantApiKey: () => getMaybeEnv("QDRANT_API_KEY"),
	neo4jUri: () => getRequiredEnv("NEO4J_URI"),
	neo4jUser: () => getRequiredEnv("NEO4J_USER"),
	neo4jPassword: () => getRequiredEnv("NEO4J_PASSWORD"),
};

/**
 * External API configuration
 */
export const api = {
	readwiseToken: () => getRequiredEnv("READWISE_TOKEN"),
	openRouterApiKey: () => getRequiredEnv("OPENROUTER_API_KEY"),
	voyageApiKey: () => getRequiredEnv("VOYAGE_API_KEY"),
	cohereApiKey: () => getRequiredEnv("COHERE_API_KEY"),
	zeroEntropyApiKey: () => getRequiredEnv("ZEROENTROPY_API_KEY"),
	deepgramApiKey: () => getRequiredEnv("DEEPGRAM_API_KEY"),
	reductoApiKey: () => getRequiredEnv("REDUCTO_API_KEY"),
};

/**
 * Connected publishing platform configuration.
 *
 * Secrets are optional here because adapters must report missing deployment
 * secrets as connection status, not fail process startup.
 */
export const publishing = {
	linkedinAccessToken: () => getMaybeEnv("LINKEDIN_ACCESS_TOKEN"),
	linkedinOwnerUrn: () => getMaybeEnv("LINKEDIN_OWNER_URN"),
	xAccessToken: () => getMaybeEnv("X_ACCESS_TOKEN"),
	xOwnerId: () => getMaybeEnv("X_OWNER_ID"),
};

/**
 * Service configuration
 */
export const service = {
	inngestEventKey: () => getRequiredEnv("INNGEST_EVENT_KEY"),
	hmacSharedSecret: () => getRequiredEnv("HMAC_SHARED_SECRET"),
	readwiseWebhookSecret: () => getRequiredEnv("READWISE_WEBHOOK_SECRET"),
	apiPort: () => getOptionalEnvAsNumber("API_PORT", 3000),
};

/**
 * Logging configuration
 */
export const logging = {
	level: () => getOptionalEnv("LOG_LEVEL", "info"),
};
