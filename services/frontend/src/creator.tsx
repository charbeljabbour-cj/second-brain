import { useState } from "react";
import { trpc } from "./lib/trpc";
import { Drafts, Publishing } from "./studio/drafts";
import { Planning, Radar } from "./studio/planning";
import {
	url,
	Action,
	Filter,
	Page,
	Pager,
	Section,
	State,
	go,
	label,
	params,
	useActions,
} from "./ui";
const tabs = ["Ideas", "Drafts", "Calendar", "Publishing", "Research"];
const formats = [
	"linkedin_post",
	"x_post",
	"x_thread",
	"long_form_article_outline",
	"conference_talk_outline",
	"internal_training_outline",
	"presentation_narrative",
	"slide_by_slide_outline",
] as const;
const audiences = [
	"technical_builder",
	"technical_leader",
	"executive_operator",
	"founder_owner",
	"general_technical",
] as const;
const tones = [
	"practical",
	"analytical",
	"contrarian",
	"teaching",
	"case_study",
	"strategic",
] as const;
function Ideas() {
	const [offset, set] = useState(0);
	const [topic, pick] = useState(params().get("topic") ?? "");
	const [q, find] = useState("");
	const [format, change] = useState<(typeof formats)[number]>("linkedin_post");
	const [audience, setAudience] = useState<(typeof audiences)[number]>("technical_builder");
	const [tone, setTone] = useState<(typeof tones)[number]>("practical");
	const [focus, select] = useState("");
	const [note, write] = useState("");
	const [saved, onlySaved] = useState(false);
	const list = trpc.creator.ideas.useQuery({
		limit: 15,
		offset,
		...(saved && { status: "saved" }),
	});
	const topics = trpc.synthesis.topicPages.useQuery({ search: q, limit: 25, offset: 0 });
	const selected = trpc.synthesis.topicPage.useQuery({ topicPageId: topic }, { enabled: !!topic });
	const reuse = trpc.creator.checkIdeaReuse.useQuery({ ideaId: focus }, { enabled: !!focus });
	const generate = trpc.creator.generateForTopicPage.useMutation(useActions());
	const mine = trpc.creator.generateFromHighValueTopics.useMutation(useActions());
	const save = trpc.creator.saveIdea.useMutation(useActions());
	const reject = trpc.creator.rejectIdea.useMutation(useActions());
	const annotate = trpc.creator.annotateIdea.useMutation(useActions());
	const refresh = trpc.creator.regenerateIdea.useMutation(useActions());
	const draft = trpc.creator.generateDraft.useMutation(useActions());
	const continuation = trpc.creator.markIdeaContinuation.useMutation(useActions());
	const options = { targetFormats: [format], audience, tone };
	return (
		<div className="columns">
			<section className="stack">
				<Section title="Idea inbox">
					<button
						type="button"
						onClick={() => {
							onlySaved(!saved);
							set(0);
						}}
					>
						{saved ? "Show all" : "Saved only"}
					</button>
				</Section>
				<State
					query={list}
					empty={!list.data?.items.length && "Choose an Atlas topic to generate grounded ideas."}
				>
					{list.data?.items.map(({ idea }) => (
						<section className="panel" key={idea.id}>
							<div className="eyebrow">
								{label(idea.status)} · {label(idea.targetFormat)} · {Math.round(idea.novelty * 100)}
								% novelty
							</div>
							<h3>{idea.title}</h3>
							<p className="prose">{idea.thesis}</p>
							<p>{idea.groundingSummary}</p>
							{idea.reviewRequired && (
								<p className="notice">
									{idea.reviewReason || "Review the grounding before publishing."}
								</p>
							)}
							<div className="row">
								<button
									type="button"
									onClick={() => {
										select(idea.id === focus ? "" : idea.id);
										write(idea.annotation ?? "");
									}}
								>
									Inspect
								</button>
								{idea.status === "generated" && (
									<Action run={() => save.mutateAsync({ ideaId: idea.id })}>Save idea</Action>
								)}
								{idea.status === "saved" && (
									<Action
										primary
										run={async () => {
											const created = await draft.mutateAsync({
												ideaId: idea.id,
												targetFormat: format,
												audience,
												tone,
											});
											go(url("/creator", { tab: "Drafts", id: created.draft.draft.id }));
										}}
									>
										Draft {label(format)}
									</Action>
								)}
								<a className="btn" href={url("/creator", { tab: "Calendar", idea: idea.id })}>
									Plan
								</a>
							</div>
							{focus === idea.id && (
								<>
									<p>{idea.rationale}</p>
									<State query={reuse}>
										<strong>Content memory · {reuse.data?.status}</strong>
										{reuse.data?.warnings.map((w) => (
											<p key={w}>{w}</p>
										))}
										{reuse.data?.matches.slice(0, 3).map((m) => (
											<div key={m.memoryId}>
												{m.title} · {Math.round(100 * m.similarityScore)}% similar{" "}
												<Action
													run={() =>
														continuation.mutateAsync({ ideaId: idea.id, memoryId: m.memoryId })
													}
												>
													Mark continuation
												</Action>
											</div>
										))}
									</State>
									<textarea
										placeholder="Editorial note"
										value={note}
										onChange={(e) => write(e.target.value)}
									/>
									<div className="row">
										<Action run={() => annotate.mutateAsync({ ideaId: idea.id, note })}>
											Save note
										</Action>
										<Action run={() => refresh.mutateAsync({ ideaId: idea.id })}>Regenerate</Action>
										<Action
											confirm="Reject this idea?"
											run={() => reject.mutateAsync({ ideaId: idea.id, note })}
										>
											Reject
										</Action>
									</div>
								</>
							)}
						</section>
					))}
				</State>
				<Pager size={15} offset={offset} more={!!list.data?.hasMore} set={set} />
			</section>
			<section className="panel">
				<h3>Writing brief</h3>
				<Filter placeholder="Find an Atlas topic" onChange={find} />
				<select aria-label="Topic" value={topic} onChange={(e) => pick(e.target.value)}>
					<option value="">High-value topics</option>
					{selected.data && !topics.data?.items.some((t) => t.page.id === topic) && (
						<option value={topic}>{selected.data.page.title}</option>
					)}
					{topics.data?.items.map(({ page }) => (
						<option key={page.id} value={page.id}>
							{page.title}
						</option>
					))}
				</select>
				<p>{selected.data?.page.summary}</p>
				<label>
					Format
					<select
						value={format}
						onChange={(e) => change(formats.find((v) => v === e.target.value) ?? "linkedin_post")}
					>
						{formats.map((f) => (
							<option key={f} value={f}>
								{label(f)}
							</option>
						))}
					</select>
				</label>
				<label>
					Audience
					<select
						value={audience}
						onChange={(e) =>
							setAudience(audiences.find((v) => v === e.target.value) ?? "technical_builder")
						}
					>
						{audiences.map((f) => (
							<option key={f} value={f}>
								{label(f)}
							</option>
						))}
					</select>
				</label>
				<label>
					Tone
					<select
						value={tone}
						onChange={(e) => setTone(tones.find((v) => v === e.target.value) ?? "practical")}
					>
						{tones.map((f) => (
							<option key={f} value={f}>
								{label(f)}
							</option>
						))}
					</select>
				</label>
				<Action
					primary
					run={async () => {
						if (topic) await generate.mutateAsync({ ...options, topicPageId: topic, maxIdeas: 4 });
						else await mine.mutateAsync({ ...options, maxTopics: 3, maxIdeasPerTopic: 2 });
						set(0);
						onlySaved(false);
					}}
				>
					Generate ideas
				</Action>
			</section>
		</div>
	);
}
export default function Creator() {
	const tab = params().get("tab") ?? "Ideas";
	return (
		<Page
			title="Creator"
			description="Turn a source-backed idea into a draft, then approve exactly what will be published."
		>
			<div className="tabs">
				{tabs.map((t) => (
					<a
						key={t}
						aria-current={tab === t ? "page" : undefined}
						href={url("/creator", { tab: t })}
					>
						{t}
					</a>
				))}
			</div>
			{tab === "Drafts" ? (
				<Drafts />
			) : tab === "Publishing" ? (
				<Publishing />
			) : tab === "Research" ? (
				<Radar />
			) : tab === "Calendar" ? (
				<Planning />
			) : (
				<Ideas />
			)}
		</Page>
	);
}
