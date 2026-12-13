import { useState } from "react";
import { useGetAuthToken } from "./lib/auth-context";
import { trpc } from "./lib/trpc";
import { uploadFile } from "./lib/uploads";
import {
	Action,
	Filter,
	Page,
	Pager,
	Section,
	State,
	date,
	docHref,
	label,
	useActions,
} from "./ui";

const tools = [
	["/settings", "Overview", Overview],
	["/review", "Highlights", Review],
	["/gap-queue", "Gaps", Gaps],
	["/synthesis", "Claims", Claims],
	["/video-queue", "Video", Media],
	["/book-queue", "Books", Media],
	["/vector-kb", "Vectors", Vectors],
	["/ai-models", "AI models", Models],
	["/stats", "Activity", Stats],
] as const;
export default function Operations() {
	const item = tools.find(([path]) => path === location.pathname);
	const View = item?.[2] ?? Overview;
	return (
		<Page
			title="Operations"
			description="Inspect background work, resolve exceptions and configure your library."
		>
			<div className="tabs">
				{tools.map(([path, name]) => (
					<a key={path} href={path} aria-current={path === location.pathname ? "page" : undefined}>
						{name}
					</a>
				))}
			</div>
			{item ? (
				<View />
			) : (
				<p>
					Page not found. <a href="/">Back to Today</a>
				</p>
			)}
		</Page>
	);
}
function Overview() {
	const stats = trpc.index.stats.useQuery();
	const docs = trpc.ingest.stats.useQuery();
	const failed = trpc.documents.list.useQuery({ processingStatus: "failed", limit: 10, offset: 0 });
	const retry = trpc.ingest.reconcileDocuments.useMutation(useActions());
	const health = trpc.health.useQuery();
	return (
		<div className="stack">
			<div className="grid">
				{[
					["API", health.data?.status],
					["Sources", docs.data?.total],
					["Vector points", stats.data?.vectorPointCount],
					["Concepts", stats.data?.graphNodeCount],
					["Relationships", stats.data?.graphEdgeCount],
					["Processing failures", failed.data?.total],
				].map(([title, value]) => (
					<div className="card" key={title}>
						<small>{title}</small>
						<h2>{value ?? "—"}</h2>
					</div>
				))}
			</div>
			<section>
				<Section title="Needs attention">
					<Action run={() => retry.mutateAsync({ limit: 10 })}>Recheck stale work</Action>
				</Section>
				<State query={failed} empty={!failed.data?.total && "No failed sources."}>
					{failed.data?.items.map((d) => (
						<a className="listrow" href={docHref(d.id)} key={d.id}>
							{d.title}
							<p>{d.processingError}</p>
						</a>
					))}
				</State>
			</section>
		</div>
	);
}
function Stats() {
	const daily = trpc.events.dailyCounts.useQuery({ days: 14 });
	const recent = trpc.events.recent.useQuery({ limit: 40 });
	const feedback = trpc.feedback.analytics.useQuery({});
	const max = Math.max(1, ...(daily.data?.map((d) => d.count) ?? []));
	return (
		<div className="stack">
			<section className="panel">
				<h3>Activity · 14 days</h3>
				<State query={daily}>
					{daily.data?.map((d) => (
						<div className="row" key={String(d.date)}>
							<small>{date(d.date)}</small>
							<span
								style={{ background: "#79a898", height: 10, width: `${(d.count / max) * 65}%` }}
							/>
							{d.count}
						</div>
					))}
				</State>
			</section>
			<Section title="Recent events" />
			<p>{feedback.data?.totalRejections ?? "—"} rejected highlights</p>
			<State query={recent}>
				{recent.data?.items.map((e) => (
					<div key={e.id} className="listrow">
						{label(e.type)}
						<small>{date(e.createdAt)}</small>
					</div>
				))}
			</State>
		</div>
	);
}
function Models() {
	const tasks = trpc.aiModels.tasks.useQuery();
	const models = trpc.aiModels.models.useQuery();
	const save = trpc.aiModels.updateTask.useMutation(useActions());
	const reset = trpc.aiModels.resetTask.useMutation(useActions());
	const [selected, select] = useState<Record<string, string>>({});
	return (
		<State query={tasks}>
			<datalist id="models">
				{models.data?.map((m) => (
					<option value={m.id} key={m.id}>
						{m.name}
					</option>
				))}
			</datalist>
			<div className="grid">
				{tasks.data?.tasks.map((t) => (
					<div className="panel" key={t.taskKey}>
						<h3>{t.label}</h3>
						<p>{t.description}</p>
						<input
							aria-label={t.label}
							list="models"
							value={selected[t.taskKey] ?? t.selectedModelId}
							onChange={(e) => select({ ...selected, [t.taskKey]: e.target.value })}
						/>
						<div className="row">
							<Action
								disabled={!selected[t.taskKey]}
								run={() =>
									save.mutateAsync({ taskKey: t.taskKey, modelId: selected[t.taskKey] ?? "" })
								}
							>
								Save
							</Action>
							<Action
								run={async () => {
									await reset.mutateAsync({ taskKey: t.taskKey });
									select({ ...selected, [t.taskKey]: t.defaultModelId });
								}}
							>
								Reset
							</Action>
						</div>
					</div>
				))}
			</div>
		</State>
	);
}
function Media() {
	const [offset, set] = useState(0);
	const [files, attach] = useState<Record<string, File>>({});
	const token = useGetAuthToken();
	const video = location.pathname === "/video-queue";
	const videos = trpc.mediaIngest.videoSceneQueue.useQuery(
		{ limit: 25, offset },
		{ enabled: video },
	);
	const books = trpc.mediaIngest.bookSourceQueue.useQuery(
		{ limit: 25, offset, status: "all" },
		{ enabled: !video },
	);
	const list = video ? videos : books;
	const retry = trpc.mediaIngest.retryBookSource.useMutation(useActions());
	const book = trpc.mediaIngest.attachBookSource.useMutation(useActions());
	const scene = trpc.mediaIngest.enqueueLocalVideoSceneEmbedding.useMutation(useActions());
	return (
		<State query={list} empty={false}>
			{!list.data?.items.length && <p className="empty">No matching sources on this page.</p>}
			{list.data?.items.map((d) => (
				<section className="panel" key={d.documentId}>
					<a href={docHref(d.documentId)}>
						<h3>{d.title}</h3>
					</a>
					<p>
						{label(d.status)} ·{" "}
						{"sceneCount" in d ? `${d.sceneCount} scenes` : `${d.highlightCount} highlights`}{" "}
						{d.lastError}
					</p>
					<div className="row">
						<input
							type="file"
							aria-label="Attach owned file"
							accept={video ? "video/*" : ".pdf,.epub,.docx,.pptx"}
							onChange={(e) => {
								const f = e.target.files?.[0];
								if (f) attach({ ...files, [d.documentId]: f });
							}}
						/>
						<Action
							disabled={!(files[d.documentId] || video)}
							run={async () => {
								const f = files[d.documentId];
								const up = f ? await uploadFile(f, token) : undefined;
								if (video)
									await scene.mutateAsync({
										documentId: d.documentId,
										fileName: up?.fileName,
										fileUrl: up?.fileUrl,
										mimeType: up?.mimeType,
									});
								else if (up)
									await book.mutateAsync({
										documentId: d.documentId,
										fileName: up.fileName,
										fileUrl: up.fileUrl,
										mimeType: up.mimeType,
										sizeBytes: up.size,
									});
							}}
						>
							{video ? "Queue scenes" : "Attach book"}
						</Action>
						{!video && d.status === "failed" && (
							<Action run={() => retry.mutateAsync({ documentId: d.documentId })}>Retry</Action>
						)}
					</div>
				</section>
			))}
			<Pager size={25} offset={offset} more={!!list.data?.hasMore} set={set} />
		</State>
	);
}
function Review() {
	const review = trpc.distill.getNextForReview.useQuery();
	const [actions, choose] = useState<Record<number, string>>({});
	const [edits, set] = useState<Record<number, string>>({});
	const approve = trpc.distill.processApprovals.useMutation();
	const commit = trpc.distill.commit.useMutation(useActions());
	const skip = trpc.distill.skip.useMutation(useActions());
	const d = review.data;
	if (!d)
		return (
			<State query={review} empty="No highlights awaiting review.">
				{null}
			</State>
		);
	return (
		<section className="stack">
			<h2>{d.document.title}</h2>
			<p>{d.generatedSummary}</p>
			{d.candidates.map((c) => (
				<div key={c.index} className="panel">
					<textarea
						aria-label="Highlight"
						value={edits[c.index] ?? c.text}
						onChange={(e) => {
							set({ ...edits, [c.index]: e.target.value });
							choose({ ...actions, [c.index]: "approve" });
						}}
					/>
					<p>{c.rationale}</p>
					<div className="tabs">
						{["approve", "reject"].map((action) => (
							<button
								type="button"
								key={action}
								aria-pressed={actions[c.index] === action}
								onClick={() => choose({ ...actions, [c.index]: action })}
							>
								{action}
							</button>
						))}
					</div>
				</div>
			))}
			<div className="row">
				<button
					type="button"
					onClick={() => choose(Object.fromEntries(d.candidates.map((c) => [c.index, "approve"])))}
				>
					Approve all
				</button>
				<Action
					run={async () => {
						await skip.mutateAsync({ documentId: d.documentId });
						choose({});
						set({});
					}}
				>
					Skip
				</Action>
				<Action
					primary
					disabled={
						!(
							d.candidates.every((c) => actions[c.index]) &&
							Object.values(actions).includes("approve")
						)
					}
					confirm="Publish approved highlights to Readwise?"
					run={async () => {
						await approve.mutateAsync({
							proposalId: d.proposalId,
							approvals: d.candidates.map((c) => ({
								candidateIndex: c.index,
								action:
									actions[c.index] === "reject" ? "reject" : edits[c.index] ? "edit" : "approve",
								editedText: edits[c.index],
							})),
						});
						await commit.mutateAsync({ documentId: d.documentId });
						choose({});
						set({});
					}}
				>
					Publish approved highlights
				</Action>
			</div>
		</section>
	);
}
function Gaps() {
	const [offset, set] = useState(0);
	const [open, toggle] = useState(true);
	const list = trpc.gapQueue.list.useQuery({ limit: 25, offset, ...(open && { status: "open" }) });
	const run = trpc.gapQueue.runItem.useMutation(useActions());
	const start = trpc.gapQueue.runEligible.useMutation(useActions());
	const resolve = trpc.gapQueue.resolve.useMutation(useActions());
	const dismiss = trpc.gapQueue.dismiss.useMutation(useActions());
	const defer = trpc.gapQueue.defer.useMutation(useActions());
	const reopen = trpc.gapQueue.reopen.useMutation(useActions());
	const settings = trpc.gapQueue.settings.useQuery();
	const update = trpc.gapQueue.updateSetting.useMutation(useActions());
	return (
		<div className="stack">
			<div className="row">
				<button
					type="button"
					onClick={() => {
						toggle(!open);
						set(0);
					}}
				>
					{open ? "Show all" : "Open only"}
				</button>
				<Action run={() => start.mutateAsync({ limit: 10 })}>Run eligible repairs</Action>
			</div>
			<details>
				<summary>Automatic repair settings</summary>
				{settings.data?.map((s) => (
					<div className="listrow" key={s.sourceOrigin}>
						{label(s.sourceOrigin)}
						<Action
							run={() =>
								update.mutateAsync({
									...s,
									allowedGapTypes: [...s.allowedGapTypes],
									manualOnlyGapTypes: [...s.manualOnlyGapTypes],
									autoRunEnabled: !s.autoRunEnabled,
								})
							}
						>
							{s.autoRunEnabled ? "Disable" : "Enable"}
						</Action>
					</div>
				))}
			</details>
			<State query={list} empty={!list.data?.items.length && "No matching gaps."}>
				{list.data?.items.map((g) => (
					<div key={g.id} className="panel">
						<div className="eyebrow">
							{label(g.automationSafety)} · {g.status}
						</div>
						<h3>
							<a href={docHref(g.documentId)}>{label(g.gapType)}</a>
						</h3>
						<p>{g.reason}</p>
						<div className="row">
							{g.status === "open" && g.automationSafety === "auto_runnable" && (
								<Action run={() => run.mutateAsync({ id: g.id })}>Run repair</Action>
							)}
							{(g.status === "open"
								? ([
										["Resolve", resolve],
										["Dismiss", dismiss],
										["Defer", defer],
									] as const)
								: ([["Reopen", reopen]] as const)
							).map(([name, mutation]) => (
								<Action
									key={name}
									run={async () => {
										const reason = window.prompt("Reason for this change");
										if (reason) await mutation.mutateAsync({ id: g.id, reason });
									}}
								>
									{name}
								</Action>
							))}
						</div>
					</div>
				))}
			</State>
			<Pager offset={offset} set={set} size={25} more={!!list.data?.hasMore} />
		</div>
	);
}
function Claims() {
	const [offset, set] = useState(0);
	const states = ["draft", "supported", "reviewed", "weak", "conflicted", "deprecated"] as const;
	const [state, filter] = useState<(typeof states)[number]>();
	const [target, select] = useState<{ id: string; statement: string }>();
	const merge = trpc.synthesis.mergeClaims.useMutation(useActions());
	const list = trpc.synthesis.claims.useQuery({ limit: 25, offset, trustState: state });
	const review = trpc.synthesis.reviewClaimTrustState.useMutation(useActions());
	const refresh = trpc.synthesis.refreshHighValueTopicPages.useMutation(useActions());
	return (
		<div className="stack">
			<div className="row">
				<select
					aria-label="Claim status"
					value={state ?? ""}
					onChange={(e) => {
						filter(states.find((v) => v === e.target.value));
						set(0);
					}}
				>
					<option value="">All claims</option>
					{states.map((s) => (
						<option key={s}>{s}</option>
					))}
				</select>
				<Action run={() => refresh.mutateAsync({ maxTopics: 5 })}>Refresh high-value topics</Action>
			</div>
			{target && (
				<div className="panel">
					<small>Keep this claim</small>
					<p>{target.statement}</p>
					<button type="button" onClick={() => select(undefined)}>
						Cancel merge
					</button>
				</div>
			)}
			<State query={list} empty={!list.data?.items.length && "No claims yet."}>
				{list.data?.items.map(({ claim, evidence }) => (
					<div className="panel" key={claim.id}>
						<a href={docHref(claim.documentId)} className="more">
							Open source
						</a>
						<h3>{claim.statement}</h3>
						{claim.trustState !== "deprecated" &&
							(!target ? (
								<button type="button" onClick={() => select(claim)}>
									Keep and merge duplicates
								</button>
							) : (
								target.id !== claim.id && (
									<Action
										disabled={merge.isLoading}
										confirm={`Merge “${claim.statement}” into “${target.statement}” and deprecate the duplicate?`}
										run={async () => {
											await merge.mutateAsync({
												targetClaimId: target.id,
												sourceClaimId: claim.id,
											});
											select(undefined);
										}}
									>
										Merge into selected claim
									</Action>
								)
							))}
						{evidence.map((e) => (
							<blockquote key={e.id}>{e.excerpt}</blockquote>
						))}
						<div className="row">
							{(["supported", "reviewed", "weak", "conflicted", "deprecated"] as const).map(
								(trustState) => (
									<Action
										key={trustState}
										disabled={trustState === claim.trustState}
										run={() => review.mutateAsync({ claimId: claim.id, trustState })}
									>
										{trustState}
									</Action>
								),
							)}
						</div>
					</div>
				))}
			</State>
			<Pager size={25} offset={offset} more={!!list.data?.hasMore} set={set} />
		</div>
	);
}
function Vectors() {
	const [offset, set] = useState<string>();
	const [doc, filter] = useState("");
	const list = trpc.vectorKb.list.useQuery({ limit: 25, offset, documentId: doc || undefined });
	const repair = trpc.index.repairVectorIndex.useMutation();
	return (
		<div className="stack">
			<Filter
				placeholder="Filter by document ID"
				onChange={(v) => {
					filter(v);
					repair.reset();
					set(undefined);
				}}
			/>
			<div className="row">
				<Action
					run={() =>
						repair.mutateAsync({ dryRun: true, limit: 100, ...(doc && { documentIds: [doc] }) })
					}
				>
					Preview vector repairs
				</Action>
				{repair.data?.dryRun && repair.variables?.documentIds?.[0] === (doc || undefined) && (
					<Action
						confirm="Apply vector repairs to the current selection, up to 100 points?"
						run={() =>
							repair.mutateAsync({ dryRun: false, limit: 100, ...(doc && { documentIds: [doc] }) })
						}
					>
						Apply repairs
					</Action>
				)}
				{repair.data && (
					<details>
						<summary>Repair report</summary>
						<pre>{JSON.stringify(repair.data, null, 2)}</pre>
					</details>
				)}
			</div>
			<State query={list} empty={!list.data?.items.length && "No vectors found."}>
				{list.data?.items.map((p) => (
					<details key={p.id}>
						<summary>
							{label(p.pointType)} · {p.displayText?.slice(0, 110) || p.id}
						</summary>
						<a href={docHref(p.documentId)} className="more">
							Open source
						</a>
						<p>{p.text}</p>
						<pre>{JSON.stringify(p.embeddingVectors, null, 2)}</pre>
					</details>
				))}
			</State>
			<div className="row">
				{offset && (
					<button type="button" onClick={() => set(undefined)}>
						First page
					</button>
				)}
				{list.data?.nextOffset && (
					<button type="button" onClick={() => set(list.data?.nextOffset ?? undefined)}>
						Next
					</button>
				)}
			</div>
		</div>
	);
}
