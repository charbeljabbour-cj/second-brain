export function formatRelativeTime(date: string | Date): string {
	const now = new Date();
	const d = typeof date === "string" ? new Date(date) : date;
	const diffMs = now.getTime() - d.getTime();
	const seconds = Math.floor(diffMs / 1000);
	const minutes = Math.floor(seconds / 60);
	const hours = Math.floor(minutes / 60);
	const days = Math.floor(hours / 24);

	if (seconds < 60) return "just now";
	if (minutes < 60) return `${minutes}m ago`;
	if (hours < 24) return `${hours}h ago`;
	if (days < 7) return `${days}d ago`;
	if (days < 30) return `${Math.floor(days / 7)}w ago`;
	return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
