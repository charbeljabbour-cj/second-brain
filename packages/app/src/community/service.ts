/**
 * Community Detection Service
 *
 * Application layer service for community detection operations.
 * Wraps Neo4j GDS functionality with business logic.
 */

import { AppError, type Result, err, ok } from "@my-second-brain/shared";
import type {
	CommunityDetectionOptions,
	CommunityDetectionResult,
	CommunityNode,
	CommunityWithMembers,
	IGraphStore,
} from "../ports/graph-store.ts";

// =============================================================================
// Types
// =============================================================================

export interface CommunityDeps {
	readonly graphStore: IGraphStore;
}

/**
 * Community-related errors
 */
export class CommunityError extends AppError {
	readonly code = "COMMUNITY_ERROR" as const;
	readonly statusCode = 500;
}

/**
 * Error when GDS is not available
 */
export class GdsNotAvailableError extends AppError {
	readonly code = "GDS_NOT_AVAILABLE" as const;
	readonly statusCode = 503;

	constructor() {
		super(
			"Neo4j GDS plugin is not installed. Community detection requires the Graph Data Science library.",
			{ hint: "Install Neo4j GDS plugin or use Neo4j AuraDB with GDS enabled." },
		);
	}
}

/**
 * Error when there's insufficient data for community detection
 */
export class InsufficientDataError extends AppError {
	readonly code = "INSUFFICIENT_DATA" as const;
	readonly statusCode = 400;

	constructor(conceptCount: number, minRequired: number) {
		super(
			`Insufficient concepts for community detection. Found ${conceptCount}, need at least ${minRequired}.`,
			{ conceptCount, minRequired },
		);
	}
}

/**
 * All community error types
 */
export type CommunityErrorType = CommunityError | GdsNotAvailableError | InsufficientDataError;

export type CommunityServiceResult<T> = Result<T, CommunityErrorType>;

// =============================================================================
// Service Functions
// =============================================================================

/**
 * Check if Neo4j GDS is available
 */
export async function checkGdsAvailability(
	deps: CommunityDeps,
): Promise<CommunityServiceResult<boolean>> {
	const result = await deps.graphStore.isGdsAvailable();

	if (!result.ok) {
		return err(new CommunityError("Failed to check GDS availability", { cause: result.error }));
	}

	return ok(result.value);
}

/**
 * Run community detection on concepts
 *
 * Uses Neo4j GDS Louvain algorithm by default. Falls back gracefully
 * if GDS is not available.
 */
export async function detectCommunities(
	deps: CommunityDeps,
	options?: CommunityDetectionOptions,
): Promise<CommunityServiceResult<CommunityDetectionResult>> {
	// First check if GDS is available
	const gdsCheck = await deps.graphStore.isGdsAvailable();
	if (!gdsCheck.ok) {
		return err(new CommunityError("Failed to check GDS availability", { cause: gdsCheck.error }));
	}

	if (!gdsCheck.value) {
		return err(new GdsNotAvailableError());
	}

	// Check if we have enough concepts
	const conceptCount = await deps.graphStore.countNodes("Concept");
	if (!conceptCount.ok) {
		return err(new CommunityError("Failed to count concepts", { cause: conceptCount.error }));
	}

	const minConcepts = options?.minCommunitySize ?? 2;
	if (conceptCount.value < minConcepts * 2) {
		return err(new InsufficientDataError(conceptCount.value, minConcepts * 2));
	}

	// Run community detection
	const result = await deps.graphStore.detectCommunities(options);

	if (!result.ok) {
		return err(new CommunityError("Failed to detect communities", { cause: result.error }));
	}

	return ok(result.value);
}

/**
 * Get all communities with their members
 */
export async function getCommunities(
	deps: CommunityDeps,
	limit?: number,
): Promise<CommunityServiceResult<readonly CommunityWithMembers[]>> {
	const result = await deps.graphStore.getCommunities(limit);

	if (!result.ok) {
		return err(new CommunityError("Failed to get communities", { cause: result.error }));
	}

	return ok(result.value);
}

/**
 * Get a specific community by ID
 */
export async function getCommunity(
	deps: CommunityDeps,
	communityId: string,
): Promise<CommunityServiceResult<CommunityWithMembers | null>> {
	const result = await deps.graphStore.getCommunity(communityId);

	if (!result.ok) {
		return err(new CommunityError("Failed to get community", { cause: result.error }));
	}

	return ok(result.value);
}

/**
 * Get the community a concept belongs to
 */
export async function getConceptCommunity(
	deps: CommunityDeps,
	conceptId: string,
): Promise<CommunityServiceResult<CommunityNode | null>> {
	const result = await deps.graphStore.getConceptCommunity(conceptId);

	if (!result.ok) {
		return err(new CommunityError("Failed to get concept community", { cause: result.error }));
	}

	return ok(result.value);
}

/**
 * Format community detection results as a readable report
 */
export function formatCommunityReport(result: CommunityDetectionResult): string {
	const lines: string[] = [
		"📊 Community Detection Report",
		"═══════════════════════════════",
		"",
		`Total Communities: ${result.communityCount}`,
		`Hierarchy Levels: ${result.levels}`,
		`Modularity Score: ${(result.modularity * 100).toFixed(1)}%`,
		`Computation Time: ${result.computeTimeMs}ms`,
		"",
		"Communities:",
		"───────────────────────────────",
	];

	// Sort communities by size
	const sortedCommunities = [...result.communities].sort((a, b) => b.memberCount - a.memberCount);

	for (let i = 0; i < sortedCommunities.length; i++) {
		const community = sortedCommunities[i];
		if (community) {
			lines.push(`${i + 1}. ${community.name}`);
			lines.push(`   Members: ${community.memberCount}`);
			if (community.description) {
				lines.push(`   ${community.description}`);
			}
			lines.push("");
		}
	}

	return lines.join("\n");
}

/**
 * Format community with members as a detailed view
 */
export function formatCommunityDetails(communityWithMembers: CommunityWithMembers): string {
	const { community, members } = communityWithMembers;

	const lines: string[] = [
		`🏘️ Community: ${community.name}`,
		"═══════════════════════════════",
		"",
		`ID: ${community.id}`,
		`Members: ${community.memberCount}`,
		`Created: ${community.createdAt.toISOString()}`,
		"",
		"Member Concepts:",
		"───────────────────────────────",
	];

	// Sort members by mention count
	const sortedMembers = [...members].sort((a, b) => b.mentionCount - a.mentionCount);

	for (const member of sortedMembers) {
		const confidence = member.confidence ? ` (${(member.confidence * 100).toFixed(0)}%)` : "";
		lines.push(`• ${member.name}${confidence} - ${member.mentionCount} mentions`);
	}

	return lines.join("\n");
}
