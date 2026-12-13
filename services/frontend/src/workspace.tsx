import {
	BrainCircuit,
	Compass,
	Feather,
	FolderOpen,
	House,
	LibraryBig,
	Menu,
	MessageSquareText,
	Network,
	NotebookPen,
	PanelLeft,
	Plus,
	Search,
	Settings2,
	Sprout,
	X,
} from "lucide-react";
import { type ReactNode, Suspense, lazy, useEffect, useState } from "react";
import Today from "./today";
import { Busy, canLeaveEditor, go } from "./ui";

const Ask = lazy(() => import("./ask"));
const Atlas = lazy(() => import("./atlas"));
const SearchPage = lazy(() => import("./search"));
const Library = lazy(() => import("./library"));
const Capture = lazy(() => import("./capture"));
const Learning = lazy(() => import("./learning"));
const Creator = lazy(() => import("./creator"));
const Operations = lazy(() => import("./operations"));
const Graph = lazy(() => import("./graph"));
const nav = [
	{
		heading: "Workspace",
		links: [
			["/", "Today", House],
			["/ask", "Ask my brain", MessageSquareText],
			["/search", "Search", Search],
			["/documents", "Library", LibraryBig],
			["/atlas", "Knowledge Atlas", Compass],
			["/graph", "Graph", Network],
		],
	},
	{
		heading: "Personal",
		links: [
			["/recall", "Recall", BrainCircuit],
			["/projects", "Projects", FolderOpen],
			["/notebook", "Notebook", NotebookPen],
			["/creator", "Creator", Feather],
		],
	},
] as const;
const routes: Record<string, React.ComponentType> = {
	"/ask": Ask,
	"/atlas": Atlas,
	"/search": SearchPage,
	"/documents": Library,
	"/library": Library,
	"/ingest": Capture,
	"/creator": Creator,
	"/recall": Learning,
	"/projects": Learning,
	"/notebook": Learning,
	"/graph": Graph,
};
export function Workspace({ name, account }: { name: string; account?: ReactNode }) {
	const [href, setHref] = useState(location.href);
	const [mobile, setMobile] = useState(false);
	const [compact, setCompact] = useState(false);
	const path = new URL(href).pathname;
	const base = `/${path.split("/")[1]}`;
	const active = nav.flatMap((group) => [...group.links]).find(([link]) => link === base);
	const View = routes[base] ?? Operations;
	useEffect(() => {
		const update = () => {
			if (!canLeaveEditor()) {
				window.history.replaceState(null, "", href);
				return;
			}
			setMobile(false);
			setHref(location.href);
			window.scrollTo(0, 0);
		};
		const click = (e: MouseEvent) => {
			if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0)
				return;
			const a = e.target instanceof Element ? e.target.closest("a") : null;
			if (!a || a.target || a.download || a.origin !== location.origin || a.hash) return;
			e.preventDefault();
			go(a.href);
		};
		const key = (e: KeyboardEvent) => {
			if (e.key === "Escape") setMobile(false);
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
				e.preventDefault();
				go("/search");
			}
		};
		window.addEventListener("popstate", update);
		document.addEventListener("click", click);
		window.addEventListener("keydown", key);
		return () => {
			window.removeEventListener("popstate", update);
			document.removeEventListener("click", click);
			window.removeEventListener("keydown", key);
		};
	}, [href]);
	const title = active?.[1] ?? (base === "/ingest" ? "Add source" : "Operations");
	useEffect(() => {
		document.title = `${title} · Second Brain`;
	}, [title]);
	return (
		<div className={`shell ${mobile ? "open" : ""} ${compact ? "compact" : ""}`}>
			{mobile && (
				<button
					type="button"
					aria-label="Dismiss navigation"
					className="shade"
					onClick={() => setMobile(false)}
				/>
			)}
			<aside>
				<div className="brand">
					<a href="/">
						<img src="/brain.svg?v=a5e07f4a" alt="" />
						Second Brain
					</a>
					<button
						type="button"
						className="plain mobile"
						onClick={() => setMobile(false)}
						aria-label="Close navigation"
					>
						<X />
					</button>
				</div>
				{nav.map((group) => (
					<nav key={group.heading}>
						<small>{group.heading}</small>
						{group.links.map(([link, text, Icon]) => (
							<a key={link} href={link} aria-current={base === link ? "page" : undefined}>
								<Icon />
								{text}
								{link === "/search" && <kbd>⌘ K</kbd>}
							</a>
						))}
					</nav>
				))}
				<footer>
					<nav>
						<a href="/settings" aria-current={!active && base !== "/ingest" ? "page" : undefined}>
							<Settings2 />
							Operations
						</a>
					</nav>
					<div className="account">
						{account ?? (
							<span className="avatar">
								<Sprout />
							</span>
						)}
						<div>
							<strong>{name || "My workspace"}</strong>
							<p>Personal library</p>
						</div>
					</div>
				</footer>
			</aside>
			<main>
				<div className="topbar">
					<div className="row">
						<button
							type="button"
							className="plain desktop"
							aria-label="Toggle sidebar"
							onClick={() => setCompact(!compact)}
						>
							<PanelLeft />
						</button>
						<button
							type="button"
							className="plain mobile"
							aria-label="Menu"
							onClick={() => setMobile(true)}
						>
							<Menu />
						</button>
						<span className="divider" />
						<span>{title}</span>
					</div>
					<div className="row">
						<a className="plain" aria-label="Find in library" href="/search">
							<Search />
						</a>
						<a className="btn primary" href="/ingest">
							<Plus />
							Add source
						</a>
					</div>
				</div>
				<div className="content" key={href}>
					<Suspense fallback={<Busy />}>{base === "/" ? <Today name={name} /> : <View />}</Suspense>
				</div>
			</main>
		</div>
	);
}
