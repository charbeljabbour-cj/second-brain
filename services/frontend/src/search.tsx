import { useState } from "react";
import { trpc } from "./lib/trpc";
import { url, Filter, Page, Pager, State, docHref, label, params } from "./ui";
const modes = ["auto", "text", "visual", "audio", "video", "document"] as const;
export default function SearchPage() {
	const [q, setQ] = useState(params().get("q") ?? "");
	const [mode, setMode] = useState<(typeof modes)[number]>("auto");
	const [category, setCategory] = useState("");
	const [offset, setOffset] = useState(0);
	const result = trpc.query.search.useQuery(
		{
			query: q,
			offset,
			limit: 15,
			rerank: true,
			multimodal: mode !== "text",
			...(mode !== "auto" && { modalityHint: mode }),
			...(category && { categories: [category] }),
		},
		{ enabled: !!q, retry: false },
	);
	const topics = trpc.synthesis.topicPages.useQuery(
		{ search: q, offset: 0, limit: 6 },
		{ enabled: !!q },
	);
	return (
		<Page
			title="Search"
			description="Find passages, highlights, images and scenes across your library."
			action={
				q && (
					<a className="btn" href={url("/ask", { q, mode: "research" })}>
						Research this
					</a>
				)
			}
		>
			<Filter
				initial={q}
				onChange={(value) => {
					setQ(value);
					setOffset(0);
				}}
				placeholder="Search your knowledge base"
			/>
			<div className="row">
				<div className="tabs">
					{modes.map((m) => (
						<button
							type="button"
							key={m}
							aria-pressed={m === mode}
							onClick={() => {
								setMode(m);
								setOffset(0);
							}}
						>
							{m === "auto" ? "All media" : m}
						</button>
					))}
				</div>
				<select
					aria-label="Source type"
					value={category}
					onChange={(e) => {
						setCategory(e.target.value);
						setOffset(0);
					}}
				>
					<option value="">All categories</option>
					{["article", "pdf", "podcast", "video", "highlight", "email", "epub"].map((c) => (
						<option key={c}>{c}</option>
					))}
				</select>
			</div>
			{q && (
				<>
					<div className="row">
						{topics.data?.items.map(({ page }) => (
							<a key={page.id} className="tag" href={url("/atlas", { id: page.id })}>
								{page.title}
							</a>
						))}
					</div>
					<State query={result} empty={!result.data?.items.length && "No matching passages."}>
						{result.data?.modalityFailures?.map((f) => (
							<p key={f.vectorName} className="notice">
								{label(f.vectorName)} unavailable. Showing partial results.
							</p>
						))}
						{result.data?.items.map((item) => (
							<a
								className="panel"
								key={item.id}
								href={url(docHref(item.documentId), { quote: item.text.slice(0, 300) })}
							>
								<div className="row">
									<span className="tag">{label(item.pointType)}</span>
									{item.section}
									{item.pageNumber != null && `Page ${item.pageNumber}`}
									{item.startSec != null && `${item.startSec}s`}
								</div>
								<span>{item.text.slice(0, 600)}</span>
								<small>Open source →</small>
							</a>
						))}
					</State>
					<Pager offset={offset} more={!!result.data?.hasMore} size={15} set={setOffset} />
				</>
			)}
		</Page>
	);
}
