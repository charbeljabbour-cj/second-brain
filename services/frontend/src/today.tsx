import {
	ArrowRight,
	BookOpen,
	BrainCircuit,
	Feather,
	Files,
	Lightbulb,
	Network,
	Plus,
	Sprout,
} from "lucide-react";
import { trpc } from "./lib/trpc";
import { formatRelativeTime as ago } from "./lib/utils";
import { url, AskBox, Section, State, atlasHref, docHref, go, label } from "./ui";

export default function Today({ name }: { name: string }) {
	const now = new Date();
	const greeting =
		now.getHours() < 12 ? "Good morning" : now.getHours() < 18 ? "Good afternoon" : "Good evening";
	const topics = trpc.synthesis.topicPages.useQuery({ limit: 25, offset: 0 });
	const insights = trpc.synthesis.insights.useQuery({
		limit: 4,
		offset: 0,
		insightType: "tension",
	});

	const recent = trpc.documents.list.useQuery({ limit: 5, offset: 0 });
	const reading = trpc.notebook.list.useQuery({ kind: "reading", limit: 5, offset: 0 });
	const projects = trpc.notebook.list.useQuery({ kind: "project", limit: 4, offset: 0 });
	const failures = trpc.documents.list.useQuery({
		processingStatus: "failed",
		limit: 1,
		offset: 0,
	});
	const interests = (projects.data ?? [])
		.flatMap((p) => p.body.toLowerCase().split(/[,;\n]/))
		.map((term) => term.trim())
		.filter(Boolean);
	const pages = (topics.data?.items ?? [])
		.map((item) => ({
			...item,
			match: interests.find((term) =>
				`${item.page.title} ${item.page.summary}`.toLowerCase().includes(term),
			),
		}))
		.sort((a, b) => Number(!!b.match) - Number(!!a.match));

	const connections = pages.flatMap(({ page }) =>
		page.structuredContent.relatedTopics
			.slice(0, 1)
			.map((t) => ({ source: page.title, target: t })),
	);
	return (
		<div className="stack today">
			<div className="hero">
				<div className="eyebrow">
					<span className="sun" />
					{now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
				</div>
				<h1>
					{greeting}
					{name ? `, ${name}` : ""}.
				</h1>
				<AskBox submit={(q) => go(url("/ask", { q }), { ask: true })} />
			</div>
			<div className="columns">
				<div className="stack">
					<section>
						<Section title="Daily briefing" href="/atlas" />
						<State query={topics}>
							<div className="briefs">
								{pages.length
									? pages.slice(0, 3).map(({ page, topic, match }, i) => (
											<a className="brief" key={page.id} href={atlasHref(page.id)}>
												<img alt="" src={`/cover${[2, 0, 1][i]}.webp`} />
												<div>
													<div className="eyebrow">
														{match
															? "Project match"
															: page.version > 1
																? "Updated topic"
																: topic.isHighValue
																	? "High value"
																	: "New synthesis"}{" "}
														· {ago(page.generatedAt)}
													</div>
													<h3>{page.title}</h3>
													<p className="clamp">{page.summary}</p>
												</div>
												<ArrowRight />
											</a>
										))
									: [
											[
												"Bring in your first source",
												"Sync Readwise, add a URL or upload a file.",
												"/ingest",
											],
											[
												"Explore the Atlas",
												"Read summaries and inspect the passages behind them.",
												"/atlas",
											],
											[
												"Start a project",
												"Tell your library which questions matter to you.",
												"/projects",
											],
										].map(([title, body, path], i) => (
											<a key={String(path)} href={String(path)} className="brief">
												<img src={`/cover${[2, 0, 1][i]}.webp`} alt="" />
												<div>
													<h3>{String(title)}</h3>
													<p>{String(body)}</p>
												</div>
												<ArrowRight />
											</a>
										))}
							</div>
						</State>
					</section>
					<section>
						<Section title="Recently added" href="/documents" />
						<State
							query={recent}
							empty={!recent.data?.items.length && "New sources will appear here."}
						>
							{recent.data?.items.map((doc) => (
								<a key={doc.id} className="listrow" href={docHref(doc.id)}>
									<span className="tile">
										<Files />
									</span>
									<div>
										<strong>{doc.title}</strong>
										<p>
											{label(doc.category)} · {doc.author ?? doc.siteName ?? doc.modality}
										</p>
									</div>
									<small>{ago(doc.createdAt)}</small>
								</a>
							))}
						</State>
					</section>
					{insights.data?.items.length ? (
						<section>
							<Section title="Different perspectives" href="/synthesis" />
							{insights.data.items.map(({ insight }) => (
								<a className="listrow" key={insight.id} href={docHref(insight.documentId)}>
									<Lightbulb />
									{insight.text}
								</a>
							))}
						</section>
					) : null}
				</div>
				<div className="stack">
					<RecallPanel />
					{reading.data?.length ? (
						<section>
							<Section title="Continue reading" />
							{[...new Map(reading.data.map((item) => [item.reference, item])).values()]
								.slice(0, 3)
								.map((item) => (
									<a className="listrow" key={item.id} href={atlasHref(item.reference)}>
										<BookOpen />
										{item.title}
									</a>
								))}
						</section>
					) : null}
					<section>
						<Section title="Connections" href="/graph" />
						{connections.length ? (
							connections.slice(0, 3).map((c) => (
								<a
									className="connection"
									key={c.source + c.target}
									href={url("/ask", {
										q: `How are ${c.source} and ${c.target} connected?`,
										mode: "explore",
									})}
								>
									<Network />
									<span>
										{c.source} <em>↔</em> {c.target}
									</span>
								</a>
							))
						) : (
							<p className="empty">Related topics will appear as your library grows.</p>
						)}
					</section>
					<section>
						<Section title="Projects" href="/projects" />
						{projects.data?.map((p) => (
							<a key={p.id} href={url("/projects", { id: p.id })} className="listrow">
								<Sprout />
								{p.title}
							</a>
						))}
						<a className="more" href="/projects">
							<Plus /> Add a project
						</a>
					</section>
					{pages[0] && (
						<section className="panel">
							<Feather />
							<h3>Write about {pages[0].page.title}</h3>
							<a className="more" href={url("/creator", { topic: pages[0].page.id })}>
								Explore ideas <ArrowRight />
							</a>
						</section>
					)}
					{failures.data?.total ? (
						<a href="/documents?failed=1" className="notice">
							{failures.data.total} sources need attention <ArrowRight />
						</a>
					) : null}
				</div>
			</div>
		</div>
	);
}

function RecallPanel() {
	const cards = trpc.notebook.deck.useQuery();
	const due = cards.data?.length ?? 0;
	return (
		<section>
			<Section title="Up next" />
			<div className="panel recall">
				<div className="row">
					<span className="tile">
						<BrainCircuit />
					</span>
					<strong>Daily recall</strong>
				</div>
				<State query={cards}>
					<h2>
						{due
							? `${due === 20 ? "20+" : due} ${due === 1 ? "card" : "cards"} ready`
							: "All caught up"}
					</h2>
					<p>
						{due
							? "Revisit a few ideas from your library."
							: "New cards come from supported claims."}
					</p>
					<a className="btn" href="/recall">
						{due ? "Start review" : "Review history"}
						<ArrowRight />
					</a>
				</State>
			</div>
		</section>
	);
}
