import { verifyToken } from "@clerk/backend";

export interface ClerkAuthConfig {
	readonly secretKey?: string;
	readonly jwtKey?: string;
	readonly authorizedParties?: readonly string[];
	readonly audience?: readonly string[];
	readonly allowedUserIds?: readonly string[];
}

export interface VerifiedClerkSession {
	readonly userId: string;
	readonly sessionId: string | null;
}

function normalizeList(values?: readonly string[]): string[] | undefined {
	if (!values || values.length === 0) return undefined;
	const filtered = values.map((value) => value.trim()).filter(Boolean);
	return filtered.length > 0 ? filtered : undefined;
}

export async function verifyClerkBearerToken(
	token: string,
	config: ClerkAuthConfig,
): Promise<VerifiedClerkSession> {
	if (!(config.secretKey || config.jwtKey)) {
		throw new Error("Clerk bearer auth is not configured");
	}

	const payload = await verifyToken(token, {
		...(config.secretKey ? { secretKey: config.secretKey } : {}),
		...(config.jwtKey ? { jwtKey: config.jwtKey } : {}),
		...(normalizeList(config.authorizedParties)
			? { authorizedParties: normalizeList(config.authorizedParties) }
			: {}),
		...(normalizeList(config.audience) ? { audience: normalizeList(config.audience) } : {}),
	});

	if (!payload?.sub) {
		throw new Error("Verified Clerk token is missing subject");
	}

	const allowedUserIds = normalizeList(config.allowedUserIds);
	if (allowedUserIds && !allowedUserIds.includes(payload.sub)) {
		throw new Error("Clerk user is not authorized for this application");
	}

	return {
		userId: payload.sub,
		sessionId: typeof payload.sid === "string" ? payload.sid : null,
	};
}
