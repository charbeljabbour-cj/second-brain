#!/usr/bin/env bun
/**
 * Repair/backfill derived fields on existing Qdrant vector points.
 *
 * Dry-run by default:
 *   bun run vector:repair
 *
 * Apply repairs after reviewing the report:
 *   bun run vector:repair -- --apply
 *
 * Useful scoped runs:
 *   bun run vector:repair -- --repair sparse --point-type highlight
 *   bun run vector:repair -- --document-id <id> --apply
 */

import { parseArgs } from "node:util";
import {
	type RepairVectorIndexInput,
	type VectorRepairKind,
	repairVectorIndex,
} from "@my-second-brain/app/use-cases/vector-repair";
import { createQdrantClient } from "@my-second-brain/clients";
import { PointType, type PointType as PointTypeValue } from "@my-second-brain/domain";
import { isErr } from "@my-second-brain/shared";
import { db } from "@my-second-brain/shared/env";

const pointTypeValues = Object.values(PointType);

async function main(): Promise<void> {
	const parsed = parseArgs({
		options: {
			apply: { type: "boolean", default: false },
			"dry-run": { type: "boolean", default: false },
			limit: { type: "string" },
			"batch-size": { type: "string" },
			repair: { type: "string", multiple: true },
			"point-type": { type: "string", multiple: true },
			"document-id": { type: "string", multiple: true },
			help: { type: "boolean", short: "h", default: false },
		},
		allowPositionals: false,
	});

	if (parsed.values.help) {
		printHelp();
		return;
	}

	if (parsed.values.apply && parsed.values["dry-run"]) {
		throw new Error("Use either --apply or --dry-run, not both.");
	}

	const repairs = parseRepairKinds(parsed.values.repair);
	const pointTypes = parsePointTypes(parsed.values["point-type"]);
	const documentIds = parseStringList(parsed.values["document-id"]);
	const limit = parsePositiveInteger(parsed.values.limit, "limit");
	const batchSize = parsePositiveInteger(parsed.values["batch-size"], "batch-size");
	const dryRun = !parsed.values.apply;

	const qdrantApiKey = db.qdrantApiKey();
	const vectorStore = createQdrantClient(db.qdrantUrl(), {
		...(qdrantApiKey !== undefined && { apiKey: qdrantApiKey }),
	});

	const input: RepairVectorIndexInput = {
		dryRun,
		...(repairs !== undefined && { repairs }),
		...(batchSize !== undefined && { batchSize }),
		...(limit !== undefined && { limit }),
		...(pointTypes !== undefined && { pointTypes }),
		...(documentIds !== undefined && { documentIds }),
	};

	const result = await repairVectorIndex(input, { vectorStore });
	if (isErr(result)) {
		console.error(JSON.stringify(result.error, null, 2));
		process.exit(1);
	}

	console.log(JSON.stringify(result.value, null, 2));
	if (result.value.dryRun && result.value.wouldRepair > 0) {
		console.log(
			`\nDry run only. Re-run with --apply to repair ${result.value.wouldRepair} point(s).`,
		);
	}
}

function printHelp(): void {
	console.log(`Usage: bun run vector:repair -- [options]

Options:
  --apply                 Write repairs. Default is dry-run.
  --dry-run               Force dry-run mode.
  --repair <kind>         Repair kind: sparse, payload_text. Can repeat or use comma-separated values.
  --point-type <type>     Limit to: ${pointTypeValues.join(", ")}. Can repeat or use comma-separated values.
  --document-id <id>      Limit to one or more document IDs.
  --limit <n>             Stop after scanning n points.
  --batch-size <n>        Scroll batch size, 1-500. Default: 100.
  -h, --help              Show this help.
`);
}

function parseRepairKinds(
	values: readonly string[] | undefined,
): readonly VectorRepairKind[] | undefined {
	const rawValues = parseStringList(values);
	if (rawValues === undefined) return undefined;

	const repairs: VectorRepairKind[] = [];
	for (const value of rawValues) {
		if (!isVectorRepairKind(value)) {
			throw new Error(`Unknown repair kind "${value}". Expected sparse or payload_text.`);
		}
		if (!repairs.includes(value)) repairs.push(value);
	}
	return repairs;
}

function parsePointTypes(
	values: readonly string[] | undefined,
): readonly PointTypeValue[] | undefined {
	const rawValues = parseStringList(values);
	if (rawValues === undefined) return undefined;

	const pointTypes: PointTypeValue[] = [];
	for (const value of rawValues) {
		if (!isPointType(value)) {
			throw new Error(
				`Unknown point type "${value}". Expected one of: ${pointTypeValues.join(", ")}.`,
			);
		}
		if (!pointTypes.includes(value)) pointTypes.push(value);
	}
	return pointTypes;
}

function parseStringList(values: readonly string[] | undefined): readonly string[] | undefined {
	if (values === undefined || values.length === 0) return undefined;
	const parsed = values
		.flatMap((value) => value.split(","))
		.map((value) => value.trim())
		.filter((value) => value.length > 0);

	return parsed.length > 0 ? parsed : undefined;
}

function parsePositiveInteger(value: string | undefined, flagName: string): number | undefined {
	if (value === undefined) return undefined;
	const parsed = Number(value);
	if (!Number.isInteger(parsed) || parsed < 1) {
		throw new Error(`--${flagName} must be a positive integer.`);
	}
	return parsed;
}

function isVectorRepairKind(value: string): value is VectorRepairKind {
	return value === "sparse" || value === "payload_text";
}

function isPointType(value: string): value is PointTypeValue {
	return pointTypeValues.includes(value as PointTypeValue);
}

main().catch((error: unknown) => {
	console.error(error instanceof Error ? error.message : String(error));
	process.exit(1);
});
