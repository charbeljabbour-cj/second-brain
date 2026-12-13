/**
 * Community Router
 *
 * tRPC procedures for community detection and visualization:
 * - Check GDS availability
 * - Run community detection
 * - Get communities and their members
 * - Get concept community membership
 */

import {
	checkGdsAvailability,
	detectCommunities,
	formatCommunityReport,
	getCommunities,
	getCommunity,
	getConceptCommunity,
} from "@my-second-brain/app";
import { z } from "zod";
import { unwrapOrThrow } from "../trpc/error-handler.ts";
import { loggedProcedure, router } from "../trpc/trpc.ts";

// =============================================================================
// Input Schemas
// =============================================================================

const detectOptionsSchema = z.object({
	algorithm: z.enum(["louvain", "leiden", "label_propagation"]).optional(),
	maxIterations: z.number().int().min(1).max(100).optional(),
	includeIntermediateCommunities: z.boolean().optional(),
	minCommunitySize: z.number().int().min(1).max(100).optional(),
	relationshipTypes: z.array(z.string()).optional(),
	seedProperty: z.string().optional(),
});

const getCommunitiesSchema = z.object({
	limit: z.number().int().min(1).max(100).optional(),
});

const getCommunitySchema = z.object({
	communityId: z.string().min(1),
});

const getConceptCommunitySchema = z.object({
	conceptId: z.string().min(1),
});

// =============================================================================
// Router
// =============================================================================

export const communityRouter = router({
	/**
	 * Check if Neo4j GDS is available
	 *
	 * Returns true if community detection features can be used.
	 */
	gdsAvailable: loggedProcedure.query(async ({ ctx }) => {
		const result = await checkGdsAvailability({
			graphStore: ctx.deps.graphStore,
		});
		return unwrapOrThrow(result);
	}),

	/**
	 * Run community detection on concept nodes
	 *
	 * Uses Neo4j GDS algorithms to cluster related concepts.
	 * Requires GDS plugin to be installed.
	 */
	detect: loggedProcedure.input(detectOptionsSchema.optional()).mutation(async ({ ctx, input }) => {
		// Filter out undefined values to satisfy exactOptionalPropertyTypes
		const options = input
			? {
					...(input.algorithm !== undefined && { algorithm: input.algorithm }),
					...(input.maxIterations !== undefined && { maxIterations: input.maxIterations }),
					...(input.includeIntermediateCommunities !== undefined && {
						includeIntermediateCommunities: input.includeIntermediateCommunities,
					}),
					...(input.minCommunitySize !== undefined && { minCommunitySize: input.minCommunitySize }),
					...(input.relationshipTypes !== undefined && {
						relationshipTypes: input.relationshipTypes,
					}),
					...(input.seedProperty !== undefined && { seedProperty: input.seedProperty }),
				}
			: undefined;
		const result = await detectCommunities({ graphStore: ctx.deps.graphStore }, options);
		return unwrapOrThrow(result);
	}),

	/**
	 * Get community detection report (formatted text)
	 */
	detectReport: loggedProcedure
		.input(detectOptionsSchema.optional())
		.mutation(async ({ ctx, input }) => {
			// Filter out undefined values to satisfy exactOptionalPropertyTypes
			const options = input
				? {
						...(input.algorithm !== undefined && { algorithm: input.algorithm }),
						...(input.maxIterations !== undefined && { maxIterations: input.maxIterations }),
						...(input.includeIntermediateCommunities !== undefined && {
							includeIntermediateCommunities: input.includeIntermediateCommunities,
						}),
						...(input.minCommunitySize !== undefined && {
							minCommunitySize: input.minCommunitySize,
						}),
						...(input.relationshipTypes !== undefined && {
							relationshipTypes: input.relationshipTypes,
						}),
						...(input.seedProperty !== undefined && { seedProperty: input.seedProperty }),
					}
				: undefined;
			const result = await detectCommunities({ graphStore: ctx.deps.graphStore }, options);
			const detection = unwrapOrThrow(result);
			return formatCommunityReport(detection);
		}),

	/**
	 * Get all communities with their members
	 */
	list: loggedProcedure.input(getCommunitiesSchema.optional()).query(async ({ ctx, input }) => {
		const result = await getCommunities({ graphStore: ctx.deps.graphStore }, input?.limit);
		return unwrapOrThrow(result);
	}),

	/**
	 * Get a specific community by ID
	 */
	get: loggedProcedure.input(getCommunitySchema).query(async ({ ctx, input }) => {
		const result = await getCommunity({ graphStore: ctx.deps.graphStore }, input.communityId);
		return unwrapOrThrow(result);
	}),

	/**
	 * Get the community a concept belongs to
	 */
	conceptCommunity: loggedProcedure
		.input(getConceptCommunitySchema)
		.query(async ({ ctx, input }) => {
			const result = await getConceptCommunity(
				{ graphStore: ctx.deps.graphStore },
				input.conceptId,
			);
			return unwrapOrThrow(result);
		}),
});

export type CommunityRouter = typeof communityRouter;
