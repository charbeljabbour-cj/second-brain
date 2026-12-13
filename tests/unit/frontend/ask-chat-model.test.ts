import { describe, expect, test } from "bun:test";
import { ASK_QUESTION_MAX_LENGTH } from "@my-second-brain/shared/contracts/query";
import {
	type AskChatMessage,
	appendAskMessage,
	buildAskConversationHistory,
	consumeLegacyAskMessages,
	createAskSession,
	deriveAskSessionTitle,
	migrateLegacyAskMessages,
	normalizeAskQuestion,
	parseAskChatSessions,
	parseAskRequestPreferences,
	parseAskSidebarCollapsed,
} from "../../../services/frontend/src/components/ask/ask-chat-model.ts";

const firstMessage: AskChatMessage = {
	id: "message-1",
	role: "user",
	content: "How do my notes connect product strategy to customer research?",
	timestamp: "2026-07-30T10:00:00.000Z",
};

describe("Ask chat model", () => {
	test("derives concise conversation titles from the first question", () => {
		expect(deriveAskSessionTitle("  A short   question  ")).toBe("A short question");
		expect(deriveAskSessionTitle("x".repeat(60))).toBe(`${"x".repeat(51)}…`);
		expect(deriveAskSessionTitle("   ")).toBe("New conversation");
	});

	test("creates a session and moves updated conversations to the top", () => {
		const older = createAskSession(firstMessage, "session-older");
		const newer = createAskSession(
			{
				...firstMessage,
				id: "message-2",
				content: "A newer conversation",
				timestamp: "2026-07-30T11:00:00.000Z",
			},
			"session-newer",
		);
		const answer: AskChatMessage = {
			id: "message-3",
			role: "assistant",
			content: "They connect through evidence-backed feedback loops.",
			timestamp: "2026-07-30T12:00:00.000Z",
		};

		const updated = appendAskMessage([newer, older], older.id, answer);

		expect(updated.map((session) => session.id)).toEqual(["session-older", "session-newer"]);
		expect(updated[0]?.messages).toEqual([firstMessage, answer]);
		expect(updated[0]?.updatedAt).toBe(answer.timestamp);
	});

	test("migrates valid legacy history and rejects malformed storage", () => {
		const assistantMessage: AskChatMessage = {
			id: "message-2",
			role: "assistant",
			content: "Here is what I found.",
			timestamp: "2026-07-30T10:01:00.000Z",
		};

		const migrated = migrateLegacyAskMessages([firstMessage, assistantMessage]);

		expect(migrated?.title).toBe(deriveAskSessionTitle(firstMessage.content));
		expect(migrated?.messages).toEqual([firstMessage, assistantMessage]);
		expect(migrated?.createdAt).toBe(firstMessage.timestamp);
		expect(migrated?.updatedAt).toBe(assistantMessage.timestamp);
		expect(migrateLegacyAskMessages([])).toBeNull();
		expect(migrateLegacyAskMessages([{ role: "user" }])).toBeNull();
	});

	test("consumes legacy storage exactly once after a successful migration", () => {
		const values = new Map([["ask-conversation", JSON.stringify([firstMessage])]]);
		const storage = {
			getItem: (key: string) => values.get(key) ?? null,
			setItem: (key: string, value: string) => values.set(key, value),
			removeItem: (key: string) => values.delete(key),
		};

		expect(
			consumeLegacyAskMessages(storage, "ask-conversation", "ask-chat-sessions-v1")?.messages,
		).toEqual([firstMessage]);
		expect(values.has("ask-conversation")).toBe(false);
		expect(
			parseAskChatSessions(JSON.parse(values.get("ask-chat-sessions-v1") ?? "null")),
		).toHaveLength(1);
		expect(
			consumeLegacyAskMessages(storage, "ask-conversation", "ask-chat-sessions-v1"),
		).toBeNull();
	});

	test("keeps legacy history when durable migration storage fails", () => {
		const legacyValue = JSON.stringify([firstMessage]);
		const storage = {
			getItem: (key: string) => (key === "ask-conversation" ? legacyValue : null),
			setItem: () => {
				throw new Error("Storage disabled");
			},
			removeItem: () => {
				throw new Error("Legacy data must be retained");
			},
		};

		expect(
			consumeLegacyAskMessages(storage, "ask-conversation", "ask-chat-sessions-v1"),
		).toBeNull();
		expect(storage.getItem("ask-conversation")).toBe(legacyValue);
	});

	test("discards malformed persisted sessions at the storage boundary", () => {
		const validSession = createAskSession(firstMessage, "session-valid");
		const malformedSession = {
			...validSession,
			id: "session-malformed",
			messages: [{ ...firstMessage, citations: [{ text: "Missing document ID" }] }],
		};

		expect(parseAskChatSessions(null)).toEqual([]);
		expect(parseAskChatSessions({ sessions: [validSession] })).toEqual([]);
		expect(parseAskChatSessions([validSession, malformedSession])).toEqual([validSession]);
	});

	test("builds clean retry context without transport errors or a duplicate question", () => {
		const transportError: AskChatMessage = {
			id: "message-error",
			role: "assistant",
			content: "The service is unavailable.",
			timestamp: "2026-07-30T10:01:00.000Z",
			error: true,
			retryQuestion: firstMessage.content,
		};

		expect(
			buildAskConversationHistory([firstMessage, transportError], firstMessage.content),
		).toEqual([]);
		expect(buildAskConversationHistory([firstMessage, transportError])).toEqual([
			{ role: "user", content: firstMessage.content },
		]);
	});

	test("matches the API question-length boundary", () => {
		expect(ASK_QUESTION_MAX_LENGTH).toBe(2000);
		expect(normalizeAskQuestion(`  ${"x".repeat(ASK_QUESTION_MAX_LENGTH)}  `)).toBe(
			"x".repeat(ASK_QUESTION_MAX_LENGTH),
		);
		expect(normalizeAskQuestion("x".repeat(ASK_QUESTION_MAX_LENGTH + 1))).toBeNull();
	});

	test("falls back safely for malformed persisted UI preferences", () => {
		expect(parseAskRequestPreferences(null)).toEqual({ expandGraph: true });
		expect(parseAskRequestPreferences({ expandGraph: "yes" })).toEqual({ expandGraph: true });
		expect(parseAskRequestPreferences({ expandGraph: false })).toEqual({ expandGraph: false });
		expect(parseAskSidebarCollapsed(null)).toBe(false);
		expect(parseAskSidebarCollapsed(true)).toBe(true);
	});
});
