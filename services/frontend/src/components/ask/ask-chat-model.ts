import { ASK_QUESTION_MAX_LENGTH } from "@my-second-brain/shared/contracts/query";

export interface AskCitation {
	readonly text: string;
	readonly documentId: string;
	readonly sourceUrl?: string;
}

export interface AskChatMessage {
	readonly id: string;
	readonly role: "user" | "assistant";
	readonly content: string;
	readonly citations?: readonly AskCitation[];
	readonly relatedConcepts?: readonly string[];
	readonly followUpQuestions?: readonly string[];
	readonly confidence?: number;
	readonly timestamp: string;
	readonly error?: boolean;
	readonly retryQuestion?: string;
}

export interface AskChatSession {
	readonly id: string;
	readonly title: string;
	readonly createdAt: string;
	readonly updatedAt: string;
	readonly messages: readonly AskChatMessage[];
}

export interface AskRequestPreferences {
	readonly expandGraph: boolean;
}

export interface AskConversationMessage {
	readonly role: "user" | "assistant";
	readonly content: string;
}

const fallbackSessionTitle = "New conversation";

export function createAskChatId(prefix: "message" | "session"): string {
	const randomId =
		typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
			? crypto.randomUUID()
			: `${Date.now()}-${Math.random().toString(36).slice(2)}`;
	return `${prefix}-${randomId}`;
}

export function deriveAskSessionTitle(question: string): string {
	const normalized = question.replace(/\s+/g, " ").trim();
	if (normalized.length === 0) return fallbackSessionTitle;
	if (normalized.length <= 52) return normalized;
	return `${normalized.slice(0, 51).trimEnd()}…`;
}

export function createAskSession(
	firstMessage: AskChatMessage,
	sessionId = createAskChatId("session"),
): AskChatSession {
	return {
		id: sessionId,
		title: deriveAskSessionTitle(firstMessage.content),
		createdAt: firstMessage.timestamp,
		updatedAt: firstMessage.timestamp,
		messages: [firstMessage],
	};
}

export function appendAskMessage(
	sessions: readonly AskChatSession[],
	sessionId: string,
	message: AskChatMessage,
): AskChatSession[] {
	return sessions
		.map((session) =>
			session.id === sessionId
				? {
						...session,
						updatedAt: message.timestamp,
						messages: [...session.messages, message],
					}
				: session,
		)
		.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export function isAskChatMessage(value: unknown): value is AskChatMessage {
	if (typeof value !== "object" || value === null) return false;
	const candidate = value as Record<string, unknown>;
	return (
		typeof candidate.id === "string" &&
		(candidate.role === "user" || candidate.role === "assistant") &&
		typeof candidate.content === "string" &&
		typeof candidate.timestamp === "string" &&
		isOptionalBoolean(candidate.error) &&
		isOptionalString(candidate.retryQuestion) &&
		isOptionalConfidence(candidate.confidence) &&
		isOptionalStringArray(candidate.relatedConcepts) &&
		isOptionalStringArray(candidate.followUpQuestions) &&
		(candidate.citations === undefined ||
			(Array.isArray(candidate.citations) && candidate.citations.every(isAskCitation)))
	);
}

export function parseAskChatSessions(value: unknown): AskChatSession[] {
	if (!Array.isArray(value)) return [];
	return value.filter(isAskChatSession);
}

export function parseAskRequestPreferences(value: unknown): AskRequestPreferences {
	if (typeof value !== "object" || value === null) return { expandGraph: true };
	const candidate = value as Record<string, unknown>;
	return {
		expandGraph: typeof candidate.expandGraph === "boolean" ? candidate.expandGraph : true,
	};
}

export function parseAskSidebarCollapsed(value: unknown): boolean {
	return typeof value === "boolean" ? value : false;
}

export function normalizeAskQuestion(question: string): string | null {
	const normalized = question.trim();
	if (normalized.length === 0 || normalized.length > ASK_QUESTION_MAX_LENGTH) return null;
	return normalized;
}

export function buildAskConversationHistory(
	messages: readonly AskChatMessage[],
	retryQuestion?: string,
): AskConversationMessage[] {
	const usableMessages = messages.filter((message) => !message.error);
	if (retryQuestion === undefined) {
		return usableMessages.slice(-8).map(toConversationMessage);
	}

	const normalizedRetryQuestion = retryQuestion.trim();
	let matchingQuestionIndex = -1;
	for (let index = usableMessages.length - 1; index >= 0; index -= 1) {
		const message = usableMessages[index];
		if (message?.role === "user" && message.content.trim() === normalizedRetryQuestion) {
			matchingQuestionIndex = index;
			break;
		}
	}
	const retryHistory = usableMessages.filter((_, index) => index !== matchingQuestionIndex);

	return retryHistory.slice(-8).map(toConversationMessage);
}

export function migrateLegacyAskMessages(value: unknown): AskChatSession | null {
	if (!Array.isArray(value) || value.length === 0 || !value.every(isAskChatMessage)) {
		return null;
	}

	const firstMessage = value[0];
	const lastMessage = value[value.length - 1];
	if (firstMessage === undefined || lastMessage === undefined) return null;

	const firstUserMessage = value.find((message) => message.role === "user") ?? firstMessage;
	return {
		id: createAskChatId("session"),
		title: deriveAskSessionTitle(firstUserMessage.content),
		createdAt: firstMessage.timestamp,
		updatedAt: lastMessage.timestamp,
		messages: value,
	};
}

export function consumeLegacyAskMessages(
	storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
	legacyKey: string,
	destinationKey: string,
): AskChatSession | null {
	try {
		const storedValue = storage.getItem(legacyKey);
		if (!storedValue) return null;
		const migrated = migrateLegacyAskMessages(JSON.parse(storedValue) as unknown);
		if (!migrated) return null;

		const destinationValue = JSON.stringify([migrated]);
		storage.setItem(destinationKey, destinationValue);
		if (storage.getItem(destinationKey) !== destinationValue) return null;
		storage.removeItem(legacyKey);
		return migrated;
	} catch {
		return null;
	}
}

function isAskChatSession(value: unknown): value is AskChatSession {
	if (typeof value !== "object" || value === null) return false;
	const candidate = value as Record<string, unknown>;
	return (
		typeof candidate.id === "string" &&
		typeof candidate.title === "string" &&
		typeof candidate.createdAt === "string" &&
		typeof candidate.updatedAt === "string" &&
		Array.isArray(candidate.messages) &&
		candidate.messages.every(isAskChatMessage)
	);
}

function isAskCitation(value: unknown): value is AskCitation {
	if (typeof value !== "object" || value === null) return false;
	const candidate = value as Record<string, unknown>;
	return (
		typeof candidate.text === "string" &&
		typeof candidate.documentId === "string" &&
		isOptionalString(candidate.sourceUrl)
	);
}

function isOptionalString(value: unknown): boolean {
	return value === undefined || typeof value === "string";
}

function isOptionalBoolean(value: unknown): boolean {
	return value === undefined || typeof value === "boolean";
}

function isOptionalStringArray(value: unknown): boolean {
	return (
		value === undefined || (Array.isArray(value) && value.every((item) => typeof item === "string"))
	);
}

function isOptionalConfidence(value: unknown): boolean {
	return (
		value === undefined ||
		(typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1)
	);
}

function toConversationMessage(message: AskChatMessage): AskConversationMessage {
	return {
		role: message.role,
		content: message.content,
	};
}
