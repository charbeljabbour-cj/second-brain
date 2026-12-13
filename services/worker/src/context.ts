/**
 * Worker Dependency Context
 *
 * Holds the initialized WorkerDeps singleton for use by Inngest step bodies.
 * The deps are set once at service startup (before the server starts accepting
 * connections) and then accessed by step closures at execution time.
 *
 * This avoids circular imports between index.ts (which initializes deps) and
 * the Inngest function modules (which use deps in step bodies).
 */

import type { WorkerDeps } from "./deps.ts";

let Deps: WorkerDeps | undefined;

/**
 * Set the global worker deps. Called once from index.ts at startup.
 */
export function setWorkerDeps(deps: WorkerDeps): void {
	Deps = deps;
}

/**
 * Get the global worker deps. Throws if not yet initialized.
 *
 * Step bodies call this lazily at execution time (not at function-definition
 * time), so the deps are guaranteed to be set by then.
 */
export function getWorkerDeps(): WorkerDeps {
	if (Deps === undefined) {
		throw new Error("Worker deps not initialized. setWorkerDeps() must be called at startup.");
	}
	return Deps;
}
