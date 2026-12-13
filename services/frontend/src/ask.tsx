import { MessagesSquare, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { parseAskChatSessions } from "./components/ask/ask-chat-model";
import { Note } from "./learning";
import { trpc } from "./lib/trpc";
import {
	url,
	Action,
	AskBox,
	Filter,
	Page,
	Pager,
	Section,
	State,
	date,
	docHref,
	params,
	useActions,
} from "./ui";
const modes = ["quick", "research", "compare", "explore"] as const;
const names = {
	quick: "Quick answer",
	research: "Deep research",
	compare: "Compare",
	explore: "Explore",
};
const hints = {
	quick: "Find a direct answer in matching passages.",
	research: "Plan a multi-step search across your documents, media and graph.",
	compare: "Compare sources and highlight where they disagree.",
	explore: "Follow connections and surface new questions.",
};
type Mode = (typeof modes)[number];
type Passage = {
	documentId: string;
	text: string;
	title?: string;
	section?: string;
	pageNumber?: number;
	startSec?: number;
	charStart?: number;
};
type Turn = { title: string; body: string; detail: Record<string, unknown> };
function passage(value: unknown): value is Passage {
	return (
		!!value &&
		typeof value === "object" &&
		"text" in value &&
		typeof value.text === "string" &&
		"documentId" in value &&
		typeof value.documentId === "string"
	);
}
function Message({ turn }: { turn: Turn }) {
	const refs = turn.detail.citations;
	return (
		<article className="stack tight">
			<h2>{turn.title}</h2>
			<p className="prose">{turn.body}</p>
			{Array.isArray(refs) && refs.length > 0 && (
				<details open>
					<summary>
						{refs.length} verified {refs.length === 1 ? "excerpt" : "excerpts"} ·{" "}
						{Math.round(Number(turn.detail.confidence ?? 0) * 100)}% citation coverage
					</summary>
					<div className="stack tight">
						{refs.filter(passage).map((c, i) => (
							<blockquote key={c.documentId + c.text}>
								<a href={url(docHref(c.documentId), { quote: c.text.slice(0, 300) })}>
									[{i + 1}] {c.title || c.documentId}
								</a>{" "}
								{c.pageNumber != null && `· p. ${c.pageNumber}`}{" "}
								{c.startSec != null &&
									`· ${Math.floor(c.startSec / 60)}:${String(Math.floor(c.startSec % 60)).padStart(2, "0")}`}{" "}
								{c.section} {c.charStart != null && `· character ${c.charStart}`}
								<p>{c.text}</p>
							</blockquote>
						))}
					</div>
				</details>
			)}
			{Array.isArray(turn.detail.relatedConcepts) && (
				<div className="row">
					{turn.detail.relatedConcepts.map(String).map((name) => (
						<a href={url("/search", { q: name })} className="tag" key={name}>
							{name}
						</a>
					))}
				</div>
			)}
		</article>
	);
}
function localSessions() {
	try {
		return parseAskChatSessions(JSON.parse(localStorage.getItem("ask-chat-sessions-v1") ?? "[]"));
	} catch {
		return [];
	}
}
export default function Ask() {
	const query = params();
	const [mode, setMode] = useState<Mode>(modes.find((m) => m === query.get("mode")) ?? "quick");
	const [thread] = useState(() => query.get("thread") || crypto.randomUUID());
	const mounted = useRef(true);
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);
	const [fresh] = useState(() => crypto.randomUUID());
	const [offset, move] = useState(0);
	const [search, setSearch] = useState("");
	const [seed, setSeed] = useState(query.get("q") ?? "");
	const [legacy] = useState(localSessions);
	const [pending, setPending] = useState("");
	const [unsaved, setUnsaved] = useState<Turn[]>([]);
	const history = trpc.notebook.list.useQuery({ kind: "turn", search, limit: 40, offset });
	const threadQuery = trpc.notebook.list.useQuery(
		{ kind: "turn", reference: thread, limit: 100, offset: 0 },
		{ enabled: !!query.get("thread") || !!pending },
	);
	const turns: Turn[] = [...(threadQuery.data ?? [])].reverse();
	turns.push(...unsaved);
	const utils = trpc.useUtils();
	const ask = trpc.query.ask.useMutation();
	const del = trpc.notebook.remove.useMutation(useActions());
	const docs = sourceScope(query, turns);
	const submitted = useRef(false);
	async function send(question: string) {
		if (pending) return;
		setPending(question);
		try {
			const result = await ask.mutateAsync({
				question,
				mode,
				threadId: thread,
				graphDepth: 2,
				expandGraph: mode !== "quick",
				multimodal: mode !== "quick",
				maxContextChunks: mode === "research" ? 18 : 10,
				conversationHistory: turns.slice(-5).flatMap((t) => [
					{ role: "user" as const, content: t.title },
					{ role: "assistant" as const, content: t.body },
				]),
				...(docs.length && { contextDocumentIds: docs }),
			});
			if (!result.synced)
				setUnsaved((current) => [
					...current,
					{ title: question, body: result.answer, detail: { ...result, contextDocumentIds: docs } },
				]);
			else {
				if (
					mounted.current &&
					location.pathname === "/ask" &&
					(!params().get("thread") || params().get("thread") === thread)
				) {
					window.history.replaceState(null, "", url("/ask", { thread, mode }));
				}
				await Promise.all([
					threadQuery.refetch(),
					utils.notebook.list.invalidate({ kind: "turn" }),
				]);
			}
			setSeed("");
		} catch {
			setSeed(question);
		} finally {
			setPending("");
		}
	}
	const initialSend = useRef(send);
	useEffect(() => {
		if (historyState() && seed && !submitted.current) {
			submitted.current = true;
			window.history.replaceState(null, "", location.pathname);
			void initialSend.current(seed);
		}
	}, [seed]);
	return (
		<Page
			title="Ask my brain"
			description="Follow an idea back to the passages that support it."
			action={
				<a className="btn" href={url("/ask", { thread: fresh })}>
					<Plus />
					New conversation
				</a>
			}
		>
			<div className="columns">
				<section className="stack">
					{docs.length > 0 && <p className="tag">Focused on {docs.length} sources</p>}
					{query.has("thread") && <State query={threadQuery}>{null}</State>}
					{turns.map((turn, i) => (
						<Message turn={turn} key={turn.title + String(i)} />
					))}
					{unsaved.length > 0 && (
						<p className="notice">Sync unavailable. Unsaved turns will disappear when you leave.</p>
					)}
					{ask.data?.omitted ? (
						<p className="notice">Removed {ask.data.omitted} unverified lines.</p>
					) : null}
					{ask.data?.modalityFailures.length ? (
						<p className="notice">Some media searches failed. Results are partial.</p>
					) : null}
					{ask.data?.followUpQuestions.map((q) => (
						<button type="button" key={q} disabled={!!pending} onClick={() => send(q)}>
							{q}
						</button>
					))}
					{pending && (
						<output className="panel">
							<strong>{pending}</strong>Reading your sources…
						</output>
					)}
					{ask.error && (
						<p role="alert" className="notice">
							{ask.error.message}
						</p>
					)}
					<div className="panel">
						<div className="tabs">
							{modes.map((m) => (
								<button type="button" key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
									{names[m]}
								</button>
							))}
						</div>
						<p>{hints[mode]}</p>
						<AskBox
							key={seed + String(ask.isError)}
							initial={seed}
							busy={!!pending}
							submit={send}
						/>
					</div>
					{turns.length > 0 && (
						<Note reference={thread} title={turns[0]?.title.slice(0, 240) ?? "Conversation"} />
					)}
				</section>
				<section>
					<Section title="History" />
					<Filter
						onChange={(value) => {
							setSearch(value);
							move(0);
						}}
						placeholder="Find a conversation"
					/>
					<State
						query={history}
						empty={!history.data?.length && "Questions you ask will appear here."}
					>
						{history.data?.map((t) => (
							<div key={t.id} className="listrow">
								<MessagesSquare />
								<a href={url("/ask", { thread: t.reference, mode: String(t.detail.mode) })}>
									{t.title}
									<p>{date(t.createdAt)}</p>
								</a>
								<Action
									confirm="Delete this question and its answer?"
									run={() => del.mutateAsync({ id: t.id })}
								>
									×
								</Action>
							</div>
						))}
					</State>
					<Pager offset={offset} size={40} more={history.data?.length === 40} set={move} />
					{legacy.length > 0 && (
						<details>
							<summary>Previous chats on this device</summary>
							{legacy.map((s) => (
								<details key={s.id}>
									<summary>{s.title}</summary>
									{s.messages.map((m) => (
										<p key={m.id}>{m.content}</p>
									))}
								</details>
							))}
						</details>
					)}
				</section>
			</div>
		</Page>
	);
}
function historyState() {
	return window.history.state?.ask === true;
}

function sourceScope(query: URLSearchParams, turns: Turn[]) {
	const last = turns.at(-1)?.detail.contextDocumentIds;
	return query.getAll("source").length
		? query.getAll("source")
		: Array.isArray(last)
			? last.filter((x): x is string => typeof x === "string")
			: [];
}
