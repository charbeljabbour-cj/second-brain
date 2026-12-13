import { useEffect, useState } from "react";
import { trpc } from "../lib/trpc";
import {
	url,
	Action,
	Pager,
	Section,
	State,
	canLeaveEditor,
	download,
	go,
	label,
	params,
	useActions,
} from "../ui";
export function Drafts() {
	const [offset, set] = useState(0);
	const drafts = trpc.creator.drafts.useQuery({ limit: 20, offset });
	const [selected, select] = useState(params().get("id"));
	const active = drafts.data?.items.find((d) => d.draft.id === selected) ?? drafts.data?.items[0];
	return (
		<div className="columns">
			<State query={drafts} empty={!active && "Generate a draft from a saved idea."}>
				{active && <Editor key={active.draft.id} {...active.draft} />}
			</State>
			<section>
				<Section title="Your drafts" />
				{drafts.data?.items.map(({ draft: d }) => (
					<button
						type="button"
						key={d.id}
						className="listrow plain"
						style={{ width: "100%", justifyContent: "start", textAlign: "left" }}
						onClick={() => {
							if (d.id !== active?.draft.id && canLeaveEditor()) select(d.id);
						}}
					>
						<span className="tag">{label(d.status)}</span>
						{d.title}
					</button>
				))}
				<Pager
					offset={offset}
					more={!!drafts.data?.hasMore}
					size={20}
					set={(value) => {
						if (canLeaveEditor()) set(value);
					}}
				/>
			</section>
		</div>
	);
}
function Editor(d: {
	id: string;
	body: string;
	title: string;
	reviewRequired: boolean;
	reviewReason: string | null;
	groundingSummary: string;
	targetPlatform: string;
	status: string;
}) {
	const draftId = d.id;
	const [body, edit] = useState(d.body);
	const [title, rename] = useState(d.title);
	const [instruction, prompt] = useState("");
	const [reason, setReason] = useState("");
	const dirty = body !== d.body || title !== d.title;
	useEffect(() => {
		if (!dirty) return;
		const warn = (e: BeforeUnloadEvent) => e.preventDefault();
		window.addEventListener("beforeunload", warn);
		const leave = (event: Event) => {
			if (!window.confirm("Discard unsaved draft changes?")) event.preventDefault();
		};
		window.addEventListener("before-workspace-navigation", leave);
		return () => {
			window.removeEventListener("beforeunload", warn);
			window.removeEventListener("before-workspace-navigation", leave);
		};
	}, [dirty]);
	const versions = trpc.creator.draftVersions.useQuery({ draftId });
	const reuse = trpc.creator.checkDraftReuse.useQuery({ draftId });
	const save = trpc.creator.editDraft.useMutation(useActions());
	const refine = trpc.creator.refineDraft.useMutation();
	const remove = trpc.creator.deleteDraft.useMutation(useActions());
	const approve = trpc.creator.approveDraftForPublishing.useMutation(useActions());
	const analysis = trpc.notebook.originality.useMutation();
	const utils = trpc.useUtils();
	return (
		<section className="stack">
			<div className="panel">
				<div className="eyebrow">
					{d.targetPlatform} · {label(d.status)}
					{dirty ? " · Unsaved" : ""}
				</div>
				<input
					aria-label="Draft title"
					value={title}
					onChange={(e) => rename(e.target.value)}
					maxLength={240}
				/>
				<textarea
					aria-label="Draft text"
					style={{ minHeight: 320 }}
					value={body}
					maxLength={12000}
					onChange={(e) => {
						edit(e.target.value);
						analysis.reset();
					}}
				/>
				<div className="row">
					<Action primary disabled={!dirty} run={() => save.mutateAsync({ draftId, title, body })}>
						Save version
					</Action>
					<button
						type="button"
						onClick={() => {
							rename(d.title);
							edit(d.body);
						}}
					>
						Revert
					</button>
					<Action run={() => navigator.clipboard.writeText(body)}>Copy</Action>
					<a className="btn" href={url("/creator", { tab: "Calendar", draft: draftId })}>
						Plan
					</a>
				</div>
				<p>{d.groundingSummary}</p>
				{d.reviewRequired && <div className="notice">{d.reviewReason ?? "Review required"}</div>}
			</div>
			<div className="panel">
				<h3>Originality & feedback</h3>
				<p>Content memory · {label(reuse.data?.status ?? "checking")}</p>
				{reuse.data?.warnings.map((w) => (
					<p key={w}>{w}</p>
				))}
				<Action run={() => analysis.mutateAsync({ draftId, text: body })}>
					Check wording and past outcomes
				</Action>
				{analysis.data && (
					<>
						<small>
							Repeated four-word phrases across {analysis.data.compared} other recent drafts
						</small>
						{!analysis.data.matches.length && <p>No matching phrases.</p>}
						{analysis.data.matches.map((m) => (
							<div key={m.id}>
								<strong>
									{Math.round(100 * m.ratio)}% · {m.title}
								</strong>
								<p>{m.examples.join(" · ")}</p>
							</div>
						))}
						{analysis.data.signals.map((s) => (
							<div key={String(s.angle) + s.format}>
								<p>
									{label(s.format ?? "All formats")} · {s.angle} · {Math.round(s.score * 100)}% mean
									outcome across {s.samples} entries
								</p>
								{s.angle && (
									<button
										type="button"
										onClick={() =>
											prompt(
												`Reframe as a ${s.angle} piece for ${label(s.format ?? "my audience")}. Keep all evidence and caveats. Avoid repeating previous phrasing.`,
											)
										}
									>
										Use this angle
									</button>
								)}
							</div>
						))}
					</>
				)}
			</div>
			<div className="panel">
				<h3>Refine with AI</h3>
				<textarea
					value={instruction}
					onChange={(e) => prompt(e.target.value)}
					placeholder="What should change?"
				/>
				<Action
					disabled={!instruction.trim()}
					run={() =>
						refine.mutateAsync({ draftId, instruction, currentTitle: title, currentBody: body })
					}
				>
					Suggest revision
				</Action>
				{refine.data && <p>{refine.data.reason}</p>}
				{refine.data?.proposal && (
					<>
						<p className="prose">{refine.data.proposal.body}</p>
						<button
							type="button"
							onClick={() => {
								const p = refine.data?.proposal;
								if (p) {
									rename(p.title);
									edit(p.body);
									refine.reset();
									analysis.reset();
								}
							}}
						>
							Apply in editor
						</button>
					</>
				)}
			</div>
			<details>
				<summary>Version history · {versions.data?.length}</summary>
				{versions.data?.map((v) => (
					<details key={v.id}>
						<summary>
							v{v.version} · {v.title}
						</summary>
						<p className="prose">{v.body}</p>
						<button
							type="button"
							onClick={() => {
								rename(v.title);
								edit(v.body);
							}}
						>
							Restore in editor
						</button>
					</details>
				))}
			</details>
			<section className="panel">
				<h3>Final review</h3>
				<p>
					Approval saves the current version for {d.targetPlatform}. Scheduling is a separate step.
				</p>
				<input
					placeholder="Review notes"
					value={reason}
					onChange={(e) => setReason(e.target.value)}
				/>
				<div className="row">
					{(["markdown", "html"] as const).map((format) => (
						<Action
							key={format}
							disabled={dirty}
							run={async () => {
								const file = await utils.creator.exportDraft.fetch({ draftId, format });
								download({ filename: file.fileName, content: file.body });
							}}
						>
							Export {format}
						</Action>
					))}
					<Action
						disabled={dirty}
						confirm="Mark this saved version internally approved?"
						run={() =>
							save.mutateAsync({
								draftId,
								status: "approved",
								changeSummary: reason || "Reviewed by owner",
							})
						}
					>
						Approve internally
					</Action>
					<Action
						primary
						disabled={dirty}
						confirm={`Approve this saved version for ${d.targetPlatform}?`}
						run={async () => {
							await approve.mutateAsync({ draftId, approvalNote: reason });
							go("/creator?tab=Publishing");
						}}
					>
						Approve snapshot
					</Action>
					<Action
						disabled={dirty}
						confirm="Delete this draft?"
						run={() => remove.mutateAsync({ draftId })}
					>
						Delete draft
					</Action>
				</div>
			</section>
		</section>
	);
}
export function Publishing() {
	const [offset, set] = useState(0);
	const snapshots = trpc.creator.publishSnapshots.useQuery({ limit: 15, offset });
	const jobs = trpc.creator.publishingJobs.useQuery({ limit: 100, offset: 0 });
	const [when, choose] = useState("");
	const [note, reason] = useState("");
	const schedule = trpc.creator.schedulePublishSnapshot.useMutation(useActions());
	const move = trpc.creator.reschedulePublishingJob.useMutation(useActions());
	const cancel = trpc.creator.cancelPublishingJob.useMutation(useActions());
	const revoke = trpc.creator.cancelPublishSnapshot.useMutation(useActions());
	const refresh = trpc.creator.refreshPublishingPlatformAccount.useMutation(useActions());
	const metrics = trpc.creator.importPublishingMetrics.useMutation(useActions());
	const [status, show] = useState("");
	return (
		<div className="stack">
			<div className="row">
				{(["linkedin", "x"] as const).map((platform) => (
					<Action
						key={platform}
						run={async () => {
							const result = await refresh.mutateAsync({ platform });
							show(result.connectionStatus);
						}}
					>
						Check {platform}
					</Action>
				))}
				{status}
				<Action run={() => metrics.mutateAsync({ limit: 25 })}>Import metrics</Action>
			</div>
			<div className="row">
				<label>
					Posting time · {Intl.DateTimeFormat().resolvedOptions().timeZone}
					<input type="datetime-local" value={when} onChange={(e) => choose(e.target.value)} />
				</label>
				<label>
					Cancellation reason
					<input value={note} onChange={(e) => reason(e.target.value)} />
				</label>
			</div>
			<State
				query={snapshots}
				empty={!snapshots.data?.items.length && "Approved snapshots will appear here."}
			>
				{snapshots.data?.items.map((s) => {
					const job = jobs.data?.items.find(
						(j) => j.publishSnapshotId === s.id && j.status !== "cancelled",
					);
					const locked = job && ["posting", "posted"].includes(job.status);
					return (
						<section className="panel" key={s.id}>
							<div className="eyebrow">
								{s.targetPlatform} · v{s.sourceDraftVersion} · {s.status} ·{" "}
								{job?.status ?? "unscheduled"}
							</div>
							<h3>{s.finalTitle}</h3>
							<div className="prose">{s.finalText}</div>
							{job && (
								<p>
									{new Date(job.scheduledFor).toLocaleString()} {job.lastErrorMessage}
								</p>
							)}
							{s.status === "approved" && !locked && (
								<div className="row">
									<Action
										primary
										disabled={!(when && jobs.data)}
										confirm={`Schedule external posting to ${s.targetPlatform} for ${when}?`}
										run={async () => {
											const scheduledFor = new Date(when);
											if (job) await move.mutateAsync({ jobId: job.id, scheduledFor });
											else await schedule.mutateAsync({ snapshotId: s.id, scheduledFor });
										}}
									>
										{job ? "Reschedule" : "Schedule post"}
									</Action>
									{job ? (
										<Action
											disabled={!note.trim()}
											run={() => cancel.mutateAsync({ jobId: job.id, reason: note })}
										>
											Cancel job
										</Action>
									) : (
										<Action
											disabled={!(note.trim() && jobs.data)}
											confirm="Revoke publishing approval?"
											run={() => revoke.mutateAsync({ snapshotId: s.id, reason: note })}
										>
											Revoke approval
										</Action>
									)}
								</div>
							)}
						</section>
					);
				})}
			</State>
			<Pager offset={offset} size={15} more={!!snapshots.data?.hasMore} set={set} />
		</div>
	);
}
