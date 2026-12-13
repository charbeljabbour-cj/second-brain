/**
 * Synthesis Repository
 *
 * Persists generated Claims, Evidence records, and their many-to-many links.
 */

import { ok, tryCatchAsync } from "@my-second-brain/shared";
import { and, asc, count, desc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { Database } from "../connection.ts";
import { mapDatabaseError } from "../errors.ts";
import {
	type Claim,
	type ClaimEvidenceLink,
	type ClaimReviewEvent,
	type ClaimTrustState,
	type EvidenceRecord,
	type NewClaim,
	type NewClaimEvidenceLink,
	type NewClaimReviewEvent,
	type NewEvidenceRecord,
	type NewSynthesisInsight,
	type NewSynthesisInsightClaimLink,
	type NewSynthesisInsightEvidenceLink,
	type NewTopic,
	type NewTopicAlias,
	type NewTopicMention,
	type NewTopicPage,
	type NewTopicPageClaimLink,
	type NewTopicPageInsightLink,
	type NewTopicRelation,
	type SynthesisInsight,
	type SynthesisInsightClaimLink,
	type SynthesisInsightType,
	type Topic,
	type TopicAlias,
	type TopicCanonicalStatus,
	type TopicHighValueSignals,
	type TopicMention,
	type TopicPage,
	type TopicPageClaimLink,
	type TopicPageInsightLink,
	type TopicRelation,
	claimEvidenceLinks,
	claimReviewEvents,
	claims,
	evidenceRecords,
	synthesisInsightClaimLinks,
	synthesisInsightEvidenceLinks,
	synthesisInsights,
	topicAliases,
	topicMentions,
	topicPageClaimLinks,
	topicPageInsightLinks,
	topicPages,
	topicRelations,
	topics,
} from "../schema.ts";
import type { PaginatedResult, PaginationParams, RepositoryResult } from "./types.ts";

type DatabaseTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type QueryExecutor = Database | DatabaseTransaction;

export interface ClaimWithEvidence {
	readonly claim: Claim;
	readonly evidence: readonly EvidenceRecord[];
}

export interface NewClaimWithEvidence {
	readonly claim: NewClaim;
	readonly evidence: readonly NewEvidenceRecord[];
}

export interface SynthesisInsightWithEvidence {
	readonly insight: SynthesisInsight;
	readonly evidence: readonly EvidenceRecord[];
	readonly claimIds: readonly string[];
}

export interface NewSynthesisInsightWithEvidence {
	readonly insight: NewSynthesisInsight;
	readonly evidence: readonly NewEvidenceRecord[];
	readonly claimIds: readonly string[];
}

export interface TopicPageWithContent {
	readonly topic: Topic;
	readonly page: TopicPage;
	readonly claims: readonly ClaimWithEvidence[];
	readonly insights: readonly SynthesisInsightWithEvidence[];
}

export interface TopicPageListItem {
	readonly topic: Topic;
	readonly page: TopicPage;
}

export interface TopicAliasWithTopic {
	readonly alias: TopicAlias;
	readonly topic: Topic;
}

export interface TopicRelationWithTopics {
	readonly relation: TopicRelation;
	readonly sourceTopic: Topic;
	readonly targetTopic: Topic;
}

export interface HighValueTopicFilters {
	readonly staleOnly?: boolean;
	readonly dueBefore?: Date;
}

export interface TopicScoringUpdate {
	readonly highValueScore: number;
	readonly highValueSignals: TopicHighValueSignals;
	readonly isHighValue: boolean;
	readonly staleReason?: string | null;
}

export interface TopicRefreshStateUpdate {
	readonly topicId: string;
	readonly freshnessStatus: "fresh" | "stale" | "refreshing" | "failed";
	readonly staleReason?: string | null;
	readonly staleSince?: Date | null;
	readonly lastRefreshAt?: Date | null;
	readonly lastRefreshReason?: string | null;
	readonly nextRefreshAfter?: Date | null;
}

export interface SynthesisFilters {
	readonly sourceProfileId?: string;
	readonly documentId?: string;
	readonly trustState?: ClaimTrustState;
}

export interface SynthesisInsightFilters {
	readonly sourceProfileId?: string;
	readonly documentId?: string;
	readonly insightType?: SynthesisInsightType;
}

export interface ClaimTrustStateUpdateInput {
	readonly claimId: string;
	readonly trustState: ClaimTrustState;
	readonly actorId: string;
	readonly reason: string;
	readonly metadata?: Record<string, unknown>;
}

export interface ClaimTrustStateUpdateResult {
	readonly claim: Claim;
	readonly event: ClaimReviewEvent;
}

export interface ClaimMergeInput {
	readonly sourceClaimId: string;
	readonly targetClaimId: string;
	readonly actorId: string;
	readonly reason: string;
	readonly metadata?: Record<string, unknown>;
}

export interface ClaimMergeResult {
	readonly sourceClaim: Claim;
	readonly targetClaim: Claim;
	readonly event: ClaimReviewEvent;
	readonly addedEvidenceLinks: number;
	readonly addedInsightLinks: number;
}

export interface ISynthesisRepository {
	upsertTopic(input: NewTopic): RepositoryResult<Topic>;
	findTopicById(topicId: string): RepositoryResult<Topic | null>;
	findTopicBySlug(slug: string): RepositoryResult<Topic | null>;
	findTopics(pagination?: PaginationParams): RepositoryResult<PaginatedResult<Topic>>;
	updateTopicCanonicalStatus(
		topicId: string,
		status: TopicCanonicalStatus,
	): RepositoryResult<Topic | null>;
	upsertTopicAlias(input: NewTopicAlias): RepositoryResult<TopicAlias>;
	findTopicAliasByNormalizedLabel(
		normalizedLabel: string,
	): RepositoryResult<TopicAliasWithTopic | null>;
	upsertTopicRelation(input: NewTopicRelation): RepositoryResult<TopicRelation>;
	findTopicRelationsByTarget(topicId: string): RepositoryResult<readonly TopicRelationWithTopics[]>;
	recordTopicMention(input: NewTopicMention): RepositoryResult<TopicMention>;
	findTopicResolutionLabels(topicId: string): RepositoryResult<readonly string[]>;
	findTopicPages(
		pagination?: PaginationParams & {
			readonly search?: string;
			readonly highValue?: boolean;
			readonly topicId?: string;
			readonly stale?: boolean;
		},
	): RepositoryResult<PaginatedResult<TopicPageListItem>>;
	findLatestTopicPageByTopicId(topicId: string): RepositoryResult<TopicPageWithContent | null>;
	findTopicPageById(topicPageId: string): RepositoryResult<TopicPageWithContent | null>;
	findHighValueTopics(
		pagination?: PaginationParams,
		filters?: HighValueTopicFilters,
	): RepositoryResult<PaginatedResult<Topic>>;
	updateTopicScoring(topicId: string, input: TopicScoringUpdate): RepositoryResult<Topic | null>;
	updateTopicRefreshState(input: TopicRefreshStateUpdate): RepositoryResult<Topic | null>;
	createTopicPage(input: {
		readonly page: NewTopicPage;
		readonly claimLinks: readonly Omit<NewTopicPageClaimLink, "topicPageId">[];
		readonly insightLinks: readonly Omit<NewTopicPageInsightLink, "topicPageId">[];
	}): RepositoryResult<TopicPageWithContent>;
	createExtraction(
		items: readonly NewClaimWithEvidence[],
	): RepositoryResult<readonly ClaimWithEvidence[]>;
	createInsightExtraction(
		items: readonly NewSynthesisInsightWithEvidence[],
	): RepositoryResult<readonly SynthesisInsightWithEvidence[]>;
	findClaims(
		pagination?: PaginationParams,
		filters?: SynthesisFilters,
	): RepositoryResult<PaginatedResult<Claim>>;
	findClaimById(claimId: string): RepositoryResult<Claim | null>;
	findInsights(
		pagination?: PaginationParams,
		filters?: SynthesisInsightFilters,
	): RepositoryResult<PaginatedResult<SynthesisInsight>>;
	updateClaimTrustState(
		input: ClaimTrustStateUpdateInput,
	): RepositoryResult<ClaimTrustStateUpdateResult>;
	mergeClaims(input: ClaimMergeInput): RepositoryResult<ClaimMergeResult>;
	findClaimReviewEvents(claimId: string): RepositoryResult<readonly ClaimReviewEvent[]>;
	findEvidenceByClaimId(claimId: string): RepositoryResult<readonly EvidenceRecord[]>;
	findEvidenceBySourceProfileId(
		sourceProfileId: string,
	): RepositoryResult<readonly EvidenceRecord[]>;
	findLinksByClaimId(claimId: string): RepositoryResult<readonly ClaimEvidenceLink[]>;
	findEvidenceByInsightId(insightId: string): RepositoryResult<readonly EvidenceRecord[]>;
	findClaimIdsByInsightId(insightId: string): RepositoryResult<readonly string[]>;
	findInsightClaimLinks(insightId: string): RepositoryResult<readonly SynthesisInsightClaimLink[]>;
}

export function createSynthesisRepository(db: Database): ISynthesisRepository {
	return {
		async upsertTopic(input: NewTopic): RepositoryResult<Topic> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.insert(topics)
						.values(input)
						.onConflictDoUpdate({
							target: topics.slug,
							set: {
								title: input.title,
								description: input.description ?? null,
								...(input.canonicalStatus !== undefined
									? { canonicalStatus: input.canonicalStatus }
									: {}),
								updatedAt: new Date(),
							},
						})
						.returning();
					const topic = rows[0];
					if (!topic) throw new Error("Topic upsert returned no rows.");
					return topic;
				},
				(e) => mapDatabaseError(e, "synthesis.upsertTopic"),
			);
		},

		async findTopicById(topicId: string): RepositoryResult<Topic | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db.select().from(topics).where(eq(topics.id, topicId)).limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "synthesis.findTopicById"),
			);
		},

		async findTopicBySlug(slug: string): RepositoryResult<Topic | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db.select().from(topics).where(eq(topics.slug, slug)).limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "synthesis.findTopicBySlug"),
			);
		},

		async findTopics(
			pagination: PaginationParams = { limit: 250, offset: 0 },
		): RepositoryResult<PaginatedResult<Topic>> {
			return tryCatchAsync(
				async () => {
					const countRows = await db.select({ count: count() }).from(topics);
					const total = countRows[0]?.count ?? 0;
					const items = await db
						.select()
						.from(topics)
						.orderBy(asc(topics.title))
						.limit(pagination.limit)
						.offset(pagination.offset);

					return {
						items,
						total,
						limit: pagination.limit,
						offset: pagination.offset,
						hasMore: pagination.offset + items.length < total,
					};
				},
				(e) => mapDatabaseError(e, "synthesis.findTopics"),
			);
		},

		async updateTopicCanonicalStatus(
			topicId: string,
			status: TopicCanonicalStatus,
		): RepositoryResult<Topic | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.update(topics)
						.set({ canonicalStatus: status, updatedAt: new Date() })
						.where(eq(topics.id, topicId))
						.returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "synthesis.updateTopicCanonicalStatus"),
			);
		},

		async upsertTopicAlias(input: NewTopicAlias): RepositoryResult<TopicAlias> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.insert(topicAliases)
						.values(input)
						.onConflictDoUpdate({
							target: [topicAliases.topicId, topicAliases.normalizedLabel],
							set: {
								label: input.label,
								source: input.source ?? "observed",
								confidence: input.confidence ?? 1,
								metadata: input.metadata ?? {},
								updatedAt: new Date(),
							},
						})
						.returning();
					const alias = rows[0];
					if (!alias) throw new Error("Topic alias upsert returned no rows.");
					return alias;
				},
				(e) => mapDatabaseError(e, "synthesis.upsertTopicAlias"),
			);
		},

		async findTopicAliasByNormalizedLabel(
			normalizedLabel: string,
		): RepositoryResult<TopicAliasWithTopic | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.select({ alias: topicAliases, topic: topics })
						.from(topicAliases)
						.innerJoin(topics, eq(topicAliases.topicId, topics.id))
						.where(eq(topicAliases.normalizedLabel, normalizedLabel))
						.limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "synthesis.findTopicAliasByNormalizedLabel"),
			);
		},

		async upsertTopicRelation(input: NewTopicRelation): RepositoryResult<TopicRelation> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.insert(topicRelations)
						.values(input)
						.onConflictDoUpdate({
							target: [
								topicRelations.sourceTopicId,
								topicRelations.targetTopicId,
								topicRelations.relationType,
							],
							set: {
								confidence: input.confidence ?? 1,
								method: input.method ?? "manual",
								evidence: input.evidence ?? {},
								updatedAt: new Date(),
							},
						})
						.returning();
					const relation = rows[0];
					if (!relation) throw new Error("Topic relation upsert returned no rows.");
					return relation;
				},
				(e) => mapDatabaseError(e, "synthesis.upsertTopicRelation"),
			);
		},

		async findTopicRelationsByTarget(
			topicId: string,
		): RepositoryResult<readonly TopicRelationWithTopics[]> {
			return tryCatchAsync(
				async () => {
					const targetRows = await db.select().from(topics).where(eq(topics.id, topicId)).limit(1);
					const targetTopic = targetRows[0];
					if (targetTopic === undefined) return [];

					const rows = await db
						.select({
							relation: topicRelations,
							sourceTopic: topics,
						})
						.from(topicRelations)
						.innerJoin(topics, eq(topicRelations.sourceTopicId, topics.id))
						.where(eq(topicRelations.targetTopicId, topicId))
						.orderBy(desc(topicRelations.confidence), asc(topics.title));

					return rows.map((row) => ({ ...row, targetTopic }));
				},
				(e) => mapDatabaseError(e, "synthesis.findTopicRelationsByTarget"),
			);
		},

		async recordTopicMention(input: NewTopicMention): RepositoryResult<TopicMention> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.insert(topicMentions)
						.values(input)
						.onConflictDoUpdate({
							target: [
								topicMentions.documentId,
								topicMentions.normalizedLabel,
								topicMentions.resolvedTopicId,
							],
							set: {
								rawLabel: input.rawLabel,
								sourceProfileId: input.sourceProfileId ?? null,
								observedTopicId: input.observedTopicId ?? null,
								resolutionType: input.resolutionType,
								confidence: input.confidence ?? 1,
								method: input.method ?? "topic_resolver",
								metadata: input.metadata ?? {},
							},
						})
						.returning();
					const mention = rows[0];
					if (!mention) throw new Error("Topic mention upsert returned no rows.");
					return mention;
				},
				(e) => mapDatabaseError(e, "synthesis.recordTopicMention"),
			);
		},

		async findTopicResolutionLabels(topicId: string): RepositoryResult<readonly string[]> {
			return tryCatchAsync(
				async () => {
					const topic = await db.select().from(topics).where(eq(topics.id, topicId)).limit(1);
					const labels = new Map<string, string>();
					const root = topic[0];
					if (root !== undefined)
						labels.set(normalizeTopicLabelForRepository(root.title), root.title);

					const aliases = await db
						.select()
						.from(topicAliases)
						.where(eq(topicAliases.topicId, topicId))
						.orderBy(desc(topicAliases.confidence), asc(topicAliases.label));
					for (const alias of aliases) {
						labels.set(alias.normalizedLabel, alias.label);
					}

					const related = await db
						.select({ topic: topics })
						.from(topicRelations)
						.innerJoin(topics, eq(topicRelations.sourceTopicId, topics.id))
						.where(
							and(
								eq(topicRelations.targetTopicId, topicId),
								inArray(topicRelations.relationType, [
									"alias_of",
									"narrower_than",
									"related_to",
									"close_match",
								]),
							),
						)
						.orderBy(asc(topics.title));
					for (const item of related) {
						labels.set(normalizeTopicLabelForRepository(item.topic.title), item.topic.title);
					}

					return [...labels.values()];
				},
				(e) => mapDatabaseError(e, "synthesis.findTopicResolutionLabels"),
			);
		},

		async findTopicPages(
			pagination: PaginationParams & {
				readonly search?: string;
				readonly highValue?: boolean;
				readonly topicId?: string;
				readonly stale?: boolean;
			} = { limit: 50, offset: 0 },
		): RepositoryResult<PaginatedResult<TopicPageListItem>> {
			return tryCatchAsync(
				async () => {
					const latestPages = db
						.selectDistinctOn([topicPages.topicId], { id: topicPages.id })
						.from(topicPages)
						.orderBy(topicPages.topicId, desc(topicPages.version))
						.as("latest_topic_pages");
					const where = and(
						pagination.topicId
							? eq(topicPages.topicId, pagination.topicId)
							: inArray(topicPages.id, db.select({ id: latestPages.id }).from(latestPages)),
						pagination.highValue ? eq(topics.isHighValue, true) : undefined,
						pagination.stale ? eq(topics.freshnessStatus, "stale") : undefined,
						pagination.search
							? sql`strpos(lower(concat_ws(' ',${topics.title},${topicPages.title},${topicPages.summary})),lower(${pagination.search}))>0`
							: undefined,
					);
					const countRows = await db
						.select({ count: count() })
						.from(topicPages)
						.innerJoin(topics, eq(topics.id, topicPages.topicId))
						.where(where);
					const total = countRows[0]?.count ?? 0;
					const rows = await db
						.select({ topic: topics, page: topicPages })
						.from(topicPages)
						.innerJoin(topics, eq(topics.id, topicPages.topicId))
						.where(where)
						.orderBy(desc(topicPages.generatedAt), topicPages.id)
						.limit(pagination.limit)
						.offset(pagination.offset);

					return {
						items: rows,
						total,
						limit: pagination.limit,
						offset: pagination.offset,
						hasMore: pagination.offset + rows.length < total,
					};
				},
				(e) => mapDatabaseError(e, "synthesis.findTopicPages"),
			);
		},

		async findLatestTopicPageByTopicId(
			topicId: string,
		): RepositoryResult<TopicPageWithContent | null> {
			return tryCatchAsync(
				async () => findLatestTopicPageWithContentRows(db, topicId),
				(e) => mapDatabaseError(e, "synthesis.findLatestTopicPageByTopicId"),
			);
		},

		async findTopicPageById(topicPageId: string): RepositoryResult<TopicPageWithContent | null> {
			return tryCatchAsync(
				async () => findTopicPageWithContentRows(db, topicPageId),
				(e) => mapDatabaseError(e, "synthesis.findTopicPageById"),
			);
		},

		async findHighValueTopics(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters?: HighValueTopicFilters,
		): RepositoryResult<PaginatedResult<Topic>> {
			return tryCatchAsync(
				async () => {
					const conditions = [eq(topics.isHighValue, true)];
					if (filters?.staleOnly === true) {
						conditions.push(eq(topics.freshnessStatus, "stale"));
					}
					if (filters?.dueBefore !== undefined) {
						const dueFilter = or(
							isNull(topics.nextRefreshAfter),
							lte(topics.nextRefreshAfter, filters.dueBefore),
						);
						if (dueFilter !== undefined) conditions.push(dueFilter);
					}
					const where = and(...conditions);
					const countRows = await db.select({ count: count() }).from(topics).where(where);
					const total = countRows[0]?.count ?? 0;
					const items = await db
						.select()
						.from(topics)
						.where(where)
						.orderBy(desc(topics.highValueScore), desc(topics.updatedAt))
						.limit(pagination.limit)
						.offset(pagination.offset);

					return {
						items,
						total,
						limit: pagination.limit,
						offset: pagination.offset,
						hasMore: pagination.offset + items.length < total,
					};
				},
				(e) => mapDatabaseError(e, "synthesis.findHighValueTopics"),
			);
		},

		async updateTopicScoring(
			topicId: string,
			input: TopicScoringUpdate,
		): RepositoryResult<Topic | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.update(topics)
						.set({
							highValueScore: input.highValueScore,
							highValueSignals: input.highValueSignals,
							isHighValue: input.isHighValue,
							...(input.staleReason !== undefined ? { staleReason: input.staleReason } : {}),
							updatedAt: new Date(),
						})
						.where(eq(topics.id, topicId))
						.returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "synthesis.updateTopicScoring"),
			);
		},

		async updateTopicRefreshState(input: TopicRefreshStateUpdate): RepositoryResult<Topic | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.update(topics)
						.set(buildTopicRefreshStateSet(input))
						.where(eq(topics.id, input.topicId))
						.returning();
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "synthesis.updateTopicRefreshState"),
			);
		},

		async createTopicPage(input: {
			readonly page: NewTopicPage;
			readonly claimLinks: readonly Omit<NewTopicPageClaimLink, "topicPageId">[];
			readonly insightLinks: readonly Omit<NewTopicPageInsightLink, "topicPageId">[];
		}): RepositoryResult<TopicPageWithContent> {
			return tryCatchAsync(
				async () => db.transaction((tx) => createTopicPageRows(tx, input)),
				(e) => mapDatabaseError(e, "synthesis.createTopicPage"),
			);
		},

		async createExtraction(
			items: readonly NewClaimWithEvidence[],
		): RepositoryResult<readonly ClaimWithEvidence[]> {
			if (items.length === 0) return ok([]);

			return tryCatchAsync(
				async () => db.transaction((tx) => createExtractionRows(tx, items)),
				(e) => mapDatabaseError(e, "synthesis.createExtraction"),
			);
		},

		async createInsightExtraction(
			items: readonly NewSynthesisInsightWithEvidence[],
		): RepositoryResult<readonly SynthesisInsightWithEvidence[]> {
			if (items.length === 0) return ok([]);

			return tryCatchAsync(
				async () => db.transaction((tx) => createInsightExtractionRows(tx, items)),
				(e) => mapDatabaseError(e, "synthesis.createInsightExtraction"),
			);
		},

		async findClaims(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters?: SynthesisFilters,
		): RepositoryResult<PaginatedResult<Claim>> {
			return tryCatchAsync(
				async () => {
					const conditions = buildFilterConditions(filters);
					const where = conditions.length > 0 ? and(...conditions) : undefined;
					const countRows = await db.select({ count: count() }).from(claims).where(where);
					const total = countRows[0]?.count ?? 0;
					const items = await db
						.select()
						.from(claims)
						.where(where)
						.orderBy(desc(claims.createdAt))
						.limit(pagination.limit)
						.offset(pagination.offset);

					return {
						items,
						total,
						limit: pagination.limit,
						offset: pagination.offset,
						hasMore: pagination.offset + items.length < total,
					};
				},
				(e) => mapDatabaseError(e, "synthesis.findClaims"),
			);
		},

		async findClaimById(claimId: string): RepositoryResult<Claim | null> {
			return tryCatchAsync(
				async () => {
					const rows = await db.select().from(claims).where(eq(claims.id, claimId)).limit(1);
					return rows[0] ?? null;
				},
				(e) => mapDatabaseError(e, "synthesis.findClaimById"),
			);
		},

		async findInsights(
			pagination: PaginationParams = { limit: 50, offset: 0 },
			filters?: SynthesisInsightFilters,
		): RepositoryResult<PaginatedResult<SynthesisInsight>> {
			return tryCatchAsync(
				async () => {
					const conditions = buildInsightFilterConditions(filters);
					const where = conditions.length > 0 ? and(...conditions) : undefined;
					const countRows = await db
						.select({ count: count() })
						.from(synthesisInsights)
						.where(where);
					const total = countRows[0]?.count ?? 0;
					const items = await db
						.select()
						.from(synthesisInsights)
						.where(where)
						.orderBy(desc(synthesisInsights.createdAt))
						.limit(pagination.limit)
						.offset(pagination.offset);

					return {
						items,
						total,
						limit: pagination.limit,
						offset: pagination.offset,
						hasMore: pagination.offset + items.length < total,
					};
				},
				(e) => mapDatabaseError(e, "synthesis.findInsights"),
			);
		},

		async updateClaimTrustState(
			input: ClaimTrustStateUpdateInput,
		): RepositoryResult<ClaimTrustStateUpdateResult> {
			return tryCatchAsync(
				async () => db.transaction((tx) => updateClaimTrustStateRows(tx, input)),
				(e) => mapDatabaseError(e, "synthesis.updateClaimTrustState"),
			);
		},

		async mergeClaims(input: ClaimMergeInput): RepositoryResult<ClaimMergeResult> {
			return tryCatchAsync(
				async () => db.transaction((tx) => mergeClaimRows(tx, input)),
				(e) => mapDatabaseError(e, "synthesis.mergeClaims"),
			);
		},

		async findClaimReviewEvents(claimId: string): RepositoryResult<readonly ClaimReviewEvent[]> {
			return tryCatchAsync(
				async () =>
					db
						.select()
						.from(claimReviewEvents)
						.where(eq(claimReviewEvents.claimId, claimId))
						.orderBy(desc(claimReviewEvents.createdAt)),
				(e) => mapDatabaseError(e, "synthesis.findClaimReviewEvents"),
			);
		},

		async findEvidenceByClaimId(claimId: string): RepositoryResult<readonly EvidenceRecord[]> {
			return tryCatchAsync(
				async () =>
					db
						.select({
							id: evidenceRecords.id,
							sourceProfileId: evidenceRecords.sourceProfileId,
							documentId: evidenceRecords.documentId,
							modality: evidenceRecords.modality,
							excerpt: evidenceRecords.excerpt,
							location: evidenceRecords.location,
							extractionMethod: evidenceRecords.extractionMethod,
							confidence: evidenceRecords.confidence,
							modelId: evidenceRecords.modelId,
							promptVersion: evidenceRecords.promptVersion,
							metadata: evidenceRecords.metadata,
							createdAt: evidenceRecords.createdAt,
						})
						.from(evidenceRecords)
						.innerJoin(claimEvidenceLinks, eq(claimEvidenceLinks.evidenceId, evidenceRecords.id))
						.where(eq(claimEvidenceLinks.claimId, claimId))
						.orderBy(desc(evidenceRecords.createdAt)),
				(e) => mapDatabaseError(e, "synthesis.findEvidenceByClaimId"),
			);
		},

		async findEvidenceBySourceProfileId(
			sourceProfileId: string,
		): RepositoryResult<readonly EvidenceRecord[]> {
			return tryCatchAsync(
				async () =>
					db
						.select()
						.from(evidenceRecords)
						.where(eq(evidenceRecords.sourceProfileId, sourceProfileId))
						.orderBy(desc(evidenceRecords.createdAt)),
				(e) => mapDatabaseError(e, "synthesis.findEvidenceBySourceProfileId"),
			);
		},

		async findLinksByClaimId(claimId: string): RepositoryResult<readonly ClaimEvidenceLink[]> {
			return tryCatchAsync(
				async () =>
					db.select().from(claimEvidenceLinks).where(eq(claimEvidenceLinks.claimId, claimId)),
				(e) => mapDatabaseError(e, "synthesis.findLinksByClaimId"),
			);
		},

		async findEvidenceByInsightId(insightId: string): RepositoryResult<readonly EvidenceRecord[]> {
			return tryCatchAsync(
				async () =>
					db
						.select({
							id: evidenceRecords.id,
							sourceProfileId: evidenceRecords.sourceProfileId,
							documentId: evidenceRecords.documentId,
							modality: evidenceRecords.modality,
							excerpt: evidenceRecords.excerpt,
							location: evidenceRecords.location,
							extractionMethod: evidenceRecords.extractionMethod,
							confidence: evidenceRecords.confidence,
							modelId: evidenceRecords.modelId,
							promptVersion: evidenceRecords.promptVersion,
							metadata: evidenceRecords.metadata,
							createdAt: evidenceRecords.createdAt,
						})
						.from(evidenceRecords)
						.innerJoin(
							synthesisInsightEvidenceLinks,
							eq(synthesisInsightEvidenceLinks.evidenceId, evidenceRecords.id),
						)
						.where(eq(synthesisInsightEvidenceLinks.insightId, insightId))
						.orderBy(desc(evidenceRecords.createdAt)),
				(e) => mapDatabaseError(e, "synthesis.findEvidenceByInsightId"),
			);
		},

		async findClaimIdsByInsightId(insightId: string): RepositoryResult<readonly string[]> {
			return tryCatchAsync(
				async () => {
					const rows = await db
						.select({ claimId: synthesisInsightClaimLinks.claimId })
						.from(synthesisInsightClaimLinks)
						.where(eq(synthesisInsightClaimLinks.insightId, insightId));
					return rows.map((row) => row.claimId);
				},
				(e) => mapDatabaseError(e, "synthesis.findClaimIdsByInsightId"),
			);
		},

		async findInsightClaimLinks(
			insightId: string,
		): RepositoryResult<readonly SynthesisInsightClaimLink[]> {
			return tryCatchAsync(
				async () =>
					db
						.select()
						.from(synthesisInsightClaimLinks)
						.where(eq(synthesisInsightClaimLinks.insightId, insightId)),
				(e) => mapDatabaseError(e, "synthesis.findInsightClaimLinks"),
			);
		},
	};
}

interface TopicRefreshStateSet {
	freshnessStatus: Topic["freshnessStatus"];
	staleReason?: Topic["staleReason"] | undefined;
	staleSince?: Topic["staleSince"] | undefined;
	lastRefreshAt?: Topic["lastRefreshAt"] | undefined;
	lastRefreshReason?: Topic["lastRefreshReason"] | undefined;
	nextRefreshAfter?: Topic["nextRefreshAfter"] | undefined;
	updatedAt: Date;
}

function buildTopicRefreshStateSet(input: TopicRefreshStateUpdate): TopicRefreshStateSet {
	const update: TopicRefreshStateSet = {
		freshnessStatus: input.freshnessStatus,
		updatedAt: new Date(),
	};
	if (input.staleReason !== undefined) update.staleReason = input.staleReason;
	if (input.staleSince !== undefined) update.staleSince = input.staleSince;
	if (input.lastRefreshAt !== undefined) update.lastRefreshAt = input.lastRefreshAt;
	if (input.lastRefreshReason !== undefined) update.lastRefreshReason = input.lastRefreshReason;
	if (input.nextRefreshAfter !== undefined) update.nextRefreshAfter = input.nextRefreshAfter;
	return update;
}

async function createTopicPageRows(
	tx: DatabaseTransaction,
	input: {
		readonly page: NewTopicPage;
		readonly claimLinks: readonly Omit<NewTopicPageClaimLink, "topicPageId">[];
		readonly insightLinks: readonly Omit<NewTopicPageInsightLink, "topicPageId">[];
	},
): Promise<TopicPageWithContent> {
	// Version allocation is a read-then-write operation. Serialize it per topic so
	// concurrent refreshes cannot select the same next version and violate the
	// unique (topic_id, version) constraint.
	await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${input.page.topicId}, 0))`);
	const latest = await tx
		.select({ version: topicPages.version })
		.from(topicPages)
		.where(eq(topicPages.topicId, input.page.topicId))
		.orderBy(desc(topicPages.version))
		.limit(1);
	const version = (latest[0]?.version ?? 0) + 1;
	const [created] = await tx
		.insert(topicPages)
		.values({ ...input.page, version })
		.returning();
	if (!created) throw new Error("Topic Page insert returned no rows.");

	if (input.claimLinks.length > 0) {
		await tx.insert(topicPageClaimLinks).values(
			input.claimLinks.map(
				(link, index): NewTopicPageClaimLink => ({
					topicPageId: created.id,
					claimId: link.claimId,
					position: link.position ?? index,
				}),
			),
		);
	}

	if (input.insightLinks.length > 0) {
		await tx.insert(topicPageInsightLinks).values(
			input.insightLinks.map(
				(link, index): NewTopicPageInsightLink => ({
					topicPageId: created.id,
					insightId: link.insightId,
					position: link.position ?? index,
				}),
			),
		);
	}

	const hydrated = await findTopicPageWithContentRows(tx, created.id);
	if (hydrated === null) throw new Error("Created Topic Page could not be reloaded.");
	return hydrated;
}

async function findLatestTopicPageWithContentRows(
	db: QueryExecutor,
	topicId: string,
): Promise<TopicPageWithContent | null> {
	const rows = await db
		.select({ page: topicPages })
		.from(topicPages)
		.where(eq(topicPages.topicId, topicId))
		.orderBy(desc(topicPages.version))
		.limit(1);
	const page = rows[0]?.page;
	if (page === undefined) return null;
	return findTopicPageWithContentRows(db, page.id);
}

async function findTopicPageWithContentRows(
	db: QueryExecutor,
	topicPageId: string,
): Promise<TopicPageWithContent | null> {
	const rows = await db
		.select({ topic: topics, page: topicPages })
		.from(topicPages)
		.innerJoin(topics, eq(topics.id, topicPages.topicId))
		.where(eq(topicPages.id, topicPageId))
		.limit(1);
	const row = rows[0];
	if (row === undefined) return null;

	const [claimLinks, insightLinks] = await Promise.all([
		findTopicPageClaimLinksRows(db, row.page.id),
		findTopicPageInsightLinksRows(db, row.page.id),
	]);
	const claimsWithEvidence = await findClaimsWithEvidenceRows(
		db,
		claimLinks.map((link) => link.claimId),
	);
	const insightsWithEvidence = await findInsightsWithEvidenceRows(
		db,
		insightLinks.map((link) => link.insightId),
	);

	return {
		topic: row.topic,
		page: row.page,
		claims: claimsWithEvidence,
		insights: insightsWithEvidence,
	};
}

async function findTopicPageClaimLinksRows(
	db: QueryExecutor,
	topicPageId: string,
): Promise<readonly TopicPageClaimLink[]> {
	return db
		.select()
		.from(topicPageClaimLinks)
		.where(eq(topicPageClaimLinks.topicPageId, topicPageId))
		.orderBy(asc(topicPageClaimLinks.position));
}

async function findTopicPageInsightLinksRows(
	db: QueryExecutor,
	topicPageId: string,
): Promise<readonly TopicPageInsightLink[]> {
	return db
		.select()
		.from(topicPageInsightLinks)
		.where(eq(topicPageInsightLinks.topicPageId, topicPageId))
		.orderBy(asc(topicPageInsightLinks.position));
}

async function findClaimsWithEvidenceRows(
	db: QueryExecutor,
	claimIds: readonly string[],
): Promise<readonly ClaimWithEvidence[]> {
	if (claimIds.length === 0) return [];
	const rows = await db
		.select()
		.from(claims)
		.where(inArray(claims.id, [...claimIds]));
	const orderedClaims = orderRowsById(rows, claimIds);
	const output: ClaimWithEvidence[] = [];
	for (const claim of orderedClaims) {
		output.push({
			claim,
			evidence: await findEvidenceByClaimRows(db, claim.id),
		});
	}
	return output;
}

async function findInsightsWithEvidenceRows(
	db: QueryExecutor,
	insightIds: readonly string[],
): Promise<readonly SynthesisInsightWithEvidence[]> {
	if (insightIds.length === 0) return [];
	const rows = await db
		.select()
		.from(synthesisInsights)
		.where(inArray(synthesisInsights.id, [...insightIds]));
	const orderedInsights = orderRowsById(rows, insightIds);
	const output: SynthesisInsightWithEvidence[] = [];
	for (const insight of orderedInsights) {
		output.push({
			insight,
			evidence: await findEvidenceByInsightRows(db, insight.id),
			claimIds: await findClaimIdsByInsightRows(db, insight.id),
		});
	}
	return output;
}

async function findEvidenceByClaimRows(
	db: QueryExecutor,
	claimId: string,
): Promise<readonly EvidenceRecord[]> {
	return db
		.select({
			id: evidenceRecords.id,
			sourceProfileId: evidenceRecords.sourceProfileId,
			documentId: evidenceRecords.documentId,
			modality: evidenceRecords.modality,
			excerpt: evidenceRecords.excerpt,
			location: evidenceRecords.location,
			extractionMethod: evidenceRecords.extractionMethod,
			confidence: evidenceRecords.confidence,
			modelId: evidenceRecords.modelId,
			promptVersion: evidenceRecords.promptVersion,
			metadata: evidenceRecords.metadata,
			createdAt: evidenceRecords.createdAt,
		})
		.from(evidenceRecords)
		.innerJoin(claimEvidenceLinks, eq(claimEvidenceLinks.evidenceId, evidenceRecords.id))
		.where(eq(claimEvidenceLinks.claimId, claimId))
		.orderBy(desc(evidenceRecords.createdAt));
}

async function findEvidenceByInsightRows(
	db: QueryExecutor,
	insightId: string,
): Promise<readonly EvidenceRecord[]> {
	return db
		.select({
			id: evidenceRecords.id,
			sourceProfileId: evidenceRecords.sourceProfileId,
			documentId: evidenceRecords.documentId,
			modality: evidenceRecords.modality,
			excerpt: evidenceRecords.excerpt,
			location: evidenceRecords.location,
			extractionMethod: evidenceRecords.extractionMethod,
			confidence: evidenceRecords.confidence,
			modelId: evidenceRecords.modelId,
			promptVersion: evidenceRecords.promptVersion,
			metadata: evidenceRecords.metadata,
			createdAt: evidenceRecords.createdAt,
		})
		.from(evidenceRecords)
		.innerJoin(
			synthesisInsightEvidenceLinks,
			eq(synthesisInsightEvidenceLinks.evidenceId, evidenceRecords.id),
		)
		.where(eq(synthesisInsightEvidenceLinks.insightId, insightId))
		.orderBy(desc(evidenceRecords.createdAt));
}

async function findClaimIdsByInsightRows(
	db: QueryExecutor,
	insightId: string,
): Promise<readonly string[]> {
	const rows = await db
		.select({ claimId: synthesisInsightClaimLinks.claimId })
		.from(synthesisInsightClaimLinks)
		.where(eq(synthesisInsightClaimLinks.insightId, insightId));
	return rows.map((row) => row.claimId);
}

function orderRowsById<T extends { readonly id: string }>(
	rows: readonly T[],
	ids: readonly string[],
): readonly T[] {
	const byId = new Map(rows.map((row) => [row.id, row]));
	return ids.map((id) => byId.get(id)).filter((row): row is T => row !== undefined);
}

async function updateClaimTrustStateRows(
	tx: DatabaseTransaction,
	input: ClaimTrustStateUpdateInput,
): Promise<ClaimTrustStateUpdateResult> {
	const current = await findClaimForReview(tx, input.claimId);
	const now = new Date();
	const [updated] = await tx
		.update(claims)
		.set({
			trustState: input.trustState,
			updatedAt: now,
		})
		.where(eq(claims.id, input.claimId))
		.returning();
	if (!updated) throw new Error("Claim trust-state update returned no rows.");

	const event = await createClaimReviewEvent(tx, {
		claimId: input.claimId,
		eventType: "trust_state_changed",
		actorId: input.actorId,
		previousTrustState: current.trustState,
		newTrustState: input.trustState,
		reason: input.reason,
		metadata: input.metadata ?? {},
	});

	return {
		claim: updated,
		event,
	};
}

async function mergeClaimRows(
	tx: DatabaseTransaction,
	input: ClaimMergeInput,
): Promise<ClaimMergeResult> {
	const source = await findClaimForReview(tx, input.sourceClaimId);
	const target = await findClaimForReview(tx, input.targetClaimId);
	if (source.id === target.id) throw new Error("Cannot merge a Claim into itself.");

	const addedEvidenceLinks = await copyEvidenceLinksToTargetClaim(tx, source.id, target.id);
	const addedInsightLinks = await copyInsightLinksToTargetClaim(tx, source.id, target.id);
	const mergedAt = new Date();
	const [updatedSource] = await tx
		.update(claims)
		.set({
			trustState: "deprecated",
			metadata: {
				...source.metadata,
				mergedIntoClaimId: target.id,
				mergedAt: mergedAt.toISOString(),
				mergeReason: input.reason,
			},
			updatedAt: mergedAt,
		})
		.where(eq(claims.id, source.id))
		.returning();
	if (!updatedSource) throw new Error("Merged Claim update returned no rows.");

	const event = await createClaimReviewEvent(tx, {
		claimId: source.id,
		eventType: "claims_merged",
		actorId: input.actorId,
		previousTrustState: source.trustState,
		newTrustState: "deprecated",
		mergedFromClaimId: source.id,
		mergedIntoClaimId: target.id,
		reason: input.reason,
		metadata: {
			addedEvidenceLinks,
			addedInsightLinks,
			targetClaimStatement: target.statement,
			...(input.metadata ?? {}),
		},
	});

	return {
		sourceClaim: updatedSource,
		targetClaim: target,
		event,
		addedEvidenceLinks,
		addedInsightLinks,
	};
}

async function findClaimForReview(tx: DatabaseTransaction, claimId: string): Promise<Claim> {
	const rows = await tx.select().from(claims).where(eq(claims.id, claimId)).limit(1);
	const claim = rows[0];
	if (!claim) throw new Error("Claim not found.");
	return claim;
}

async function createClaimReviewEvent(
	tx: DatabaseTransaction,
	event: NewClaimReviewEvent,
): Promise<ClaimReviewEvent> {
	const [created] = await tx.insert(claimReviewEvents).values(event).returning();
	if (!created) throw new Error("Claim review event insert returned no rows.");
	return created;
}

async function copyEvidenceLinksToTargetClaim(
	tx: DatabaseTransaction,
	sourceClaimId: string,
	targetClaimId: string,
): Promise<number> {
	const sourceLinks = await tx
		.select()
		.from(claimEvidenceLinks)
		.where(eq(claimEvidenceLinks.claimId, sourceClaimId));
	if (sourceLinks.length === 0) return 0;

	const targetLinks = await tx
		.select()
		.from(claimEvidenceLinks)
		.where(eq(claimEvidenceLinks.claimId, targetClaimId));
	const targetEvidenceIds = new Set(targetLinks.map((link) => link.evidenceId));
	const missingLinks = sourceLinks
		.filter((link) => !targetEvidenceIds.has(link.evidenceId))
		.map(
			(link): NewClaimEvidenceLink => ({
				claimId: targetClaimId,
				evidenceId: link.evidenceId,
				supportRole: link.supportRole,
			}),
		);

	if (missingLinks.length > 0) await tx.insert(claimEvidenceLinks).values(missingLinks);
	return missingLinks.length;
}

async function copyInsightLinksToTargetClaim(
	tx: DatabaseTransaction,
	sourceClaimId: string,
	targetClaimId: string,
): Promise<number> {
	const sourceLinks = await tx
		.select()
		.from(synthesisInsightClaimLinks)
		.where(eq(synthesisInsightClaimLinks.claimId, sourceClaimId));
	if (sourceLinks.length === 0) return 0;

	const targetLinks = await tx
		.select()
		.from(synthesisInsightClaimLinks)
		.where(eq(synthesisInsightClaimLinks.claimId, targetClaimId));
	const targetInsightIds = new Set(targetLinks.map((link) => link.insightId));
	const missingLinks = sourceLinks
		.filter((link) => !targetInsightIds.has(link.insightId))
		.map(
			(link): NewSynthesisInsightClaimLink => ({
				insightId: link.insightId,
				claimId: targetClaimId,
				relationType: link.relationType,
			}),
		);

	if (missingLinks.length > 0) await tx.insert(synthesisInsightClaimLinks).values(missingLinks);
	return missingLinks.length;
}

async function createExtractionRows(
	tx: DatabaseTransaction,
	items: readonly NewClaimWithEvidence[],
): Promise<readonly ClaimWithEvidence[]> {
	const created: ClaimWithEvidence[] = [];

	for (const item of items) {
		created.push(await createClaimWithEvidenceRows(tx, item));
	}

	return created;
}

async function createClaimWithEvidenceRows(
	tx: DatabaseTransaction,
	item: NewClaimWithEvidence,
): Promise<ClaimWithEvidence> {
	if (item.evidence.length === 0) {
		throw new Error("Cannot create a Claim without Evidence.");
	}

	const createdEvidence = await tx
		.insert(evidenceRecords)
		.values([...item.evidence])
		.returning();
	if (createdEvidence.length !== item.evidence.length) {
		throw new Error("Evidence insert returned an unexpected number of rows.");
	}

	const [createdClaim] = await tx.insert(claims).values(item.claim).returning();
	if (!createdClaim) throw new Error("Claim insert returned no rows.");

	const links = createdEvidence.map(
		(evidence): NewClaimEvidenceLink => ({
			claimId: createdClaim.id,
			evidenceId: evidence.id,
			supportRole: "supports",
		}),
	);
	await tx.insert(claimEvidenceLinks).values(links);

	return {
		claim: createdClaim,
		evidence: createdEvidence,
	};
}

async function createInsightExtractionRows(
	tx: DatabaseTransaction,
	items: readonly NewSynthesisInsightWithEvidence[],
): Promise<readonly SynthesisInsightWithEvidence[]> {
	const created: SynthesisInsightWithEvidence[] = [];

	for (const item of items) {
		created.push(await createInsightWithEvidenceRows(tx, item));
	}

	return created;
}

async function createInsightWithEvidenceRows(
	tx: DatabaseTransaction,
	item: NewSynthesisInsightWithEvidence,
): Promise<SynthesisInsightWithEvidence> {
	if (item.evidence.length === 0) {
		throw new Error("Cannot create a synthesis insight without Evidence.");
	}

	const createdEvidence = await tx
		.insert(evidenceRecords)
		.values([...item.evidence])
		.returning();
	if (createdEvidence.length !== item.evidence.length) {
		throw new Error("Insight Evidence insert returned an unexpected number of rows.");
	}

	const [createdInsight] = await tx.insert(synthesisInsights).values(item.insight).returning();
	if (!createdInsight) throw new Error("Synthesis insight insert returned no rows.");

	await tx.insert(synthesisInsightEvidenceLinks).values(
		createdEvidence.map(
			(evidence): NewSynthesisInsightEvidenceLink => ({
				insightId: createdInsight.id,
				evidenceId: evidence.id,
				supportRole: "supports",
			}),
		),
	);

	const uniqueClaimIds = [
		...new Set(item.claimIds.map((claimId) => claimId.trim().toLowerCase())),
	].filter((claimId) => claimId.length > 0);
	if (uniqueClaimIds.length > 0) {
		await tx.insert(synthesisInsightClaimLinks).values(
			uniqueClaimIds.map(
				(claimId): NewSynthesisInsightClaimLink => ({
					insightId: createdInsight.id,
					claimId,
					relationType: "related",
				}),
			),
		);
	}

	return {
		insight: createdInsight,
		evidence: createdEvidence,
		claimIds: uniqueClaimIds,
	};
}

function buildFilterConditions(filters?: SynthesisFilters) {
	const conditions = [];

	if (filters?.sourceProfileId !== undefined) {
		conditions.push(eq(claims.sourceProfileId, filters.sourceProfileId));
	}

	if (filters?.documentId !== undefined) {
		conditions.push(eq(claims.documentId, filters.documentId));
	}

	if (filters?.trustState !== undefined) {
		conditions.push(eq(claims.trustState, filters.trustState));
	}

	return conditions;
}

function buildInsightFilterConditions(filters?: SynthesisInsightFilters) {
	const conditions = [];

	if (filters?.sourceProfileId !== undefined) {
		conditions.push(eq(synthesisInsights.sourceProfileId, filters.sourceProfileId));
	}

	if (filters?.documentId !== undefined) {
		conditions.push(eq(synthesisInsights.documentId, filters.documentId));
	}

	if (filters?.insightType !== undefined) {
		conditions.push(eq(synthesisInsights.insightType, filters.insightType));
	}

	return conditions;
}

function normalizeTopicLabelForRepository(value: string): string {
	return value.trim().toLowerCase().replace(/\s+/g, " ");
}
