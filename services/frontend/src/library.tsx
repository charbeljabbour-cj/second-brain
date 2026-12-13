import { ArrowUpRight, FileText, Plus } from "lucide-react";
import { useState } from "react";
import { Note } from "./learning";
import { trpc } from "./lib/trpc";
import {
	url,
	Action,
	Filter,
	Page,
	Pager,
	Section,
	State,
	atlasHref,
	date,
	docHref,
	label,
	params,
	useActions,
} from "./ui";
const origins = [
	"reader",
	"readwise",
	"upload",
	"url",
	"podcast",
	"video",
	"book_highlights",
	"chatgpt_to_readwise",
	"future_connector",
	"unknown",
] as const;
const coverage = [
	"complete",
	"partial",
	"transcript_only",
	"metadata_only",
	"missing_source",
	"unknown",
] as const;
const categories = [
	"article",
	"email",
	"rss",
	"highlight",
	"note",
	"pdf",
	"epub",
	"tweet",
	"video",
	"podcast",
] as const;
const stages = ["all", "queued", "processing", "completed", "failed"] as const;
export default function Library() {
	const id = location.pathname.split("/")[2];
	const [origin, setOrigin] = useState<(typeof origins)[number]>();
	const [quality, setQuality] = useState<(typeof coverage)[number]>();
	const [category, setCategory] = useState<(typeof categories)[number]>();
	const [search, set] = useState("");
	const [stage, select] = useState<(typeof stages)[number]>(
		params().has("failed") ? "failed" : "all",
	);
	const [offset, move] = useState(0);
	const list = trpc.documents.list.useQuery(
		{
			limit: 25,
			offset,
			search,
			sourceOrigin: origin,
			sourceCompleteness: quality,
			category,
			...(stage !== "all" && { processingStatus: stage }),
		},
		{ enabled: !id },
	);
	if (id) return <Document id={decodeURIComponent(id)} />;
	return (
		<Page
			title="Library"
			description="Your original sources, their coverage and processing status."
			action={
				<a href="/ingest" className="btn">
					<Plus />
					Add source
				</a>
			}
		>
			<Filter
				placeholder="Find by title, author or summary"
				onChange={(q) => {
					set(q);
					move(0);
				}}
			/>
			<div className="row">
				<select
					aria-label="Source origin"
					value={origin ?? ""}
					onChange={(e) => {
						setOrigin(origins.find((v) => v === e.target.value));
						move(0);
					}}
				>
					<option value="">All origins</option>
					{origins.map((v) => (
						<option key={v} value={v}>
							{label(v)}
						</option>
					))}
				</select>
				<select
					aria-label="Source coverage"
					value={quality ?? ""}
					onChange={(e) => {
						setQuality(coverage.find((v) => v === e.target.value));
						move(0);
					}}
				>
					<option value="">All coverage</option>
					{coverage.map((v) => (
						<option key={v} value={v}>
							{label(v)}
						</option>
					))}
				</select>
				<select
					aria-label="Category"
					value={category ?? ""}
					onChange={(e) => {
						setCategory(categories.find((v) => v === e.target.value));
						move(0);
					}}
				>
					<option value="">All categories</option>
					{categories.map((v) => (
						<option key={v} value={v}>
							{label(v)}
						</option>
					))}
				</select>
			</div>
			<div className="tabs">
				{stages.map((t) => (
					<button
						type="button"
						key={t}
						aria-pressed={stage === t}
						onClick={() => {
							select(t);
							move(0);
						}}
					>
						{t}
					</button>
				))}
				<small>{list.data?.total ?? "…"} sources</small>
			</div>
			<State query={list} empty={!list.data?.items.length && "No sources here yet."}>
				<div>
					{list.data?.items.map((d) => (
						<a key={d.id} className="listrow" href={docHref(d.id)}>
							<span className="tile">
								<FileText />
							</span>
							<div>
								<strong>{d.title}</strong>
								<p>
									{d.author ?? d.siteName ?? d.category} · {date(d.createdAt)} ·{" "}
									{label(d.sourceProfile?.completeness ?? "unknown")}
								</p>
							</div>
							<small>{d.processingStatus}</small>
						</a>
					))}
				</div>
			</State>
			<Pager size={25} offset={offset} more={!!list.data?.hasMore} set={move} />
		</Page>
	);
}
function Document({ id }: { id: string }) {
	const source = trpc.knowledgeAtlas.sourcePage.useQuery({ documentId: id });
	const [offset, set] = useState<string>();
	const highlights = trpc.documents.highlights.useQuery({ id, limit: 30, offset });
	const retry = trpc.ingest.reconcileDocuments.useMutation(useActions());
	const extract = trpc.synthesis.extractForDocument.useMutation(useActions());
	const insights = trpc.synthesis.extractInsightsForDocument.useMutation(useActions());
	const index = trpc.index.enqueueDocuments.useMutation(useActions());
	const page = source.data;
	if (!page)
		return (
			<State query={source} empty="Source unavailable.">
				{null}
			</State>
		);
	const doc = page.document;
	const text = doc.content ?? doc.summary ?? "";
	const quote = params().get("quote") ?? "";
	const pos = quote ? text.indexOf(quote) : -1;
	return (
		<Page
			title={doc.title}
			description={[doc.author, doc.siteName, label(doc.category), date(doc.createdAt)]
				.filter(Boolean)
				.join(" · ")}
		>
			<div className="row">
				<a href={url("/ask", { source: id, mode: "research" })} className="btn primary">
					Ask this source
				</a>
				{/^https?:\/\//i.test(doc.url) && (
					<a className="btn" href={doc.url} target="_blank" rel="noreferrer">
						Original <ArrowUpRight />
					</a>
				)}
				<a className="btn" href={url("/graph", { id })}>
					Connections
				</a>
			</div>
			<div className="columns">
				<article className="stack">
					{quote && (
						<blockquote>
							{pos >= 0 ? (
								<>
									{text.slice(Math.max(0, pos - 100), pos)}
									<mark>{quote}</mark>
									{text.slice(pos + quote.length, pos + quote.length + 130)}
								</>
							) : (
								<>
									{" "}
									<small>Linked excerpt · no exact match in the current source text</small>
									<p>{quote}</p>
								</>
							)}
						</blockquote>
					)}
					{doc.summary && doc.content && <p className="prose">{doc.summary}</p>}
					{page.claims.map(({ claim, evidence }) => (
						<details key={claim.id}>
							<summary>{claim.statement}</summary>
							<span className="tag">{claim.trustState}</span>
							{evidence.map((e) => (
								<blockquote key={e.id}>{e.excerpt}</blockquote>
							))}
						</details>
					))}
					<section>
						<Section title="Highlights" />
						<State
							query={highlights}
							empty={!highlights.data?.items.length && "No indexed highlights."}
						>
							{highlights.data?.items.map((h) => (
								<blockquote key={h.id}>{h.text}</blockquote>
							))}
						</State>
						<div className="row">
							{offset && (
								<button type="button" onClick={() => set(undefined)}>
									First
								</button>
							)}
							{highlights.data?.nextOffset && (
								<button type="button" onClick={() => set(highlights.data?.nextOffset ?? undefined)}>
									Next highlights
								</button>
							)}
						</div>
					</section>
					{text && (
						<details open={!page.claims.length}>
							<summary>Source text</summary>
							<div className="prose">{text}</div>
						</details>
					)}
				</article>
				<div className="stack">
					<Note reference={id} title={doc.title} />
					<section className="panel">
						<h3>Source coverage</h3>
						<span>
							{label(page.sourceProfile?.completeness ?? "unknown")} · {doc.processingStatus}
						</span>
						{doc.processingError && <p>{doc.processingError}</p>}
						{page.gaps.map((g) => (
							<a href="/gap-queue" key={g.id}>
								{label(g.gapType)} · {g.status}
							</a>
						))}
						{doc.processingStatus === "failed" && (
							<Action run={() => retry.mutateAsync({ documentIds: [id] })}>Retry processing</Action>
						)}
						<div className="row">
							<Action run={() => extract.mutateAsync({ documentId: id })}>Extract claims</Action>
							<Action run={() => insights.mutateAsync({ documentId: id })}>Extract insights</Action>
						</div>
						<Action run={() => index.mutateAsync({ documentIds: [id], scope: "raw", force: true })}>
							Reindex source
						</Action>
					</section>
					{page.relatedTopicPages.map(({ page: p }) => (
						<a className="panel" key={p.id} href={atlasHref(p.id)}>
							{p.title}
						</a>
					))}
				</div>
			</div>
		</Page>
	);
}
