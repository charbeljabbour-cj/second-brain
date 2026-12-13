export type IngestModality = "audio" | "image" | "video" | "document";

const extensionMap: Record<string, IngestModality> = {
	mp3: "audio",
	wav: "audio",
	ogg: "audio",
	oga: "audio",
	flac: "audio",
	aac: "audio",
	m4a: "audio",
	opus: "audio",
	jpg: "image",
	jpeg: "image",
	png: "image",
	gif: "image",
	webp: "image",
	bmp: "image",
	svg: "image",
	tiff: "image",
	tif: "image",
	heic: "image",
	heif: "image",
	mp4: "video",
	webm: "video",
	avi: "video",
	mov: "video",
	mkv: "video",
	flv: "video",
	wmv: "video",
	m4v: "video",
	pdf: "document",
	docx: "document",
	doc: "document",
	pptx: "document",
	ppt: "document",
};

export function detectModalityFromMime(mimeType?: string | null) {
	if (!mimeType) return null;
	const lower = mimeType.toLowerCase();

	if (lower.startsWith("audio/")) return "audio" as const;
	if (lower.startsWith("image/")) return "image" as const;
	if (lower.startsWith("video/")) return "video" as const;
	if (
		lower === "application/pdf" ||
		lower === "application/msword" ||
		lower === "application/vnd.ms-powerpoint" ||
		lower.includes("wordprocessingml") ||
		lower.includes("presentationml")
	) {
		return "document" as const;
	}

	return null;
}

export function detectModalityFromUrl(url: string) {
	if (/(?:youtube\.com\/(?:watch|embed|shorts)|youtu\.be\/)/i.test(url)) {
		return "video" as const;
	}
	if (/(?:vimeo\.com\/\d+)/i.test(url)) {
		return "video" as const;
	}
	if (/(?:dailymotion\.com\/video\/)/i.test(url)) {
		return "video" as const;
	}
	if (/(?:twitch\.tv\/videos\/)/i.test(url)) {
		return "video" as const;
	}

	try {
		const pathname = new URL(url).pathname;
		const lastSegment = pathname.split("/").pop() ?? "";
		const dotIndex = lastSegment.lastIndexOf(".");
		if (dotIndex > 0) {
			const ext = lastSegment.slice(dotIndex + 1).toLowerCase();
			return extensionMap[ext] ?? null;
		}
	} catch {
		return null;
	}

	return null;
}

export function detectModalityFromFile(file: File) {
	return detectModalityFromMime(file.type) ?? detectModalityFromExtension(file.name);
}

export function detectModalityFromExtension(fileName: string) {
	const ext = fileName.split(".").pop()?.toLowerCase();
	if (!ext) return null;
	return extensionMap[ext] ?? null;
}

export function detectDocumentFormat(fileName?: string, mimeType?: string | null) {
	const lowerMime = mimeType?.toLowerCase() ?? "";
	if (lowerMime === "application/pdf") return "pdf" as const;
	if (lowerMime === "application/msword" || lowerMime.includes("wordprocessingml")) {
		return "docx" as const;
	}
	if (lowerMime === "application/vnd.ms-powerpoint" || lowerMime.includes("presentationml")) {
		return "pptx" as const;
	}

	const ext = fileName?.split(".").pop()?.toLowerCase();
	if (ext === "pdf") return "pdf" as const;
	if (ext === "doc" || ext === "docx") return "docx" as const;
	if (ext === "ppt" || ext === "pptx") return "pptx" as const;
	return undefined;
}

export function detectVideoPlatform(url: string) {
	if (/youtube\.com|youtu\.be/i.test(url)) return "youtube";
	if (/vimeo\.com/i.test(url)) return "vimeo";
	if (/dailymotion\.com/i.test(url)) return "dailymotion";
	if (/twitch\.tv/i.test(url)) return "twitch";
	return "direct";
}

export function formatFileSize(bytes: number) {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	if (bytes < 1024 * 1024 * 1024) {
		return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	}
	return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}
