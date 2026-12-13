import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type { Database } from "./connection.ts";
import { createDocumentRepository } from "./repositories/documents.ts";
import { createNotebookRepository } from "./repositories/notebook.ts";
import * as schema from "./schema.ts";

// Use a fresh PostgreSQL instance. No connection to the configured library.
test("migrations, repair pagination, notebook isolation and recall with and without projects", async () => {
	const pg = new PGlite();
	try {
		const migrations = new URL("../../../../infra/migrations/", import.meta.url);
		const read = (path: string) => readFileSync(new URL(path, migrations), "utf8");
		const journal: { entries: { tag: string }[] } = JSON.parse(read("meta/_journal.json"));
		for (const { tag } of journal.entries) await pg.exec(read(`${tag}.sql`));
		const db = drizzle(pg, { schema });
		// Only the driver differs from the application's postgres.js adapter.
		const adapter = db as unknown as Database;
		const notebook = createNotebookRepository(adapter);
		const docs = createDocumentRepository(adapter);
		const note = await notebook.append("alice", {
			kind: "note",
			reference: "topic",
			title: "Title",
			body: "Body",
			detail: {},
		});
		expect(await notebook.remove("bob", note.id)).toBe(false);
		expect(await notebook.list("bob", { limit: 1, offset: 0 })).toEqual([]);
		expect(await notebook.remove("alice", note.id)).toBe(true);
		expect(await notebook.due("alice", [])).toEqual([]);
		const record = {
			category: "article",
			location: "new",
			title: "Testing",
			processingStatus: "failed",
		} as const;
		await db.insert(schema.documents).values(
			Array.from({ length: 11 }, (_, i) => ({
				...record,
				id: `doc-${i}`,
				processingUpdatedAt: new Date(1000 * i),
				processingError: i === 10 ? "timeout" : "REDUCTO_AUTH_ERROR: unavailable",
			})),
		);
		const page = await docs.findAll(
			{ limit: 5, offset: 0 },
			{ automaticRepair: true, processingStatus: "failed" },
		);
		expect(page.ok && page.value.items.map((d) => d.id)).toEqual(["doc-10"]);
		const [profile] = await db
			.insert(schema.sourceProfiles)
			.values({
				documentId: "doc-10",
				origin: "reader",
				completeness: "complete",
				trust: "standard",
				claimPolicy: "full_synthesis",
				processingPolicy: {
					canUseForSynthesis: true,
					canUseForCreator: true,
					canUseForPublishing: false,
					autoRunnableGapTypes: [],
					manualGapReasons: [],
				},
			})
			.returning();
		if (!profile) throw new Error("Missing test profile");
		const meta = {
			sourceProfileId: profile.id,
			documentId: "doc-10",
			confidence: 0.9,
			modelId: "test",
			promptVersion: "test",
		};
		const [evidence] = await db
			.insert(schema.evidenceRecords)
			.values({
				...meta,
				excerpt: "Examples support retrieval.",
				modality: "text",
				location: { kind: "reference" },
				extractionMethod: "imported",
			})
			.returning();
		const [claim] = await db
			.insert(schema.claims)
			.values({
				...meta,
				statement: "Examples support retrieval.",
				sourceCoverage: {
					sourceProfileId: profile.id,
					completeness: profile.completeness,
					trust: profile.trust,
					claimPolicy: profile.claimPolicy,
					availableMaterial: [],
					missingMaterial: [],
					weakened: false,
					evidenceCount: 1,
				},
				trustState: "supported",
			})
			.returning();
		if (!(evidence && claim)) throw new Error("Missing test claim or evidence");
		expect(await notebook.due("alice", [])).toEqual([]);
		await db
			.insert(schema.claimEvidenceLinks)
			.values({ claimId: claim.id, evidenceId: evidence.id });
		expect((await notebook.due("alice", []))[0]?.focused).toBe(false);
		expect((await notebook.due("alice", ["retrieval"]))[0]?.focused).toBe(true);
		await notebook.append("alice", {
			kind: "recall",
			reference: claim.id,
			title: claim.statement,
			body: "good",
			detail: { days: 2, due: new Date(Date.now() + 172800000).toISOString() },
		});
		expect(await notebook.due("alice", [])).toEqual([]);
		expect((await notebook.due("bob", []))[0]?.excerpt).toBe(evidence.excerpt);
	} finally {
		await pg.close();
	}
}, 30000);
