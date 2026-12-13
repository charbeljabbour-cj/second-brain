import { ArrowLeft, Download, Feather, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
	download,
	go,
	label,
	params,
	useActions,
} from "./ui";
export default function Atlas() {
	const id = params().get("id");
	const [search, set] = useState(params().get("q") ?? "");
	const [filter, select] = useState("All");
	const [offset, move] = useState(0);
	const list = trpc.synthesis.topicPages.useQuery(
		{ limit: 15, offset, search, highValue: filter === "High value", stale: filter === "Stale" },
		{ enabled: !id },
	);
	if (id) return <Topic id={id} />;
	return (
		<Page
			title="Knowledge Atlas"
			description="Read what your library says about a subject, then check the evidence."
		>
			<Filter
				initial={search}
				onChange={(q) => {
					set(q);
					move(0);
				}}
				placeholder="Find a topic or summary"
			/>
			<div className="tabs">
				{["All", "High value", "Stale"].map((t) => (
					<button
						type="button"
						key={t}
						aria-pressed={filter === t}
						onClick={() => {
							select(t);
							move(0);
						}}
					>
						{t}
					</button>
				))}
				<small>{list.data?.total ?? "…"} topics</small>
			</div>
			<State
				query={list}
				empty={!list.data?.items.length && "No topics found. Add sources or try a broader search."}
			>
				<div className="grid">
					{list.data?.items.map(({ topic, page }, i) => (
						<a className="card" href={atlasHref(page.id)} key={page.id}>
							<img alt="" src={`/cover${i % 4}.webp`} />
							<div className="eyebrow">
								{topic.isHighValue ? "High value · " : ""}
								{topic.freshnessStatus} · v{page.version}
							</div>
							<h3>{page.title}</h3>
							<p className="clamp">{page.summary}</p>
							<small>
								{date(page.generatedAt)} · {page.sourceQualityStatus.evidenceCount} excerpts
							</small>
						</a>
					))}
				</div>
			</State>
			<Pager offset={offset} more={!!list.data?.hasMore} size={15} set={move} />
		</Page>
	);
}
function Topic({ id }: { id: string }) {
	const query = trpc.synthesis.topicPage.useQuery({ topicPageId: id });
	const record = query.data;
	const [offset, move] = useState(0);
	const timeline = trpc.synthesis.topicPages.useQuery(
		{ topicId: record?.topic.id, limit: 10, offset },
		{ enabled: !!record },
	);
	const [against, compare] = useState("");
	const comparison = timeline.data?.items.find((t) => t.page.id === against)?.page;
	const file = trpc.knowledgeAtlas.exportTopicPage.useMutation();
	const regenerate = trpc.synthesis.generateTopicPage.useMutation(useActions());
	const setStatus = trpc.synthesis.setTopicCanonicalStatus.useMutation(useActions());
	const read = trpc.notebook.write.useMutation();
	const utils = trpc.useUtils();
	const tracked = useRef(false);
	useEffect(() => {
		if (!record || tracked.current) return;
		tracked.current = true;
		read.mutate(
			{
				reference: id,
				title: record.page.title,
				kind: "reading",
				body: `Version ${record.page.version}`,
			},
			{ onSuccess: () => utils.notebook.list.invalidate({ kind: "reading" }) },
		);
	}, [record, id, read.mutate, utils.notebook.list.invalidate]);
	if (!record)
		return (
			<State query={query} empty="Topic not found.">
				{null}
			</State>
		);
	const { topic, page, claims, insights } = record;
	const scope = new URLSearchParams({ mode: "research" });
	for (const doc of new Set(claims.map((c) => c.claim.documentId))) scope.append("source", doc);
	return (
		<Page
			title={page.title}
			description={`Version ${page.version} · ${date(page.generatedAt)} · ${topic.freshnessStatus}`}
			action={
				<a className="more" href="/atlas">
					<ArrowLeft />
					All topics
				</a>
			}
		>
			<div className="row">
				{scope.has("source") && (
					<a className="btn primary" href={`/ask?${scope}`}>
						<Sparkles />
						Ask this topic
					</a>
				)}
				<a className="btn" href={url("/creator", { topic: id })}>
					<Feather />
					Create from topic
				</a>
				{(["markdown", "html"] as const).map((format) => (
					<Action
						key={format}
						run={async () =>
							download(
								await file.mutateAsync({ topicPageId: id, format, baseUrl: location.origin }),
							)
						}
					>
						<Download />
						{format.toUpperCase()}
					</Action>
				))}
			</div>
			<div className="columns">
				<article className="stack">
					<p className="prose">{page.summary}</p>
					{comparison && (
						<section className="panel stack">
							<div className="section">
								<h3>Compared with v{comparison.version}</h3>
								<button type="button" onClick={() => compare("")}>
									Close
								</button>
							</div>
							<blockquote>{comparison.summary}</blockquote>
							{page.structuredContent.keyPoints
								.filter(
									(point) =>
										!comparison.structuredContent.keyPoints.some((old) => old.text === point.text),
								)
								.map((point) => (
									<p key={point.text}>
										<strong>Only in v{page.version}</strong> · {point.text}
									</p>
								))}
							{comparison.structuredContent.keyPoints
								.filter(
									(point) =>
										!page.structuredContent.keyPoints.some(
											(current) => current.text === point.text,
										),
								)
								.map((point) => (
									<p key={point.text}>
										<strong>Only in v{comparison.version}</strong> · {point.text}
									</p>
								))}
						</section>
					)}
					{page.sourceQualityStatus.warnings.map((w) => (
						<p className="notice" key={w}>
							{w}
						</p>
					))}
					<section>
						<Section title="What the evidence says" />
						<div className="stacked">
							{page.structuredContent.keyPoints.map((point) => (
								<div key={point.text} className="panel">
									<h3>{point.text}</h3>
									{claims
										.filter((c) => point.claimIds.includes(c.claim.id))
										.map(({ claim, evidence }) => (
											<details key={claim.id}>
												<summary>
													{label(claim.trustState)} · {evidence.length} excerpts
												</summary>
												<p>{claim.statement}</p>
												{evidence.map((e) => (
													<blockquote key={e.id}>
														{e.excerpt}
														<br />
														<a
															href={url(docHref(e.documentId), { quote: e.excerpt.slice(0, 300) })}
														>
															View in source
														</a>
													</blockquote>
												))}
											</details>
										))}
								</div>
							))}
						</div>
					</section>
					{insights.map(({ insight }) => (
						<section className="panel" key={insight.id}>
							<span className="eyebrow">{label(insight.tensionKind ?? insight.insightType)}</span>
							<p className="prose">{insight.text}</p>
							{insight.frameA && <blockquote>{insight.frameA}</blockquote>}
							{insight.frameB && <blockquote>{insight.frameB}</blockquote>}
							<a href={docHref(insight.documentId)}>See source</a>
							{insight.insightType === "open_question" && (
								<a href={url("/ask", { mode: "research", q: insight.text })}>
									Investigate this question
								</a>
							)}
						</section>
					))}
				</article>
				<div className="stack">
					<Note reference={id} title={page.title} />
					<section>
						<Section title="Topic timeline" />
						{timeline.data?.items.map(({ page: p }) => (
							<div className="listrow" key={p.id}>
								<a className="row" href={atlasHref(p.id)}>
									<span className="tag">v{p.version}</span>
									<div>
										{date(p.generatedAt)}
										<p>{p.refreshReason}</p>
									</div>
								</a>
								{p.id !== page.id && (
									<button
										type="button"
										aria-pressed={p.id === against}
										onClick={() => compare(p.id)}
									>
										Compare
									</button>
								)}
							</div>
						))}
						<Pager offset={offset} size={10} more={!!timeline.data?.hasMore} set={move} />
					</section>
					<div className="row">
						{page.structuredContent.relatedTopics.map((t) => (
							<a className="tag" key={t} href={url("/atlas", { q: t })}>
								{t}
							</a>
						))}
					</div>
					<Action
						run={async () => {
							const result = await regenerate.mutateAsync({
								topicId: topic.id,
								generationTrigger: "manual_refresh",
							});
							if (result.page) go(atlasHref(result.page.page.id));
							else throw new Error(result.reason);
						}}
					>
						Regenerate topic
					</Action>
					<Action
						run={() =>
							setStatus.mutateAsync({
								topicId: topic.id,
								status: topic.canonicalStatus === "frozen" ? "canonical" : "frozen",
							})
						}
					>
						{topic.canonicalStatus === "frozen" ? "Unfreeze" : "Freeze topic"}
					</Action>
				</div>
			</div>
		</Page>
	);
}
