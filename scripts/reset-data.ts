#!/usr/bin/env bun
/**
 * reset-data.ts
 *
 * Wipes ALL data from every store in the system:
 *   • PostgreSQL  — truncates every application table (schema kept)
 *   • Qdrant      — deletes the my_second_brain collection
 *   • Neo4j       — detaches and deletes every node
 *
 * The collection is recreated automatically the next time the worker starts
 * (ensureCollection() runs at worker boot).
 * The Postgres schema is kept intact — no need to re-run migrations.
 *
 * Usage:
 *   bun run reset              # interactive — asks for confirmation
 *   bun run reset -- --confirm # non-interactive (CI / scripting)
 */

import readline from "node:readline/promises";
import postgres from "postgres";

// =============================================================================
// Config — read from env (Bun auto-loads .env)
// =============================================================================

const POSTGRES_URL = process.env["POSTGRES_URL"];
const QDRANT_URL = process.env["QDRANT_URL"] ?? "http://localhost:6333";
const QDRANT_API_KEY = process.env["QDRANT_API_KEY"] ?? "";
const QDRANT_COLLECTION = "my_second_brain";
// Neo4j HTTP API (port 7474) — no driver dependency needed
const NEO4J_HTTP_PORT = process.env["NEO4J_HTTP_PORT"] ?? "7474";
const NEO4J_HTTP_URL = `http://localhost:${NEO4J_HTTP_PORT}`;
const NEO4J_USER = process.env["NEO4J_USER"] ?? "neo4j";
const NEO4J_PASSWORD = process.env["NEO4J_PASSWORD"];

// All application tables in dependency order (children before parents)
const POSTGRES_TABLES = [
	"approvals",
	"rejections",
	"proposals",
	"embeddings_cache",
	"indexing_jobs",
	"ai_usage",
	"runs",
	"events",
	"documents",
] as const;

// =============================================================================
// Validation
// =============================================================================

function validateEnv(): void {
	const missing: string[] = [];
	if (!POSTGRES_URL) missing.push("POSTGRES_URL");
	if (!NEO4J_PASSWORD) missing.push("NEO4J_PASSWORD");
	if (missing.length > 0) {
		console.error(`\n❌  Missing required env vars: ${missing.join(", ")}`);
		console.error("    Make sure your .env file is present and populated.\n");
		process.exit(1);
	}
}

// =============================================================================
// Confirmation prompt
// =============================================================================

async function confirm(): Promise<void> {
	const args = process.argv.slice(2);
	if (args.includes("--confirm")) return;

	console.log(`
╔══════════════════════════════════════════════════════════════════════╗
║                  ⚠️   DESTRUCTIVE OPERATION   ⚠️                      ║
║                                                                      ║
║  This will permanently delete ALL data from:                         ║
║    • PostgreSQL  (all documents, proposals, approvals, events …)     ║
║    • Qdrant      (the ${QDRANT_COLLECTION} collection)           ║
║    • Neo4j       (all nodes and relationships)                       ║
║                                                                      ║
║  The database schema is preserved. No migrations needed after reset. ║
╚══════════════════════════════════════════════════════════════════════╝
`);

	const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
	const answer = await rl.question('  Type "reset" to continue, anything else to abort: ');
	rl.close();

	if (answer.trim() !== "reset") {
		console.log("\n  Aborted. No data was changed.\n");
		process.exit(0);
	}
	console.log();
}

// =============================================================================
// Reset functions
// =============================================================================

async function resetPostgres(): Promise<{ ok: boolean; detail: string }> {
	const postgresUrl = POSTGRES_URL;
	if (postgresUrl === undefined) {
		return { ok: false, detail: "POSTGRES_URL is not configured" };
	}

	const sql = postgres(postgresUrl, { max: 1 });
	try {
		// TRUNCATE with CASCADE in a single statement — fastest and handles FK order
		const tableList = POSTGRES_TABLES.map((t) => `"${t}"`).join(", ");
		await sql.unsafe(`TRUNCATE ${tableList} RESTART IDENTITY CASCADE`);
		return { ok: true, detail: `${POSTGRES_TABLES.length} tables truncated` };
	} catch (e) {
		return { ok: false, detail: e instanceof Error ? e.message : String(e) };
	} finally {
		await sql.end();
	}
}

async function resetQdrant(): Promise<{ ok: boolean; detail: string }> {
	const headers: Record<string, string> = { "Content-Type": "application/json" };
	if (QDRANT_API_KEY) headers["api-key"] = QDRANT_API_KEY;

	// Check if collection exists first
	const checkRes = await fetch(`${QDRANT_URL}/collections/${QDRANT_COLLECTION}`, { headers });

	if (checkRes.status === 404) {
		return { ok: true, detail: "collection did not exist — nothing to delete" };
	}

	if (!checkRes.ok) {
		return { ok: false, detail: `GET /collections status ${checkRes.status}` };
	}

	// Delete the collection
	const deleteRes = await fetch(`${QDRANT_URL}/collections/${QDRANT_COLLECTION}`, {
		method: "DELETE",
		headers,
	});

	if (!deleteRes.ok) {
		const body = await deleteRes.text().catch(() => "");
		return { ok: false, detail: `DELETE /collections status ${deleteRes.status}: ${body}` };
	}

	return { ok: true, detail: "collection deleted (worker will recreate on next start)" };
}

async function resetNeo4j(): Promise<{ ok: boolean; detail: string }> {
	// Use the Neo4j HTTP transactional API — no driver dependency.
	const url = `${NEO4J_HTTP_URL}/db/neo4j/tx/commit`;
	const auth = Buffer.from(`${NEO4J_USER}:${NEO4J_PASSWORD}`).toString("base64");
	const headers = {
		"Content-Type": "application/json",
		Accept: "application/json",
		Authorization: `Basic ${auth}`,
	};

	// Run in batches to avoid OOM on large graphs
	let totalDeleted = 0;
	const batchSize = 10_000;

	try {
		while (true) {
			const res = await fetch(url, {
				method: "POST",
				headers,
				body: JSON.stringify({
					statements: [
						{
							statement:
								"MATCH (n) WITH n LIMIT $batchSize DETACH DELETE n RETURN count(n) AS deleted",
							parameters: { batchSize },
						},
					],
				}),
			});

			if (!res.ok) {
				const body = await res.text().catch(() => "");
				return { ok: false, detail: `HTTP ${res.status}: ${body.slice(0, 200)}` };
			}

			const json = (await res.json()) as {
				results: { data: { row: [number] }[] }[];
				errors: { message: string }[];
			};

			if (json.errors.length > 0) {
				return { ok: false, detail: json.errors.map((e) => e.message).join("; ") };
			}

			const deleted = json.results[0]?.data[0]?.row[0] ?? 0;
			totalDeleted += deleted;
			if (deleted === 0) break;
		}

		return { ok: true, detail: `${totalDeleted} nodes deleted` };
	} catch (e) {
		return { ok: false, detail: e instanceof Error ? e.message : String(e) };
	}
}

// =============================================================================
// Main
// =============================================================================

async function main(): Promise<void> {
	validateEnv();
	await confirm();

	console.log("  Resetting all data stores …\n");

	const [pg, qdrant, neo] = await Promise.all([
		resetPostgres().then((r) => ({ store: "PostgreSQL", ...r })),
		resetQdrant().then((r) => ({ store: "Qdrant   ", ...r })),
		resetNeo4j().then((r) => ({ store: "Neo4j    ", ...r })),
	]);

	for (const result of [pg, qdrant, neo]) {
		const icon = result.ok ? "✓" : "✗";
		const label = result.ok ? result.store : `\x1b[31m${result.store}\x1b[0m`;
		console.log(`  ${icon}  ${label}  —  ${result.detail}`);
	}

	const anyFailed = [pg, qdrant, neo].some((r) => !r.ok);
	if (anyFailed) {
		console.error("\n  ❌  One or more stores failed to reset. See errors above.\n");
		process.exit(1);
	}

	console.log("\n  ✅  All stores wiped. Start fresh!\n");
}

main().catch((e: unknown) => {
	console.error("Fatal:", e instanceof Error ? e.message : e);
	process.exit(1);
});
