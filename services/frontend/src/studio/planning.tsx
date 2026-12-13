import { useState } from "react";
import { trpc } from "../lib/trpc";
import { Action, Section, State, date, label, params, useActions } from "../ui";
function EditSeries({
	series,
}: { series: { id: string; title: string; thesis: string; arc: string } }) {
	const [title, rename] = useState(series.title);
	const [thesis, describe] = useState(series.thesis);
	const [arc, outline] = useState(series.arc);
	const update = trpc.creator.updateSeries.useMutation(useActions());
	return (
		<details>
			<summary>Edit series</summary>
			<input
				aria-label="Series name"
				maxLength={240}
				value={title}
				onChange={(e) => rename(e.target.value)}
			/>
			<textarea
				aria-label="Series thesis"
				maxLength={2000}
				value={thesis}
				onChange={(e) => describe(e.target.value)}
			/>
			<textarea
				aria-label="Series arc"
				maxLength={4000}
				value={arc}
				onChange={(e) => outline(e.target.value)}
			/>
			<Action
				disabled={!(title.trim() && thesis.trim() && arc.trim())}
				run={() => update.mutateAsync({ seriesId: series.id, title, thesis, arc })}
			>
				Update series
			</Action>
		</details>
	);
}
export function Planning() {
	const [target, select] = useState(params().get("idea") ?? params().get("draft") ?? "");
	const [day, schedule] = useState("");
	const [series, setSeries] = useState("");
	const [title, name] = useState("");
	const [thesis, describe] = useState("");
	const [arc, outline] = useState("");
	const [outcome, score] = useState(50);
	const [comment, write] = useState("");
	const [csv, paste] = useState("");
	const calendar = trpc.creator.calendar.useQuery({ limit: 100, offset: 0 });
	const collection = trpc.creator.series.useQuery({ limit: 100, offset: 0 });
	const drafts = trpc.creator.drafts.useQuery({ limit: 100, offset: 0 });
	const ideas = trpc.creator.ideas.useQuery({ limit: 100, offset: 0, status: "saved" });
	const items = [
		...(drafts.data?.items.map(({ draft }) => ({
			id: draft.id,
			title: draft.title,
			type: "content_draft" as const,
		})) ?? []),
		...(ideas.data?.items.map(({ idea }) => ({
			id: idea.id,
			title: idea.title,
			type: "content_idea" as const,
		})) ?? []),
	];
	const selected = items.find((i) => i.id === target);
	const plan = trpc.creator.planCalendarItem.useMutation(useActions());
	const create = trpc.creator.createSeries.useMutation(useActions());
	const attach = trpc.creator.assignSeriesItem.useMutation(useActions());
	const update = trpc.creator.updateCalendarItem.useMutation(useActions());
	const record = trpc.creator.addPerformanceFeedback.useMutation(useActions());
	const upload = trpc.creator.importPerformanceFeedbackCsv.useMutation(useActions());
	const signals = trpc.creator.performanceFeedback.useQuery({ limit: 20, offset: 0 });
	const seriesData = collection.data?.items.find((i) => i.series.series.id === series);
	return (
		<div className="columns">
			<div className="stack">
				<section>
					<Section title="Editorial calendar" />
					<State
						query={calendar}
						empty={
							!calendar.data?.items.items.length &&
							"Plan a saved idea or draft to start your calendar."
						}
					>
						{calendar.data?.items.items.map(({ item, sourceTitle }) => (
							<div className="listrow" key={item.id}>
								<button type="button" onClick={() => select(item.itemId)}>
									{date(item.plannedDate)}
								</button>
								<div>
									<strong>{sourceTitle}</strong>
									<p>
										{label(item.status)} · {item.targetPlatform}
									</p>
								</div>
								<Action
									disabled={!day}
									run={() =>
										update.mutateAsync({ calendarItemId: item.id, plannedDate: new Date(day) })
									}
								>
									Move
								</Action>
							</div>
						))}
						{calendar.data?.reuse.gaps.map((g) => (
							<p key={g}>{g}</p>
						))}
					</State>
				</section>
				<div className="panel">
					<h3>Start a series</h3>
					<input placeholder="Series title" value={title} onChange={(e) => name(e.target.value)} />
					<textarea
						placeholder="Thesis"
						value={thesis}
						onChange={(e) => describe(e.target.value)}
					/>
					<textarea
						placeholder="Narrative arc"
						value={arc}
						onChange={(e) => outline(e.target.value)}
					/>
					<Action
						disabled={!(title && thesis && arc)}
						run={() => create.mutateAsync({ title, thesis, arc, audience: "technical_builder" })}
					>
						Create series
					</Action>
				</div>
				<section>
					<Section title="Performance feedback" />
					{signals.data?.items.map((s) => (
						<div key={s.id} className="listrow">
							<span className="tag">{Math.round(s.outcomeScore * 100)}%</span>
							{s.qualitativeNote || s.format || s.targetType} · {date(s.occurredAt)}
						</div>
					))}
					<details>
						<summary>Import feedback CSV</summary>
						<textarea value={csv} onChange={(e) => paste(e.target.value)} />
						<Action run={() => upload.mutateAsync({ csvText: csv })}>Import</Action>
					</details>
				</section>
			</div>
			<div className="panel">
				<h3>Plan a piece</h3>
				<label>
					Idea or draft
					<select value={target} onChange={(e) => select(e.target.value)}>
						<option value="">Select…</option>
						{items.map((i) => (
							<option key={i.id} value={i.id}>
								{label(i.type)} · {i.title}
							</option>
						))}
					</select>
				</label>
				<label>
					Planning date
					<input type="datetime-local" value={day} onChange={(e) => schedule(e.target.value)} />
				</label>
				<label>
					Series
					<select value={series} onChange={(e) => setSeries(e.target.value)}>
						<option value="">No series</option>
						{collection.data?.items.map(({ series: s }) => (
							<option key={s.series.id} value={s.series.id}>
								{s.series.title}
							</option>
						))}
					</select>
				</label>
				{seriesData && (
					<>
						<p>{seriesData.series.series.thesis}</p>
						<EditSeries key={series} series={seriesData.series.series} />
						<Action
							disabled={!selected}
							run={() =>
								attach.mutateAsync({
									seriesId: series,
									itemType: selected?.type ?? "content_idea",
									itemId: target,
									position: seriesData.series.items.length + 1,
								})
							}
						>
							Append to series
						</Action>
					</>
				)}
				<Action
					primary
					disabled={!(day && selected)}
					run={() =>
						plan.mutateAsync({
							itemId: target,
							itemType: selected?.type ?? "content_idea",
							plannedDate: new Date(day),
							contentSeriesId: series || null,
						})
					}
				>
					Add to calendar
				</Action>
				<p>Planning a piece will not publish it.</p>
				{selected && (
					<>
						<h3>Record an outcome</h3>
						<label>
							Score · {outcome}%
							<input
								type="range"
								min="0"
								max="100"
								value={outcome}
								onChange={(e) => score(Number(e.target.value))}
							/>
						</label>
						<textarea
							placeholder="What worked?"
							value={comment}
							onChange={(e) => write(e.target.value)}
						/>
						<Action
							run={() =>
								record.mutateAsync({
									targetType: selected.type,
									targetId: target,
									outcomeScore: outcome / 100,
									qualitativeNote: comment,
								})
							}
						>
							Save feedback
						</Action>
					</>
				)}
			</div>
		</div>
	);
}
export function Radar() {
	const list = trpc.creator.researchRadar.useQuery({ limit: 50, offset: 0 });
	const schedules = trpc.creator.researchRadarSchedules.useQuery();
	const runs = trpc.creator.researchRadarRuns.useQuery({ limit: 10, offset: 0 });
	const start = trpc.creator.startResearchRadarRun.useMutation(useActions());
	const create = trpc.creator.createResearchRadarSchedule.useMutation(useActions());
	const toggle = trpc.creator.setResearchRadarScheduleEnabled.useMutation(useActions());
	const save = trpc.creator.saveResearchRadarItem.useMutation(useActions());
	const dismiss = trpc.creator.dismissResearchRadarItem.useMutation(useActions());
	const task = trpc.creator.createResearchRadarTask.useMutation(useActions());
	const convert = trpc.creator.createResearchRadarTopic.useMutation(useActions());
	const ingest = trpc.creator.ingestResearchRadarItem.useMutation(useActions());
	const [keywords, set] = useState("");
	const [title, name] = useState("");
	const [summary, describe] = useState("");
	const [time, change] = useState("09:00");
	const scope = {
		domains: ["ai" as const, "software_development" as const],
		platforms: ["web" as const],
		lookbackHours: 24,
		keywords: keywords
			.split(",")
			.map((k) => k.trim())
			.filter(Boolean),
	};
	return (
		<div className="columns">
			<section>
				<Section title="Research radar" />
				<State query={list} empty={!list.data?.items.length && "No discoveries yet."}>
					<div className="stacked">
						{list.data?.items.map((r) => (
							<div className="panel" key={r.id}>
								<span className="eyebrow">
									{r.status} · {r.domain}
								</span>
								<h3>{r.title}</h3>
								<p>{r.summary}</p>
								<div className="row">
									<Action run={() => save.mutateAsync({ itemId: r.id })}>Save</Action>
									<Action run={() => task.mutateAsync({ itemId: r.id, taskType: "research" })}>
										Research task
									</Action>
									<Action run={() => convert.mutateAsync({ itemId: r.id })}>Create topic</Action>
									<Action run={() => dismiss.mutateAsync({ itemId: r.id })}>Dismiss</Action>
								</div>
							</div>
						))}
					</div>
				</State>
			</section>
			<section className="stack">
				<div className="panel">
					<h3>Research AI & software</h3>
					<input
						placeholder="Keywords, comma separated"
						value={keywords}
						onChange={(e) => set(e.target.value)}
					/>
					<Action primary run={() => start.mutateAsync({ scope })}>
						Run web research
					</Action>
					<label>
						Daily time
						<input type="time" value={time} onChange={(e) => change(e.target.value)} />
					</label>
					<Action
						confirm="Enable recurring daily research with the current keywords?"
						run={() =>
							create.mutateAsync({
								name: keywords || "Daily technology",
								scope,
								cadence: "daily",
								localTime: time,
								timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
							})
						}
					>
						Create daily schedule
					</Action>
					{schedules.data?.map((s) => (
						<Action
							key={s.id}
							run={() => toggle.mutateAsync({ scheduleId: s.id, enabled: !s.enabled })}
						>
							{s.enabled ? "Pause" : "Resume"} {s.name}
						</Action>
					))}
					{runs.data?.items.map((r) => (
						<small key={r.id}>
							{r.status} · {date(r.createdAt)}
						</small>
					))}
				</div>
				<div className="panel">
					<h3>Capture a signal</h3>
					<input placeholder="Title" value={title} onChange={(e) => name(e.target.value)} />
					<textarea
						placeholder="What changed?"
						value={summary}
						onChange={(e) => describe(e.target.value)}
					/>
					<Action
						run={() => ingest.mutateAsync({ title, summary, domain: "ai", source: "manual" })}
					>
						Save signal
					</Action>
				</div>
			</section>
		</div>
	);
}
