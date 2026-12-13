import {
	ArrowRight,
	ArrowUp,
	ChevronLeft,
	ChevronRight,
	LoaderCircle,
	Search,
	Sparkles,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { trpc } from "./lib/trpc";
export function canLeaveEditor() {
	return window.dispatchEvent(new Event("before-workspace-navigation", { cancelable: true }));
}
export function go(url: string, state: unknown = null) {
	history.pushState(state, "", url);
	window.dispatchEvent(new PopStateEvent("popstate"));
}
export const url = (path: string, params: Record<string, string>) =>
	`${path}?${new URLSearchParams(params)}`;
export const params = () => new URLSearchParams(location.search);
export const docHref = (id: string) => `/documents/${encodeURIComponent(id)}`;
export const atlasHref = (id: string) => url("/atlas", { id });
export const label = (s: string) => s.replaceAll("_", " ");
export const date = (d: Date | string) =>
	new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
export function Section({
	title,
	href,
	children,
}: { title: string; href?: string; children?: ReactNode }) {
	return (
		<div className="section">
			<h2>{title}</h2>
			{href ? (
				<a className="more" href={href}>
					View all <ArrowRight />
				</a>
			) : (
				children
			)}
		</div>
	);
}
export function Page({
	title,
	description,
	children,
	action,
}: { title: string; description?: string; children: ReactNode; action?: ReactNode }) {
	return (
		<div className="stack">
			<header className="section">
				<div>
					<h1>{title}</h1>
					{description && <p>{description}</p>}
				</div>
				{action}
			</header>
			{children}
		</div>
	);
}
export function Busy() {
	return (
		<output className="row muted">
			<LoaderCircle className="spin" />
			Loading…
		</output>
	);
}
export function State({
	query,
	empty,
	children,
}: {
	query: { isLoading: boolean; error: { message: string } | null; refetch: () => unknown };
	empty?: string | false;
	children: ReactNode;
}) {
	if (query.isLoading) return <Busy />;
	if (query.error)
		return (
			<div role="alert" className="notice">
				<span>{query.error.message}</span>
				<button type="button" onClick={() => query.refetch()}>
					Retry
				</button>
			</div>
		);
	return empty ? <p className="empty">{empty}</p> : <>{children}</>;
}
export function Pager({
	offset,
	size,
	more,
	set,
}: { offset: number; size: number; more: boolean; set: (n: number) => void }) {
	if (!(offset || more)) return null;
	return (
		<div className="row">
			<button type="button" disabled={!offset} onClick={() => set(Math.max(0, offset - size))}>
				<ChevronLeft /> Previous
			</button>
			<small>Page {1 + Math.floor(offset / size)}</small>
			<button type="button" disabled={!more} onClick={() => set(offset + size)}>
				Next <ChevronRight />
			</button>
		</div>
	);
}
export function Filter({
	onChange,
	placeholder = "Search",
	initial = "",
}: { onChange: (q: string) => void; placeholder?: string; initial?: string }) {
	const [value, set] = useState(initial);
	return (
		<form
			aria-label="Search"
			className="finder"
			onSubmit={(e) => {
				e.preventDefault();
				onChange(value.trim());
			}}
		>
			<Search />
			<input
				aria-label={placeholder}
				placeholder={placeholder}
				value={value}
				onChange={(e) => {
					set(e.target.value);
					if (!e.target.value) onChange("");
				}}
			/>
			<button type="submit" className="plain" aria-label="Search">
				<ArrowRight />
			</button>
		</form>
	);
}
export function AskBox({
	submit,
	busy,
	placeholder = "Ask anything about your library…",
	initial = "",
}: { submit: (q: string) => void; busy?: boolean; placeholder?: string; initial?: string }) {
	const [q, set] = useState(initial);
	return (
		<form
			className="askbox"
			onSubmit={(e) => {
				e.preventDefault();
				if (q.trim() && !busy) {
					submit(q.trim());
					set("");
				}
			}}
		>
			<Sparkles />
			<input
				maxLength={1000}
				placeholder={placeholder}
				aria-label="Ask your library"
				disabled={busy}
				value={q}
				onChange={(e) => set(e.target.value)}
			/>
			<button type="submit" className="primary round" aria-label="Ask" disabled={busy || !q.trim()}>
				{busy ? <LoaderCircle className="spin" /> : <ArrowUp />}
			</button>
		</form>
	);
}
export function useActions() {
	const utils = trpc.useUtils();
	return {
		onError: (error: { message: string }) => {
			toast.error(error.message);
		},
		onSuccess: () => {
			toast.success("Saved");
			void utils.invalidate();
		},
	};
}
export function download(file: { filename: string; content: string }) {
	const a = document.createElement("a");
	a.href = URL.createObjectURL(new Blob([file.content], { type: "text/plain;charset=utf-8" }));
	a.download = file.filename;
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function Action({
	run,
	children,
	primary = false,
	confirm,
	disabled,
}: {
	run: () => Promise<unknown>;
	children: ReactNode;
	primary?: boolean;
	confirm?: string;
	disabled?: boolean;
}) {
	const [busy, set] = useState(false);
	return (
		<button
			type="button"
			className={primary ? "primary" : ""}
			disabled={disabled || busy}
			onClick={async () => {
				if (confirm && !window.confirm(confirm)) return;
				set(true);
				try {
					await run();
				} catch (e) {
					toast.error(e instanceof Error ? e.message : "Could not complete this action");
				} finally {
					set(false);
				}
			}}
		>
			{busy ? <LoaderCircle className="spin" /> : null}
			{children}
		</button>
	);
}
