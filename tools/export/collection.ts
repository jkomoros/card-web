//Collection-URL parsing for the export tools: the supported subset of the
//app's collection grammar, via the app's own deserializeCollectionURL so the
//two never disagree about what a URL means.

import {
	deserializeCollectionURL,
} from '../../shared/collection_description_base.js';

import {
	Card,
} from '../../shared/types.js';

import {
	TagIndex,
} from './serialize.js';

export interface ParsedCollection {
	publishedFilter: 'published' | 'unpublished' | null;
	typeFilter: string | null;
	tagFilters: string[];
}

export class UnsupportedFiltersError extends Error {
	readonly filters: string[];
	constructor(filters: string[]) {
		super(`Unsupported filters: ${filters.join(', ')}\nSupported: published, unpublished, type-<name>, <tag-name>`);
		this.name = 'UnsupportedFiltersError';
		this.filters = filters;
	}
}

export const normalizeCollectionURL = (url: string): string => {
	let normalized = url.replace(/^\/c\//, '').replace(/^c\//, '');
	if (!normalized.endsWith('/')) normalized += '/';
	return normalized;
};

//Throws UnsupportedFiltersError (whose message is the two lines dump.ts has
//always printed) for any filter outside the supported subset.
export const parseCollectionFilters = (
	collectionUrl: string,
	validTagSlugs: Set<string>,
): ParsedCollection => {
	const normalized = normalizeCollectionURL(collectionUrl);
	const parsed = deserializeCollectionURL(normalized, {}, {});

	const result: ParsedCollection = {
		publishedFilter: null,
		typeFilter: null,
		tagFilters: [],
	};
	const unsupported: string[] = [];

	for (const filter of parsed.filters) {
		if (filter === 'published') result.publishedFilter = 'published';
		else if (filter === 'unpublished') result.publishedFilter = 'unpublished';
		else if (filter.startsWith('type-')) result.typeFilter = filter.replace('type-', '');
		else if (validTagSlugs.has(filter)) result.tagFilters.push(filter);
		else unsupported.push(filter);
	}

	if (unsupported.length > 0) throw new UnsupportedFiltersError(unsupported);

	return result;
};

//The tag ID for a slug, or '' if none.
export const tagIDForSlug = (slug: string, tagIndex: TagIndex): string => {
	for (const [id, s] of tagIndex.entries()) {
		if (s === slug) return id;
	}
	return '';
};

//The tag IDs that must be checked client-side: every tag filter after the
//first (Firestore allows one array-contains per query).
export const additionalTagIDs = (parsed: ParsedCollection, tagIndex: TagIndex): Set<string> => {
	const additional = new Set<string>();
	for (const slug of parsed.tagFilters.slice(1)) {
		const id = tagIDForSlug(slug, tagIndex);
		if (id) additional.add(id);
	}
	return additional;
};

export const filterByAdditionalTags = (cards: Card[], parsed: ParsedCollection, tagIndex: TagIndex): Card[] => {
	if (parsed.tagFilters.length <= 1) return cards;
	const additional = additionalTagIDs(parsed, tagIndex);
	return cards.filter(c => [...additional].every(t => (c.tags || []).includes(t)));
};

//Whether a card is a member of the collection, evaluated entirely
//client-side: the same predicate the server-side query plus
//filterByAdditionalTags expresses. The delta path uses it because its
//server query is deliberately broader than the collection (see sync.ts).
export const cardMatchesCollection = (card: Card, parsed: ParsedCollection, tagIndex: TagIndex): boolean => {
	if (parsed.publishedFilter === 'published' && card.published !== true) return false;
	if (parsed.publishedFilter === 'unpublished' && card.published !== false) return false;
	if (parsed.typeFilter && card.card_type !== parsed.typeFilter) return false;
	const tags = card.tags || [];
	if (parsed.tagFilters.length > 0) {
		const first = tagIDForSlug(parsed.tagFilters[0], tagIndex);
		//dump.ts drops a first-tag constraint it cannot resolve (with a
		//warning) rather than failing; mirror that.
		if (first && !tags.includes(first)) return false;
	}
	for (const id of additionalTagIDs(parsed, tagIndex)) {
		if (!tags.includes(id)) return false;
	}
	return true;
};
