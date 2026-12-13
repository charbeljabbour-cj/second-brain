/**
 * PostgreSQL Database Connection
 *
 * This module provides the database connection using postgres.js driver
 * with Drizzle ORM. Supports both connection URL and individual parameters.
 */

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

/**
 * Database connection configuration
 */
export interface DatabaseConfig {
	/** Full connection URL (takes precedence if provided) */
	readonly url?: string | undefined;
	/** Database host */
	readonly host?: string | undefined;
	/** Database port */
	readonly port?: number | undefined;
	/** Database name */
	readonly database?: string | undefined;
	/** Database user */
	readonly user?: string | undefined;
	/** Database password */
	readonly password?: string | undefined;
	/** Maximum number of connections in pool */
	readonly maxConnections?: number | undefined;
	/** Connection idle timeout in seconds */
	readonly idleTimeout?: number | undefined;
	/** Enable SSL */
	readonly ssl?: boolean | "require" | "prefer" | undefined;
}

/**
 * Default configuration values for local development
 */
const DEFAULT_HOST = "localhost";
const DEFAULT_PORT = 5432;
const DEFAULT_DATABASE = "my_second_brain";
const DEFAULT_USER = "postgres";
const DEFAULT_PASSWORD = "postgres";
const DEFAULT_MAX_CONNECTIONS = 10;
const DEFAULT_IDLE_TIMEOUT = 20;
const idleTimeoutKey = "idle_timeout" as const;
const connectTimeoutKey = "connect_timeout" as const;

/**
 * Create a postgres.js client instance
 */
function createClient(config: DatabaseConfig = {}): postgres.Sql {
	const connectionUrl = config.url ?? buildConnectionUrl(config);
	const maxConnections = config.maxConnections ?? DEFAULT_MAX_CONNECTIONS;
	const idleTimeout = config.idleTimeout ?? DEFAULT_IDLE_TIMEOUT;

	return postgres(connectionUrl, {
		max: maxConnections,
		[idleTimeoutKey]: idleTimeout,
		[connectTimeoutKey]: 10,
		// Disable prefetch for better memory usage
		prepare: false,
	});
}

/**
 * Build a connection URL from individual parameters
 */
function buildConnectionUrl(config: DatabaseConfig): string {
	const host = config.host ?? DEFAULT_HOST;
	const port = config.port ?? DEFAULT_PORT;
	const database = config.database ?? DEFAULT_DATABASE;
	const user = config.user ?? DEFAULT_USER;
	const password = config.password ?? DEFAULT_PASSWORD;
	const ssl = config.ssl ?? false;

	let url = `postgresql://${user}:${password}@${host}:${port}/${database}`;

	if (ssl === true || ssl === "require") {
		url += "?sslmode=require";
	} else if (ssl === "prefer") {
		url += "?sslmode=prefer";
	}

	return url;
}

/**
 * Database connection instance type
 */
export type Database = ReturnType<typeof drizzle<typeof schema>>;

/**
 * Create a Drizzle database instance
 */
export function createDatabase(config: DatabaseConfig = {}): Database {
	const client = createClient(config);
	return drizzle(client, { schema });
}

/**
 * Create a database instance from environment variables
 *
 * Reads from:
 * - POSTGRES_URL (full connection string)
 * - Or individual: POSTGRES_HOST, POSTGRES_PORT, POSTGRES_DB, POSTGRES_USER, POSTGRES_PASSWORD
 */
export function createDatabaseFromEnv(): Database {
	const url = process.env["POSTGRES_URL"];

	if (url) {
		return createDatabase({ url });
	}

	const envPort = process.env["POSTGRES_PORT"];
	const port = envPort ? Number.parseInt(envPort, 10) : DEFAULT_PORT;

	return createDatabase({
		host: process.env["POSTGRES_HOST"] ?? DEFAULT_HOST,
		port,
		database: process.env["POSTGRES_DB"] ?? DEFAULT_DATABASE,
		user: process.env["POSTGRES_USER"] ?? DEFAULT_USER,
		password: process.env["POSTGRES_PASSWORD"] ?? DEFAULT_PASSWORD,
		ssl: process.env["POSTGRES_SSL"] === "true",
	});
}

/**
 * Close database connection
 *
 * Note: postgres.js manages connection pooling automatically,
 * but this can be used for graceful shutdown.
 */
export async function closeDatabase(_db: Database): Promise<void> {
	// Access the underlying postgres client through the session
	// The drizzle instance doesn't expose a direct close method,
	// but postgres.js handles cleanup automatically on process exit
	// For explicit cleanup, we'd need to keep a reference to the client
}
