import { useState } from "react";
import { useGetAuthToken } from "./lib/auth-context";
import {
	type IngestModality,
	detectDocumentFormat,
	detectModalityFromFile,
	detectModalityFromUrl,
	detectVideoPlatform,
} from "./lib/media";
import { trpc } from "./lib/trpc";
import { uploadFile } from "./lib/uploads";
import { Action, Page, go, useActions } from "./ui";
export default function Capture() {
	const [mode, choose] = useState("Upload");
	const [link, setLink] = useState("");
	const [file, setFile] = useState<File>();
	const [title, setTitle] = useState("");
	const [caption, setCaption] = useState("");
	const [kind, setKind] = useState<IngestModality>("document");
	const [readerMode, setReaderMode] = useState<"manual_tag" | "automatic_tag">("manual_tag");
	const [days, setDays] = useState(30);
	const token = useGetAuthToken();
	const ingest = trpc.mediaIngest.ingestMedia.useMutation(useActions());
	const reader = trpc.ingest.triggerReaderSync.useMutation(useActions());
	const highlights = trpc.ingest.syncHighlights.useMutation(useActions());
	const upload = mode === "Upload";
	async function save() {
		const item = upload && file ? await uploadFile(file, token) : null;
		const fileUrl = item?.fileUrl ?? link.trim();
		if (!/^https?:\/\//i.test(fileUrl)) throw new Error("Enter a valid HTTP or HTTPS URL");
		await ingest.mutateAsync({
			fileUrl,
			modality: kind,
			title: title.trim() || item?.fileName || fileUrl,
			source: "web",
			caption: caption || undefined,
			fileName: item?.fileName,
			mimeType: item?.mimeType,
			...(kind === "video" && { videoPlatform: item ? "direct" : detectVideoPlatform(fileUrl) }),
			...(kind === "document" && {
				documentFormat: detectDocumentFormat(item?.fileName ?? fileUrl, item?.mimeType),
			}),
		});
		go("/documents");
	}
	return (
		<Page
			title="Add source"
			description="Capture a source once. Your library will extract, connect and index it."
		>
			<div className="tabs">
				{["Upload", "Media URL", "Reader", "Readwise highlights"].map((m) => (
					<button
						type="button"
						key={m}
						aria-pressed={m === mode}
						onClick={() => {
							choose(m);
							setKind(
								m === "Upload"
									? file
										? (detectModalityFromFile(file) ?? "document")
										: "document"
									: (detectModalityFromUrl(link) ?? "video"),
							);
						}}
					>
						{m}
					</button>
				))}
			</div>
			<section className="panel" style={{ maxWidth: 720 }}>
				{mode === "Reader" ? (
					<>
						<h2>Sync Reader</h2>
						<p>
							New and Later items tagged for this library will be queued. Videos go to the video
							queue.
						</p>
						<select
							aria-label="Tag"
							value={readerMode}
							onChange={(e) =>
								setReaderMode(e.target.value === "manual_tag" ? "manual_tag" : "automatic_tag")
							}
						>
							<option value="manual_tag">Manual · msb:manual-trigger</option>
							<option value="automatic_tag">Automatic · msb:new</option>
						</select>
						<Action
							primary
							run={() =>
								reader.mutateAsync({
									mode: readerMode,
									locations: ["new", "later"],
									withHtmlContent: true,
									deferVideosToQueue: true,
								})
							}
						>
							Queue sync
						</Action>
					</>
				) : mode === "Readwise highlights" ? (
					<>
						<label>
							Recent days
							<input
								type="number"
								min="1"
								max="3650"
								value={days}
								onChange={(e) => setDays(Number(e.target.value))}
							/>
						</label>
						<Action
							disabled={days < 1 || days > 3650}
							primary
							run={() =>
								highlights.mutateAsync({
									fullResync: false,
									updatedAfter: new Date(Date.now() - days * 86400000),
								})
							}
						>
							Sync recent highlights
						</Action>
						<Action
							confirm="Resync all Readwise highlights?"
							run={() => highlights.mutateAsync({ fullResync: true })}
						>
							Full sync
						</Action>
					</>
				) : (
					<>
						{upload ? (
							<label>
								File · up to 250 MB
								<input
									type="file"
									onChange={(e) => {
										const f = e.target.files?.[0];
										setFile(f);
										if (f) setKind(detectModalityFromFile(f) ?? "document");
									}}
								/>
								{file?.name}
							</label>
						) : (
							<label>
								Direct media or document URL
								<input
									type="url"
									placeholder="https://"
									value={link}
									onChange={(e) => {
										setLink(e.target.value);
										setKind(detectModalityFromUrl(e.target.value) ?? kind);
									}}
								/>
							</label>
						)}
						<label>
							Content type
							<select value={kind} onChange={(e) => setKind(e.target.value as IngestModality)}>
								{["document", "video", "image", "audio"].map((m) => (
									<option key={m}>{m}</option>
								))}
							</select>
						</label>
						<label>
							Title
							<input
								value={title}
								placeholder="Optional"
								onChange={(e) => setTitle(e.target.value)}
							/>
						</label>
						<label>
							Context
							<textarea value={caption} onChange={(e) => setCaption(e.target.value)} />
						</label>
						<Action disabled={upload ? !file : !link.trim()} primary run={save}>
							Add to library
						</Action>
					</>
				)}
			</section>
		</Page>
	);
}
