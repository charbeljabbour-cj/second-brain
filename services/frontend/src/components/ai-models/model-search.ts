export interface SearchableModelOption {
	readonly id: string;
	readonly name: string;
}

export function filterModelOptions<T extends SearchableModelOption>(
	models: readonly T[],
	search: string,
): readonly T[] {
	const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
	if (terms.length === 0) return models;

	return models.filter((model) => {
		const searchableText = `${model.name} ${model.id}`.toLowerCase();
		return terms.every((term) => searchableText.includes(term));
	});
}
