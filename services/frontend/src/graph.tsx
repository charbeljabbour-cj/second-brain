import { useEffect, useRef, useState } from "react";
import ForceGraph from "react-force-graph-2d";
import { trpc } from "./lib/trpc";
import { url, Filter, Page, State, docHref, params } from "./ui";
export default function Graph() {
	const id = params().get("id");
	const overview = trpc.query.graphOverview.useQuery(
		{ nodeLimit: 360, edgeLimit: 850 },
		{ enabled: !id },
	);
	const scoped = trpc.query.graph.useQuery(
		{ focus: id ?? "", focusType: "document", depth: 2, limit: 100 },
		{ enabled: !!id },
	);
	const query = id ? scoped : overview;
	const [focus, select] = useState("");
	const [q, find] = useState("");
	const mount = useRef<HTMLDivElement>(null);
	const [width, size] = useState(500);
	useEffect(() => {
		const el = mount.current;
		if (!el) return;
		const observer = new ResizeObserver(() => size(el.clientWidth));
		observer.observe(el);
		return () => observer.disconnect();
	}, []);
	const nodes = query.data?.nodes ?? [];
	const edges = query.data?.edges ?? [];
	const selected = nodes.find((n) => n.id === focus);
	const adjacent = new Set(
		edges
			.filter((e) => [e.sourceId, e.targetId].includes(focus))
			.flatMap((e) => [e.sourceId, e.targetId]),
	);
	const shown = nodes.filter((n) => !focus || adjacent.has(n.id));
	const ids = new Set(shown.map((n) => n.id));
	return (
		<Page
			title="Knowledge graph"
			description="Choose a node to isolate its immediate connections."
			action={
				<button type="button" onClick={() => select("")}>
					Reset view
				</button>
			}
		>
			<div className="columns">
				<div className="panel">
					<div ref={mount} style={{ overflow: "hidden" }}>
						<State query={query} empty={!nodes.length && "No connected sources yet."}>
							<ForceGraph
								width={width}
								height={510}
								nodeLabel="name"
								nodeAutoColorBy="type"
								nodeRelSize={5}
								linkColor={() => "#c4cec6"}
								onNodeClick={(node) => select(String(node.id))}
								graphData={{
									nodes: shown.map((n) => ({ ...n })),
									links: edges
										.filter((e) => ids.has(e.sourceId) && ids.has(e.targetId))
										.map((e) => ({ source: e.sourceId, target: e.targetId, name: e.type })),
								}}
							/>
						</State>
					</div>
				</div>
				<div className="stack">
					<Filter onChange={find} placeholder="Find a node" />
					{selected && (
						<section className="panel">
							<h3>{selected.name}</h3>
							<a
								className="more"
								href={
									selected.type === "Document"
										? docHref(selected.id)
										: url("/search", { q: selected.name })
								}
							>
								Explore source material →
							</a>
						</section>
					)}
					<div style={{ maxHeight: 400, overflow: "auto" }}>
						{(q ? nodes : shown)
							.filter((n) => n.name.toLowerCase().includes(q.toLowerCase()))
							.map((n) => (
								<button
									type="button"
									key={n.id}
									className="plain"
									style={{ display: "flex", textAlign: "left" }}
									onClick={() => select(n.id)}
								>
									<span className="tag">{n.type}</span>
									{n.name}
								</button>
							))}
					</div>
				</div>
			</div>
		</Page>
	);
}
