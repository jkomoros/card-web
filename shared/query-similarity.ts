//The pure part of "cards similar to a free-text query" (#685). It lives in
//shared/ for the same reason reindex-paging.ts does: CI builds only the root
//and shared/, never functions/node_modules, and importing embeddings.ts
//initializes Firebase, OpenAI and Qdrant at load. The callable
//(functions/src/embeddings.ts similarCardsForQuery) and the client filter
//(src/filters.ts similar-to-query) both read their limits and their key from
//here, so the two sides cannot disagree about what a legal query is.

//Longer than any search box query, far shorter than the embedding model's
//input limit (8k tokens). The cap exists because every call is a paid
//embedding: a caller with AI permission should not be able to send a novel.
export const MAX_QUERY_SIMILARITY_LENGTH = 1000;

//How many neighbours the callable returns. Similar-cards for a key card asks
//Qdrant for 500 because its result is a SORT over a collection; a query's
//result IS the collection, and past the first hundred the scores are noise.
//It also bounds the visibility check's document reads for a caller who may
//not see unpublished cards.
export const QUERY_SIMILARITY_RESULT_LIMIT = 100;

//The same whitespace the find box would type; collapsing it means "systems
//thinking" and "systems  thinking " are one embedding call and one cache key.
export const normalizeSimilarityQuery = (query : unknown) : string => {
	if (typeof query !== 'string') return '';
	return query.replace(/\s+/g, ' ').trim();
};

export type QuerySimilarityRequestValidation = {
	ok: true,
	query: string,
	cardType: string
} | {
	ok: false,
	error: string
};

//knownCardTypes is passed in (CARD_TYPE_CONFIGURATION's keys) rather than
//imported, to keep this module import-free.
export const validateQuerySimilarityRequest = (data : unknown, knownCardTypes : readonly string[], defaultCardType : string) : QuerySimilarityRequestValidation => {
	if (!data || typeof data !== 'object') return {ok: false, error: 'No request data'};
	const record = data as Record<string, unknown>;
	if (typeof record.query !== 'string') return {ok: false, error: 'query must be a string'};
	//Length is checked on what was SENT, before normalizing: a megabyte of
	//spaces is still a megabyte the function had to receive and scan.
	if (record.query.length > MAX_QUERY_SIMILARITY_LENGTH * 4) return {ok: false, error: `query is longer than ${MAX_QUERY_SIMILARITY_LENGTH} characters`};
	const query = normalizeSimilarityQuery(record.query);
	if (!query) return {ok: false, error: 'query is empty'};
	if (query.length > MAX_QUERY_SIMILARITY_LENGTH) return {ok: false, error: `query is longer than ${MAX_QUERY_SIMILARITY_LENGTH} characters`};
	let cardType = defaultCardType;
	if (record.card_type !== undefined && record.card_type !== '') {
		if (typeof record.card_type !== 'string' || !knownCardTypes.includes(record.card_type)) return {ok: false, error: `Unknown card_type: ${String(record.card_type)}`};
		cardType = record.card_type;
	}
	return {ok: true, query, cardType};
};

//The query is embedded as the BODY of a faux card of the requested type (the
//issue's design): the embedding text then carries the same date-and-type
//suffix every stored card's does, so a query for a concept leans toward
//concept cards. The body is HTML to the extraction pipeline, so the query is
//escaped and the pipeline's innerText gives back exactly what was typed.
export const escapeQueryForCardBody = (query : string) : string => query
	.replace(/&/g, '&amp;')
	.replace(/</g, '&lt;')
	.replace(/>/g, '&gt;');

//The fields of a card document the visibility check reads, and the shape the
//Admin SDK returns them in (a field mask). Mirrors the read rule on
//cards/{card} in firestore.TEMPLATE.rules:
//  published == true || userMayViewUnpublished()
//where userMayViewUnpublished is a privileged permission, OR the caller is
//in the card's permissions.editCard, OR the caller is its author.
export type CardVisibilityFields = {
	published?: unknown,
	author?: unknown,
	permissions?: unknown
};

export const CARD_VISIBILITY_FIELD_MASK = ['published', 'author', 'permissions'] as const;

//The permission keys that let a user read every unpublished card (Rules:
//getPermissions(['edit', 'editCard', 'viewUnpublished']), plus admin).
//
//FAILS CLOSED on one input the Rules also consult: the per-user-TYPE
//permissions composed from config (all / anonymous / signed-in / domain).
//The functions have no copy of that config; a deployment that grants
//viewUnpublished to every signed-in user would see its unpublished cards
//filtered out of query results here for a non-admin caller with remoteAI —
//fewer results than they could read, never more.
//
//The one input it does NOT fail closed on is the rule's userMayViewApp(): a
//caller with remoteAI but no viewApp would get published neighbours the Rules
//would refuse them. viewApp is a default user-type permission (it lets anyone
//read published cards before signing in; config.SAMPLE.json grants it to
//all), so only a deployment that withholds it from a remoteAI user is
//affected, and only for PUBLISHED cards. Noted, not guarded: the functions
//have no copy of the user-type config to check it against.
export const PERMISSIONS_THAT_VIEW_ALL_UNPUBLISHED = ['admin', 'edit', 'editCard', 'viewUnpublished'] as const;

export const permissionsViewAllUnpublished = (permissions : Record<string, unknown> | null | undefined) : boolean => {
	if (!permissions) return false;
	return PERMISSIONS_THAT_VIEW_ALL_UNPUBLISHED.some(key => Boolean(permissions[key]));
};

export const cardVisibleToViewer = (card : CardVisibilityFields | null | undefined, uid : string) : boolean => {
	if (!card) return false;
	if (card.published === true) return true;
	if (!uid) return false;
	if (card.author === uid) return true;
	const permissions = card.permissions;
	if (permissions && typeof permissions === 'object') {
		const editors = (permissions as Record<string, unknown>).editCard;
		if (Array.isArray(editors) && editors.includes(uid)) return true;
	}
	return false;
};

//THE CLIENT CACHE KEY. Query results ride in the same similarity map as a key
//card's (data.cardSimilarity), keyed by this string instead of a card id, so
//they reach the corpus worker, re-key its subscriptions and expire under the
//same bound with no plumbing of their own. The prefix cannot collide with a
//card id (ids are [a-zA-Z0-9-_]; slugs likewise) and makes the key
//self-describing for the fetch path, which routes on it.
export const QUERY_SIMILARITY_KEY_PREFIX = '?query/';

export const querySimilarityKey = (query : string, cardType : string) : string => QUERY_SIMILARITY_KEY_PREFIX + cardType + '/' + normalizeSimilarityQuery(query);

export const isQuerySimilarityKey = (key : string) : boolean => key.startsWith(QUERY_SIMILARITY_KEY_PREFIX);

export const parseQuerySimilarityKey = (key : string) : {query : string, cardType : string} | null => {
	if (!isQuerySimilarityKey(key)) return null;
	const rest = key.slice(QUERY_SIMILARITY_KEY_PREFIX.length);
	const slash = rest.indexOf('/');
	if (slash < 0) return null;
	return {cardType: rest.slice(0, slash), query: rest.slice(slash + 1)};
};

//An asker epoch: a number that changes whenever the asker does (a new
//permissions object, or a new uid), for versioning an in-flight query so an
//answer fetched for one asker is never cached for the next. Identity, not
//deep equality: permissions arrive as a fresh object on every snapshot, and a
//spurious new epoch costs one re-ask, while a missed one leaks an answer.
export const createAskerEpoch = () : ((permissions : unknown, uid : string) => number) => {
	let epoch = 0;
	let lastPermissions : unknown = undefined;
	let lastUid : string | undefined = undefined;
	return (permissions : unknown, uid : string) : number => {
		if (permissions !== lastPermissions || uid !== lastUid) {
			lastPermissions = permissions;
			lastUid = uid;
			epoch++;
		}
		return epoch;
	};
};
