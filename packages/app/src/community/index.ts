/**
 * Community Detection Module
 *
 * Provides community detection functionality using Neo4j GDS algorithms.
 * Communities group related concepts based on their graph relationships.
 */

export {
	detectCommunities,
	getCommunities,
	getCommunity,
	getConceptCommunity,
	checkGdsAvailability,
	formatCommunityReport,
} from "./service.ts";

export type { CommunityDeps, CommunityServiceResult } from "./service.ts";
