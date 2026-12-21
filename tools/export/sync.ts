//Delta sync of one collection, for a reader holding a user's own ID token.
//
//The shape follows docs/corpus-sync-design.md, scaled down to a batch job:
//
//- The durable copy is a local cache of raw REST documents. Every run emits
//  the FULL set from it (the downstream connector treats a missing card as
//  deleted), but reads from Firestore only what changed.
//- The cursor is `updated` (bumped by content edits, tag changes and
//  publish/unpublish). The watermark is the server's readTime of the query
//  that established the cache state — never the local wall clock, and never
//  max(updated) over a multi-page scan (a later page can carry a newer
//  `updated` than an edit that landed behind an earlier page's cursor). Each
//  delta re-reads a small overlap behind the watermark.
//- Deletions arrive as tombstones, for a user allowed to read them. Every
//  run then checks count(collection query) against the cache: the delta
//  cannot see a card leave a published-only reader's view (an unpublish makes
//  it unreadable), nor a console delete, so any disagreement forces a full
//  re-read.
//- The delta query is deliberately broader than the collection (all cards,
//  or all published cards, changed since W) and membership is decided
//  client-side. That keeps it on indexes that already exist — (published,
//  updated) and single-field updated — instead of needing one composite per
//  tag/type combination, and it is how a card that LEFT the collection (a tag
//  removed, a type changed) is noticed and dropped.
//
//Fields exempt from the `updated` bump (star/thread counts, updated_message,
//tweet counters; see the registry at the end of corpus-sync-design.md) drift
//in the cache until the card's next real edit or the periodic full refresh.

import {
	Card,
} from '../../shared/types.js';

import {
	CARDS_COLLECTION,
	TAGS_COLLECTION,
	TOMBSTONES_COLLECTION,
} from '../../shared/collection-constants.js';

import {
	FirestoreReader,
	FirestoreRestError,
	RestDocument,
	FieldFilter,
	StructuredQuery,
	buildQuery,
	decodeDocument,
	documentID,
	fieldFilter,
	parseRFC3339,
	RestTimestamp,
} from './firestore-rest.js';

import {
	ParsedCollection,
	cardMatchesCollection,
	filterByAdditionalTags,
	tagIDForSlug,
} from './collection.js';

import {
	TagIndex,
} from './serialize.js';

//What the signed-in user may read. 'all': the user may run an unfiltered
//cards query (admin, edit, editCard or viewUnpublished) and read tombstones.
//'published': only published cards are readable.
export type ReadScope = 'all' | 'published';

export const CACHE_VERSION = 1;

export interface SyncCache {
	version: number;
	//Everything the cached set depends on. A mismatch discards the cache.
	signature: string;
	//RFC 3339 (nanosecond) server times. See the header comment.
	cardsWatermark: string;
	tombstonesWatermark: string;
	//Wall-clock ISO time of the last full read: only paces the periodic full
	//refresh, never a sync cursor.
	lastFullSync: string;
	tagIDs: string[];
	//Every document of the server-side collection query (before the
	//client-side additional-tag filter), keyed by ID.
	cards: Record<string, RestDocument>;
}

export interface SyncOptions {
	scope: ReadScope;
	//The parsed collection, already resolved against the tag index.
	parsed: ParsedCollection;
	tagIndex: TagIndex;
	signature: string;
	now: Date;
	//How far behind the watermark each delta re-reads.
	overlapMs: number;
	//Do a full re-read at least this often, to refresh fields exempt from
	//the `updated` bump. 0 disables.
	fullRefreshMs: number;
	log?: (message: string) => void;
}

export type SyncMode = 'full' | 'delta';

export interface SyncResult {
	cache: SyncCache;
	mode: SyncMode;
	//Why a full read happened (or '' for a delta that passed the gate).
	fullReason: string;
	changed: number;
	removed: number;
}

export class ScopeError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ScopeError';
	}
}

//Permission keys that let a user list unpublished cards and read tombstones
//(firestore.TEMPLATE.rules: userMayViewUnpublished, tombstones read).
const FULL_SCOPE_PERMISSIONS = ['admin', 'edit', 'editCard', 'viewUnpublished'];

//The scope a user's own permissions/{uid} document grants (rules allow a
//user to read their own). It is not the whole answer: the rules' getPermissions
//unions it with the deployment's user-type permissions (config
//permissions.all / signed_in / ...), which a client cannot read. See
//resolveReadScope.
export const readScopeFromPermissions = (permissions: Record<string, unknown> | null): ReadScope => {
	if (!permissions) return 'published';
	return FULL_SCOPE_PERMISSIONS.some(key => permissions[key] === true) ? 'all' : 'published';
};

//The query whose admission IS the 'all' scope: an unfiltered cards list,
//which the rules admit only via userMayViewUnpublished's permission-based
//disjuncts (the per-card author/editCard disjuncts cannot be proven for an
//unfiltered query). One document, one billed read.
export const scopeProbeQuery = (): StructuredQuery => ({ ...buildQuery(CARDS_COLLECTION, []), limit: 1 });

//The user's scope: from their permissions document when it grants full
//scope outright; otherwise from a one-read probe, so a deployment that grants
//viewUnpublished by user type is honoured exactly as the rules honour it.
export const resolveReadScope = async (reader: FirestoreReader, permissions: Record<string, unknown> | null): Promise<ReadScope> => {
	if (readScopeFromPermissions(permissions) === 'all') return 'all';
	try {
		await reader.runQueryPage(scopeProbeQuery());
		return 'all';
	} catch (err) {
		if (err instanceof FirestoreRestError && err.status === 403) return 'published';
		throw err;
	}
};

//The collection as this reader can actually see it: a published-only reader
//asking for "everything" gets the published subset.
export const effectiveCollection = (parsed: ParsedCollection, scope: ReadScope): ParsedCollection => {
	if (scope === 'all') return parsed;
	if (parsed.publishedFilter === 'unpublished') {
		throw new ScopeError('This connector key\'s account can only see published cards, but the collection asks for unpublished ones.');
	}
	return { ...parsed, publishedFilter: 'published' };
};

//The server-side collection query: everything but the additional tags.
export const collectionFilters = (parsed: ParsedCollection, tagIndex: TagIndex): FieldFilter[] => {
	const filters: FieldFilter[] = [];
	if (parsed.publishedFilter === 'published') filters.push(fieldFilter('published', 'EQUAL', { booleanValue: true }));
	else if (parsed.publishedFilter === 'unpublished') filters.push(fieldFilter('published', 'EQUAL', { booleanValue: false }));
	if (parsed.typeFilter) filters.push(fieldFilter('card_type', 'EQUAL', { stringValue: parsed.typeFilter }));
	if (parsed.tagFilters.length > 0) {
		const tagID = tagIDForSlug(parsed.tagFilters[0], tagIndex);
		if (tagID) filters.push(fieldFilter('tags', 'ARRAY_CONTAINS', { stringValue: tagID }));
	}
	return filters;
};

//The delta query: every card (or every published card, for a reader who may
//see no others) changed since the bound.
export const deltaQuery = (scope: ReadScope, bound: RestTimestamp): StructuredQuery => {
	const filters: FieldFilter[] = [];
	if (scope === 'published') filters.push(fieldFilter('published', 'EQUAL', { booleanValue: true }));
	filters.push(fieldFilter('updated', 'GREATER_THAN', { timestampValue: bound.toRFC3339() }));
	const query = buildQuery(CARDS_COLLECTION, filters);
	query.orderBy = [{ field: { fieldPath: 'updated' }, direction: 'ASCENDING' }];
	return query;
};

export const tombstonesQuery = (bound: RestTimestamp): StructuredQuery => {
	const query = buildQuery(TOMBSTONES_COLLECTION, [fieldFilter('deleted', 'GREATER_THAN', { timestampValue: bound.toRFC3339() })]);
	query.orderBy = [{ field: { fieldPath: 'deleted' }, direction: 'ASCENDING' }];
	return query;
};

const subtractMs = (ts: RestTimestamp, ms: number): RestTimestamp => {
	const NANOS_PER_SECOND = BigInt(1000000000);
	const totalNanos = BigInt(ts.seconds) * NANOS_PER_SECOND + BigInt(ts.nanoseconds) - BigInt(ms) * BigInt(1000000);
	let seconds = totalNanos / NANOS_PER_SECOND;
	let nanos = totalNanos % NANOS_PER_SECOND;
	if (nanos < BigInt(0)) {
		seconds -= BigInt(1);
		nanos += NANOS_PER_SECOND;
	}
	return new RestTimestamp(Number(seconds), Number(nanos));
};

const later = (a: string, b: string): string => {
	if (!a) return b;
	if (!b) return a;
	return parseRFC3339(a).compare(parseRFC3339(b)) >= 0 ? a : b;
};

const fullRead = async (reader: FirestoreReader, options: SyncOptions, reason: string): Promise<SyncResult> => {
	options.log?.(`Full read (${reason}).`);
	const query = buildQuery(CARDS_COLLECTION, collectionFilters(options.parsed, options.tagIndex));
	const { documents, readTime } = await reader.runQuery(query);
	const cards: Record<string, RestDocument> = {};
	for (const doc of documents) cards[documentID(doc)] = doc;
	return {
		cache: {
			version: CACHE_VERSION,
			signature: options.signature,
			//Anything committed after the first page's read time has an
			//`updated` later than it; anything committed before it is in
			//this result set.
			cardsWatermark: readTime,
			tombstonesWatermark: readTime,
			lastFullSync: options.now.toISOString(),
			tagIDs: [...options.tagIndex.keys()],
			cards,
		},
		mode: 'full',
		fullReason: reason,
		changed: documents.length,
		removed: 0,
	};
};

//The collection as the server-side query expresses it: every tag filter
//after the first is applied client-side at output.
export const serverSideCollection = (parsed: ParsedCollection): ParsedCollection => ({ ...parsed, tagFilters: parsed.tagFilters.slice(0, 1) });

//Why the cache cannot seed a delta, or '' if it can.
export const cacheUnusableReason = (cache: SyncCache | null, options: SyncOptions): string => {
	if (!cache) return 'no local cache';
	if (cache.version !== CACHE_VERSION) return 'cache format changed';
	if (cache.signature !== options.signature) return 'collection, account or permissions changed';
	if (!cache.cardsWatermark) return 'cache has no watermark';
	if (options.fullRefreshMs > 0) {
		const last = Date.parse(cache.lastFullSync);
		if (isNaN(last) || options.now.getTime() - last >= options.fullRefreshMs) return 'periodic full refresh';
	}
	return '';
};

export const syncCollection = async (reader: FirestoreReader, previous: SyncCache | null, options: SyncOptions): Promise<SyncResult> => {
	const unusable = cacheUnusableReason(previous, options);
	if (unusable || !previous) return fullRead(reader, options, unusable);

	const cards: Record<string, RestDocument> = { ...previous.cards };
	let removed = 0;
	let changed = 0;
	let tombstonesWatermark = previous.tombstonesWatermark;

	//Tombstones before the delta: a card deleted and then recreated under the
	//same ID must end up present, and the recreation's `updated` is later
	//than the deletion.
	if (options.scope === 'all') {
		const bound = subtractMs(parseRFC3339(previous.tombstonesWatermark || previous.cardsWatermark), options.overlapMs);
		const { documents, readTime } = await reader.runQuery(tombstonesQuery(bound));
		for (const doc of documents) {
			const id = documentID(doc);
			if (cards[id]) {
				delete cards[id];
				removed++;
			}
		}
		tombstonesWatermark = later(tombstonesWatermark, readTime);
	}

	const bound = subtractMs(parseRFC3339(previous.cardsWatermark), options.overlapMs);
	const { documents, readTime } = await reader.runQuery(deltaQuery(options.scope, bound));
	for (const doc of documents) {
		const id = documentID(doc);
		const card = decodeDocument<Card>(doc);
		//Membership in the SERVER-side query (first tag only): the cache holds
		//that set, and the count gate counts it. The additional tags are
		//applied at output (cardsForOutput).
		if (cardMatchesCollection(card, serverSideCollection(options.parsed), options.tagIndex)) {
			//The overlap re-reads recent cards; count only real changes.
			if (!cards[id] || JSON.stringify(cards[id].fields) !== JSON.stringify(doc.fields)) changed++;
			cards[id] = doc;
		} else if (cards[id]) {
			delete cards[id];
			removed++;
		}
	}

	const cache: SyncCache = {
		...previous,
		cardsWatermark: later(previous.cardsWatermark, readTime),
		tombstonesWatermark,
		cards,
	};

	//The gate: the server's count of the collection query must equal the
	//cache. Counted after the delta, so an edit landing in between can only
	//cause a spurious (safe) full read, never a silently wrong cache.
	const serverCount = await reader.count(buildQuery(CARDS_COLLECTION, collectionFilters(options.parsed, options.tagIndex)));
	const localCount = Object.keys(cards).length;
	if (serverCount !== localCount) {
		return fullRead(reader, options, `count gate: server has ${serverCount}, cache has ${localCount}`);
	}

	return { cache, mode: 'delta', fullReason: '', changed, removed };
};

//The cards to emit: every cached card that passes the client-side
//additional-tag filter, decoded, in document-ID order (the order a
//server-side equality query returns, and so the order dump.ts writes).
export const cardsForOutput = (cache: SyncCache, parsed: ParsedCollection, tagIndex: TagIndex): Card[] => {
	const ids = Object.keys(cache.cards).sort(compareDocumentIDs);
	const cards = ids.map(id => decodeDocument<Card>(cache.cards[id]));
	return filterByAdditionalTags(cards, parsed, tagIndex);
};

//Firestore orders document IDs by their UTF-8 bytes; JS string comparison is
//by UTF-16 code units, which disagrees only for astral-plane characters.
export const compareDocumentIDs = (a: string, b: string): number => {
	const ab = Buffer.from(a, 'utf8');
	const bb = Buffer.from(b, 'utf8');
	return Buffer.compare(ab, bb);
};

//--- Tags ---

//The tag index, refreshed only when it may have changed: a count() gate
//(one billed read) instead of re-listing every tag every run. Re-listed when
//the count differs, when there is no cached list, or when a caller knows of a
//tag ID the cached list lacks.
export const syncTagIndex = async (reader: FirestoreReader, cachedTagIDs: string[] | null, mustInclude: string[] = []): Promise<{ tagIndex: TagIndex, relisted: boolean }> => {
	let ids = cachedTagIDs;
	let relisted = false;
	const missing = ids ? mustInclude.some(id => !ids?.includes(id)) : true;
	if (!ids || missing || (await reader.count(buildQuery(TAGS_COLLECTION, []))) !== ids.length) {
		const query = buildQuery(TAGS_COLLECTION, []);
		query.select = { fields: [{ fieldPath: '__name__' }] };
		const { documents } = await reader.runQuery(query);
		ids = documents.map(documentID).sort(compareDocumentIDs);
		relisted = true;
	}
	const tagIndex: TagIndex = new Map();
	for (const id of ids) tagIndex.set(id, id);
	return { tagIndex, relisted };
};
