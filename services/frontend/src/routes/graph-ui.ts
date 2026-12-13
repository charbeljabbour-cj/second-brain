export const graphOverviewRequestLimits = {
	nodeLimit: 1000,
	edgeLimit: 5000,
} as const;

export function getGraphErrorMessage(error: unknown): string {
	if (error instanceof Error && error.message.length > 0) {
		return error.message;
	}

	if (typeof error === "object" && error !== null && "message" in error) {
		const message = (error as { readonly message?: unknown }).message;
		if (typeof message === "string" && message.length > 0) {
			return message;
		}
	}

	return "Knowledge graph request failed.";
}
