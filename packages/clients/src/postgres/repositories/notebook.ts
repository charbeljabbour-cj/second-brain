import { and, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import type { Database } from "../connection.ts";
import {
	claims,
	documents,
	contentDrafts as drafts,
	notebookEntries as entries,
	evidenceRecords as evidence,
	contentPerformanceFeedback as feedback,
	claimEvidenceLinks as links,
	topicPageClaimLinks,
	topicPages,
	topics,
} from "../schema.ts";
type Entry = typeof entries.$inferSelect;

export function createNotebookRepository(db: Database) {
	return {
		async append(
			owner: string,
			entry: Pick<Entry, "kind" | "title" | "reference" | "body" | "detail">,
		) {
			const [created] = await db
				.insert(entries)
				.values({ ...entry, owner })
				.returning();
			if (!created) throw new Error("Notebook entry could not be saved");
			return created;
		},
		async remove(owner: string, id: string) {
			const deleted = await db
				.delete(entries)
				.where(and(eq(entries.owner, owner), eq(entries.id, id)))
				.returning({ id: entries.id });
			return deleted.length === 1;
		},
		async list(
			owner: string,
			filter: {
				kind?: Entry["kind"] | undefined;
				reference?: string | undefined;
				search?: string | undefined;
				limit: number;
				offset: number;
			},
		) {
			return db
				.select()
				.from(entries)
				.where(
					and(
						eq(entries.owner, owner),
						filter.kind ? eq(entries.kind, filter.kind) : undefined,
						filter.reference ? eq(entries.reference, filter.reference) : undefined,
						filter.search
							? sql`strpos(lower(concat_ws(' ',${entries.title},${entries.body})),lower(${filter.search}))>0`
							: undefined,
					),
				)
				.orderBy(desc(entries.createdAt), entries.id)
				.limit(filter.limit)
				.offset(filter.offset);
		},
		async due(owner: string, keywords: string[]) {
			const latest = db
				.selectDistinctOn([entries.reference], {
					reference: entries.reference,
					detail: entries.detail,
				})
				.from(entries)
				.where(and(eq(entries.owner, owner), eq(entries.kind, "recall")))
				.orderBy(entries.reference, desc(entries.createdAt))
				.as("latest");
			const focus =
				or(
					...keywords.slice(0, 20).map((term) => sql`strpos(lower(${claims.statement}),${term})>0`),
				) ?? sql`false::boolean`;
			const highValue = sql<boolean>`exists (select 1 from ${topicPageClaimLinks} join ${topicPages} on ${topicPages.id}=${topicPageClaimLinks.topicPageId} join ${topics} on ${topics.id}=${topicPages.topicId} where ${topicPageClaimLinks.claimId}=${claims.id} and ${topics.isHighValue})`;
			const due = sql`(${latest.detail}->>'due')::timestamptz`;
			const cards = await db
				.select({
					id: claims.id,
					statement: claims.statement,
					documentId: claims.documentId,
					title: documents.title,
					excerpt: sql<string>`(select ${evidence.excerpt} from ${links} join ${evidence} on ${evidence.id}=${links.evidenceId} where ${links.claimId}=${claims.id} order by ${evidence.confidence} desc limit 1)`,
					detail: latest.detail,
					highValue,
					focused: sql<boolean>`${focus}`,
				})
				.from(claims)
				.innerJoin(documents, eq(documents.id, claims.documentId))
				.leftJoin(latest, eq(latest.reference, sql`${claims.id}::text`))
				.where(
					and(
						inArray(claims.trustState, ["supported", "reviewed"]),
						sql`(${due} is null or ${due}<=now())`,
						sql`exists (select 1 from ${links} where ${links.claimId}=${claims.id})`,
					),
				)
				.orderBy(
					sql`${due} asc nulls last`,
					desc(focus),
					desc(highValue),
					desc(claims.confidence),
					desc(claims.createdAt),
					claims.id,
				)
				.limit(20);
			return cards;
		},
		async writingContext(exclude?: string) {
			const recent = await db
				.select({ id: drafts.id, title: drafts.title, body: drafts.body })
				.from(drafts)
				.where(exclude ? ne(drafts.id, exclude) : undefined)
				.orderBy(desc(drafts.updatedAt))
				.limit(200);
			const signals = await db
				.select({
					angle: feedback.angleType,
					format: feedback.format,
					score: sql<number>`avg(${feedback.outcomeScore})`.mapWith(Number),
					samples: sql<number>`count(*)`.mapWith(Number),
				})
				.from(feedback)
				.groupBy(feedback.angleType, feedback.format)
				.orderBy(sql`avg(${feedback.outcomeScore}) desc`)
				.limit(12);
			return { recent, signals };
		},
	};
}
