/**
 * Workflow Dependency Context
 *
 * Holds the initialized WorkflowDeps singleton for use by Inngest step bodies.
 * The deps are set once at service startup (before the server starts accepting
 * connections) and then accessed by step closures at execution time.
 *
 * This avoids circular imports between index.ts (which initializes deps) and
 * the Inngest function modules (which use deps in step bodies).
 */

import type { WorkflowDeps } from "./deps.ts";

let Deps: WorkflowDeps | undefined;

/**
 * Set the global workflow deps. Called once from index.ts at startup.
 */
export function setWorkflowDeps(deps: WorkflowDeps): void {
	Deps = deps;
}

/**
 * Get the global workflow deps. Throws if not yet initialized.
 *
 * Step bodies call this lazily at execution time (not at function-definition
 * time), so the deps are guaranteed to be set by then.
 */
export function getWorkflowDeps(): WorkflowDeps {
	if (Deps === undefined) {
		throw new Error("Workflow deps not initialized. setWorkflowDeps() must be called at startup.");
	}
	return Deps;
}
