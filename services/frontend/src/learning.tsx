import { useState } from "react";
import { trpc } from "./lib/trpc";
import {
	url,
	Action,
	Filter,
	Page,
	Section,
	State,
	atlasHref,
	date,
	docHref,
	params,
	useActions,
} from "./ui";
export function Note({
	reference,
	title,
	project = false,
}: { reference: string; title: string; project?: boolean }) {
	const [body, set] = useState("");
	const [applied, apply] = useState(false);
	const write = trpc.notebook.write.useMutation(useActions());
	const list = trpc.notebook.list.useQuery({
		reference,
		kind: applied ? "application" : "note",
		limit: 10,
		offset: 0,
	});
	return (
		<section className="panel">
			<h3>Personal notes</h3>
			<textarea
				placeholder="What did you learn?"
				aria-label="Personal note"
				value={body}
				onChange={(e) => set(e.target.value)}
			/>
			<div className="row">
				{project && (
					<label className="row">
						<input type="checkbox" checked={applied} onChange={(e) => apply(e.target.checked)} />
						Applied in practice
					</label>
				)}
				<Action
					primary
					disabled={!body.trim()}
					run={async () => {
						await write.mutateAsync({
							reference,
							title: title.slice(0, 500),
							body,
							kind: applied ? "application" : "note",
						});
						set("");
					}}
				>
					Save note
				</Action>
			</div>
			{list.data?.map((n) => (
				<div key={n.id}>
					<small>{date(n.createdAt)}</small>
					<p>{n.body}</p>
				</div>
			))}
		</section>
	);
}
function Recall() {
	const cards = trpc.notebook.deck.useQuery();
	const logs = trpc.notebook.list.useQuery({ kind: "recall", limit: 30, offset: 0 });
	const rate = trpc.notebook.rate.useMutation(useActions());
	const [reveal, set] = useState(false);
	const card = cards.data?.[0];
	return (
		<Page title="Recall" description="Practice supported claims. Difficult cards return sooner.">
			<State
				query={cards}
				empty={
					!card &&
					"Nothing due right now. Cards come from supported or reviewed claims with evidence."
				}
			>
				{card && (
					<section className="panel stack">
						<div className="eyebrow">
							{card.focused
								? "Project match"
								: card.highValue
									? "High-value topic"
									: "From your library"}{" "}
							· {card.title}
						</div>
						<h2>{card.prompt}</h2>
						{reveal ? (
							<>
								<p className="prose">{card.statement}</p>
								<blockquote>{card.excerpt}</blockquote>
								<a className="more" href={docHref(card.documentId)}>
									Open source
								</a>
								<div className="row">
									{(["again", "hard", "good", "easy"] as const).map((rating) => (
										<Action
											disabled={rate.isLoading}
											key={rating}
											run={async () => {
												await rate.mutateAsync({ rating, claimId: card.id });
												set(false);
												await cards.refetch();
											}}
										>
											{rating}
										</Action>
									))}
								</div>
							</>
						) : (
							<button type="button" className="primary" onClick={() => set(true)}>
								Reveal answer
							</button>
						)}
					</section>
				)}
			</State>
			<section>
				<Section title="Review history" />
				{logs.data?.map((r) => (
					<div key={r.id} className="listrow">
						<span className="tag">{r.body}</span>
						<div>
							{r.title}
							<p>
								{date(r.createdAt)} · Next review {new Date(String(r.detail.due)).toLocaleString()}
							</p>
						</div>
					</div>
				))}
			</section>
		</Page>
	);
}
function Project({ id, title, body }: { id: string; title: string; body: string }) {
	const terms = body
		.split(/[,;\n]/)
		.map((s) => s.trim())
		.filter(Boolean);
	const [term, set] = useState(terms[0] ?? title);
	const matches = trpc.synthesis.topicPages.useQuery({
		search: term.slice(0, 180),
		limit: 10,
		offset: 0,
	});
	return (
		<div className="stack">
			<h2>{title}</h2>
			<div className="tabs">
				{terms.map((t) => (
					<button type="button" key={t} aria-pressed={term === t} onClick={() => set(t)}>
						{t}
					</button>
				))}
			</div>
			<a
				className="btn primary"
				href={url("/ask", {
					mode: "research",
					q: `How can I apply ${term} to ${title}? Compare approaches, cite evidence, and suggest a practical next step.`,
				})}
			>
				Research this project
			</a>
			<State
				query={matches}
				empty={!matches.data?.items.length && "No matching topics yet. Try searching all passages."}
			>
				{matches.data?.items.map(({ page }) => (
					<a key={page.id} className="panel" href={atlasHref(page.id)}>
						<h3>{page.title}</h3>
						<p>{page.summary}</p>
					</a>
				))}
			</State>
			<a className="more" href={url("/search", { q: term })}>
				Search all passages →
			</a>
			<Note reference={id} title={title} project />
		</div>
	);
}
function Journal({ projects }: { projects: boolean }) {
	const [q, setQ] = useState("");
	const [title, setTitle] = useState("");
	const [body, setBody] = useState("");
	const [kind, kindSet] = useState<"note" | "application">("note");
	const list = trpc.notebook.list.useQuery({
		kind: projects ? "project" : kind,
		search: q,
		limit: 100,
		offset: 0,
	});
	const write = trpc.notebook.write.useMutation(useActions());
	const remove = trpc.notebook.remove.useMutation(useActions());
	const active = list.data?.find((n) => n.id === params().get("id")) ?? list.data?.[0];
	return (
		<Page
			title={projects ? "Projects" : "Notebook"}
			description={
				projects
					? "Connect a current goal to your library and prioritize related recall cards."
					: "Your own conclusions, kept separate from source evidence."
			}
		>
			<div className="columns">
				<section className="stack">
					{!projects && (
						<div className="tabs">
							<button type="button" aria-pressed={kind === "note"} onClick={() => kindSet("note")}>
								Notes
							</button>
							<button
								type="button"
								aria-pressed={kind === "application"}
								onClick={() => kindSet("application")}
							>
								Applied in practice
							</button>
						</div>
					)}
					<Filter onChange={setQ} />
					<State query={list} empty={!list.data?.length && "No entries here yet."}>
						{list.data?.map((n) => (
							<div key={n.id} className="panel">
								<small>{date(n.createdAt)}</small>
								<h3>
									{projects ? <a href={url("/projects", { id: n.id })}>{n.title}</a> : n.title}
								</h3>
								<div className="prose">{n.body}</div>
								<div className="row">
									{projects && (
										<a className="more" href={url("/projects", { id: n.id })}>
											Open project →
										</a>
									)}
									<Action confirm="Remove this entry?" run={() => remove.mutateAsync({ id: n.id })}>
										Delete
									</Action>
								</div>
							</div>
						))}
					</State>
				</section>
				<section className="stack">
					<div className="panel">
						<h3>{projects ? "Add a project" : "New entry"}</h3>
						<input
							aria-label="Title"
							placeholder="Title"
							maxLength={240}
							value={title}
							onChange={(e) => setTitle(e.target.value)}
						/>
						<textarea
							aria-label="Details"
							value={body}
							onChange={(e) => setBody(e.target.value)}
							placeholder={projects ? "Topics, separated by commas" : "Your thoughts…"}
						/>
						<Action
							primary
							disabled={!(title.trim() && body.trim())}
							run={async () => {
								await write.mutateAsync({
									kind: projects ? "project" : kind,
									reference: crypto.randomUUID(),
									title,
									body,
								});
								setTitle("");
								setBody("");
							}}
						>
							Save
						</Action>
					</div>
					{projects && active && <Project key={active.id} {...active} />}
				</section>
			</div>
		</Page>
	);
}
export default function Learning() {
	return location.pathname === "/recall" ? (
		<Recall />
	) : (
		<Journal projects={location.pathname === "/projects"} />
	);
}
