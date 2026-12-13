import { describe, expect, test } from "bun:test";
import {
	getGraphErrorMessage,
	graphOverviewRequestLimits,
} from "../../../services/frontend/src/routes/graph-ui.ts";

describe("Graph UI helpers", () => {
	test("uses graph overview limits accepted by the API", () => {
		expect(graphOverviewRequestLimits).toEqual({
			nodeLimit: 1000,
			edgeLimit: 5000,
		});
	});

	test("extracts graph query error messages for the empty-state overlay", () => {
		expect(getGraphErrorMessage(new Error("Number must be less than or equal to 1000"))).toBe(
			"Number must be less than or equal to 1000",
		);
		expect(getGraphErrorMessage({ message: "Authentication required" })).toBe(
			"Authentication required",
		);
		expect(getGraphErrorMessage(null)).toBe("Knowledge graph request failed.");
	});
});
