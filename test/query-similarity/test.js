/*eslint-env node, mocha, es2022*/

//Search by meaning (#685): the callable's pure half (shared/query-similarity),
//the similar-to-query filter, the find dialog's text clause, and the cache
//rule that a query's answer belongs to the asker who got it.
//
//The callable itself (functions/src/embeddings.ts similarCardsForQuery) is not
//loaded here: importing it initializes Firebase, OpenAI and Qdrant, and CI
//never installs functions/node_modules. Everything it decides — who may see a
//result, what a legal query is, what text is embedded — is in the shared
//module and tested below; the callable composes those with the I/O.

import {
	JSDOM
} from 'jsdom';

import assert from 'assert';

const dom = new JSDOM('');
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.Document = dom.window.Document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.customElements = dom.window.customElements;
globalThis.CSSStyleSheet = dom.window.CSSStyleSheet;

const shared = await import('../../shared/dist/query-similarity.js');
const libShared = await import('../../lib/shared/query-similarity.js');

const CARD_TYPES = ['content', 'section-head', 'working-notes', 'concept', 'work', 'person', 'quote'];

describe('search by meaning: request validation (#685)', () => {
	const {validateQuerySimilarityRequest, MAX_QUERY_SIMILARITY_LENGTH, normalizeSimilarityQuery} = shared;

	it('accepts a query, normalizing whitespace, and defaults the card type', () => {
		assert.deepStrictEqual(validateQuerySimilarityRequest({query: '  systems \n thinking '}, CARD_TYPES, 'content'), {ok: true, query: 'systems thinking', cardType: 'content'});
		assert.deepStrictEqual(validateQuerySimilarityRequest({query: 'x', card_type: 'concept'}, CARD_TYPES, 'content'), {ok: true, query: 'x', cardType: 'concept'});
		assert.deepStrictEqual(validateQuerySimilarityRequest({query: 'x', card_type: ''}, CARD_TYPES, 'content'), {ok: true, query: 'x', cardType: 'content'});
	});

	it('refuses what is not a query: missing, non-string, empty, whitespace only', () => {
		for (const data of [null, undefined, 'query', {}, {query: 5}, {query: ['a']}, {query: ''}, {query: ' \n\t '}]) {
			const result = validateQuerySimilarityRequest(data, CARD_TYPES, 'content');
			assert.strictEqual(result.ok, false, JSON.stringify(data));
		}
	});

	it('caps the length of what is embedded, and of what is received', () => {
		const atCap = 'a'.repeat(MAX_QUERY_SIMILARITY_LENGTH);
		assert.strictEqual(validateQuerySimilarityRequest({query: atCap}, CARD_TYPES, 'content').ok, true);
		assert.strictEqual(validateQuerySimilarityRequest({query: atCap + 'a'}, CARD_TYPES, 'content').ok, false);
		//Whitespace that normalizes away still counts against the raw cap:
		//the function had to receive it.
		assert.strictEqual(validateQuerySimilarityRequest({query: 'a' + ' '.repeat(MAX_QUERY_SIMILARITY_LENGTH * 4)}, CARD_TYPES, 'content').ok, false);
		assert.strictEqual(validateQuerySimilarityRequest({query: 'a' + ' '.repeat(MAX_QUERY_SIMILARITY_LENGTH * 2)}, CARD_TYPES, 'content').ok, true);
	});

	it('refuses an unknown card type rather than embedding text the type suffix never had', () => {
		for (const card_type of ['nope', 5, {}, 'CONTENT', '__proto__']) {
			assert.strictEqual(validateQuerySimilarityRequest({query: 'x', card_type}, CARD_TYPES, 'content').ok, false, String(card_type));
		}
	});

	it('normalizes only strings', () => {
		assert.strictEqual(normalizeSimilarityQuery(undefined), '');
		assert.strictEqual(normalizeSimilarityQuery(12), '');
		assert.strictEqual(normalizeSimilarityQuery('a\u00a0 b'), 'a b');
	});

	it('escapes the query into a card body that extracts back to exactly what was typed', async () => {
		const {escapeQueryForCardBody} = shared;
		const {innerTextForHTML} = await import('../../shared/dist/util.js');
		for (const query of ['plain words', '<b>not bold</b> & more', 'a < b > c', '&amp; literally']) {
			const body = escapeQueryForCardBody(query);
			assert.ok(!/<[a-z]/i.test(body), 'no markup survives: ' + body);
			assert.strictEqual(innerTextForHTML(body, true).trim(), query);
		}
	});
});

describe('search by meaning: who may see a result (#685)', () => {
	const {cardVisibleToViewer, permissionsViewAllUnpublished} = shared;
	const uid = 'viewer';

	it('mirrors the cards read rule: published, or the viewer authors or may edit it', () => {
		assert.strictEqual(cardVisibleToViewer({published: true}, ''), true, 'a published card is anyone\'s');
		assert.strictEqual(cardVisibleToViewer({published: true, author: 'someone'}, uid), true);
		assert.strictEqual(cardVisibleToViewer({published: false, author: uid}, uid), true, 'an author reads their own');
		assert.strictEqual(cardVisibleToViewer({published: false, author: 'x', permissions: {editCard: ['y', uid]}}, uid), true, 'a per-card editor reads it');
	});

	it('hides everything else, failing closed on malformed fields', () => {
		for (const card of [
			null,
			undefined,
			{},
			{published: false},
			{published: 'true'},
			{published: 1},
			{published: false, author: 'someone else'},
			{published: false, permissions: {editCard: 'viewer'}},
			{published: false, permissions: {editCard: {viewer: true}}},
			{published: false, permissions: {viewUnpublished: [uid]}},
			{published: false, permissions: null},
		]) {
			assert.strictEqual(cardVisibleToViewer(card, uid), false, JSON.stringify(card));
		}
		//An empty uid matches no author, even an empty one.
		assert.strictEqual(cardVisibleToViewer({published: false, author: ''}, ''), false);
		assert.strictEqual(cardVisibleToViewer({published: false, permissions: {editCard: ['']}}, ''), false);
	});

	it('lets only the privileged permissions skip the check', () => {
		for (const key of ['admin', 'edit', 'editCard', 'viewUnpublished']) {
			assert.strictEqual(permissionsViewAllUnpublished({[key]: true}), true, key);
			assert.strictEqual(permissionsViewAllUnpublished({[key]: false}), false, key + ': false');
		}
		for (const permissions of [null, undefined, {}, {remoteAI: true}, {comment: true, star: true, createCard: true}]) {
			assert.strictEqual(permissionsViewAllUnpublished(permissions), false, JSON.stringify(permissions));
		}
	});
});

describe('search by meaning: the cache key (#685)', () => {
	it('round-trips query and card type, slashes and all, and never looks like a card id', () => {
		const {querySimilarityKey, parseQuerySimilarityKey, isQuerySimilarityKey} = shared;
		const key = querySimilarityKey('  either/or  thinking ', 'concept');
		assert.deepStrictEqual(parseQuerySimilarityKey(key), {query: 'either/or thinking', cardType: 'concept'});
		assert.strictEqual(isQuerySimilarityKey(key), true);
		assert.strictEqual(isQuerySimilarityKey('c-123-abc'), false);
		assert.strictEqual(parseQuerySimilarityKey('c-123-abc'), null);
		assert.ok(!/^[a-zA-Z0-9_-]+$/.test(key));
	});

	it('is the same module in the client build as in the functions build', () => {
		assert.strictEqual(libShared.querySimilarityKey('a b', 'content'), shared.querySimilarityKey('a b', 'content'));
		assert.strictEqual(libShared.MAX_QUERY_SIMILARITY_LENGTH, shared.MAX_QUERY_SIMILARITY_LENGTH);
	});
});

describe('search by meaning: the asker epoch (#685 review)', () => {
	it('changes when the permissions object or the uid changes, and only then', () => {
		const epoch = shared.createAskerEpoch();
		const anonymous = {};
		const first = epoch(anonymous, '');
		assert.strictEqual(epoch(anonymous, ''), first, 'same asker, same epoch: a re-ask coalesces');
		const admin = {admin: true};
		const second = epoch(admin, 'u1');
		assert.notStrictEqual(second, first, 'signing in is a new asker');
		assert.notStrictEqual(epoch(admin, 'u2'), second, 'a different uid is a new asker');
		assert.notStrictEqual(epoch({admin: true}, 'u2'), epoch(admin, 'u2'), 'a new permissions snapshot is a new asker');
	});
});

describe('search by meaning: the similar-to-query filter (#685)', () => {
	let CollectionDescription;
	let filters;
	let similarityRequest;
	let config;

	const card = (id, extras) => ({
		id,
		card_type: 'content',
		title: 'Title of ' + id,
		body: '<p>Body</p>',
		section: 'main',
		tags: [],
		sort_order: 1.0,
		references: {},
		references_info: {},
		references_inbound: {},
		references_info_inbound: {},
		auto_todo_overrides: {},
		published: true,
		...extras,
	});

	const cards = {a: card('a'), b: card('b'), c: card('c'), d: card('d', {card_type: 'concept'})};
	const STABLE = {};
	const args = (cardSimilarity) => ({
		cards,
		sets: {main: ['a', 'b', 'c', 'd'], everything: ['a', 'b', 'c', 'd'], 'reading-list': []},
		filters: {},
		sections: STABLE,
		fallbacks: STABLE,
		startCards: STABLE,
		userID: '',
		randomSalt: '',
		cardSimilarity,
		editingCardSimilarity: undefined,
		keyCardID: '',
		editingCard: undefined,
		cardsSnapshot: cards,
		filtersSnapshot: {},
	});

	before(async () => {
		({CollectionDescription} = await import('../../lib/src/collection_description.js'));
		filters = await import('../../lib/src/filters.js');
		similarityRequest = await import('../../lib/src/similarity-request.js');
		config = await import('../../lib/src/config.GENERATED.SECRET.js');
	});

	it('writes and reads back a query with spaces, slashes and percent signs, defaulting the type', () => {
		const filter = filters.similarToQueryFilter('either/or 100% thinking');
		assert.match(filter, /^similar-to-query\/[^/]+\/content$/);
		const parsed = CollectionDescription.deserialize(filter + '/');
		assert.deepStrictEqual(parsed.filters, [filter], 'one clause, two arguments');
		assert.strictEqual(filters.similarToQueryFilter('x', 'concept'), 'similar-to-query/x/concept');
		assert.strictEqual(filters.similarToQueryFilter('x', 'a/b'), 'similar-to-query/x/content', 'an unknown type never reaches the URL verbatim');
	});

	it('selects exactly the neighbours in the answer, best first', () => {
		const filter = filters.similarToQueryFilter('systems thinking', 'content');
		const key = shared.querySimilarityKey('systems thinking', 'content');
		const description = new CollectionDescription('everything', [filter]);
		//'zzz' is a neighbour this viewer does not hold: it must not appear.
		const collection = description.collection(args({[key]: {b: 0.81, c: 0.9, zzz: 0.95}}));
		assert.deepStrictEqual(collection.finalSortedCards.map(c => c.id), ['c', 'b']);
		assert.strictEqual(collection.preview, false);
	});

	it('ANDs with the other clauses like any filter', () => {
		const key = shared.querySimilarityKey('x', 'content');
		const description = new CollectionDescription('everything', [filters.excludeFilter(filters.cardsFilter('a')), filters.similarToQueryFilter('x')]);
		const collection = description.collection(args({[key]: {a: 0.8, d: 0.7}}));
		assert.deepStrictEqual(collection.finalSortedCards.map(c => c.id), ['d']);
	});

	it('matches nothing on a settled empty answer (refused, invalid, or nothing near)', () => {
		const key = shared.querySimilarityKey('x', 'content');
		const collection = new CollectionDescription('everything', [filters.similarToQueryFilter('x')]).collection(args({[key]: {}}));
		assert.deepStrictEqual(collection.finalSortedCards.map(c => c.id), []);
		assert.strictEqual(collection.preview, false);
	});

	it('asks for an answer it does not hold, once per map, and says preview while it waits', () => {
		const requested = [];
		similarityRequest.setSimilarityRequestHandler((cardID) => requested.push(cardID));
		try {
			const description = new CollectionDescription('everything', [filters.similarToQueryFilter('an  unasked question', 'concept')]);
			const collection = description.collection(args({}));
			assert.deepStrictEqual(collection.finalSortedCards.map(c => c.id), []);
			if (config.QDRANT_ENABLED) {
				assert.deepStrictEqual(requested, [shared.querySimilarityKey('an unasked question', 'concept')], 'one request for four cards');
				assert.strictEqual(collection.preview, true);
			} else {
				//The CI sample config has Qdrant off: nothing to ask, and no
				//preview to hang on.
				assert.deepStrictEqual(requested, []);
				assert.strictEqual(collection.preview, false);
			}
		} finally {
			similarityRequest.setSimilarityRequestHandler(() => {});
		}
	});

	it('does not ask about an empty query', () => {
		const requested = [];
		similarityRequest.setSimilarityRequestHandler((cardID) => requested.push(cardID));
		try {
			const collection = new CollectionDescription('everything', ['similar-to-query/+/content']).collection(args({}));
			assert.deepStrictEqual(collection.finalSortedCards.map(c => c.id), []);
			assert.deepStrictEqual(requested, []);
		} finally {
			similarityRequest.setSimilarityRequestHandler(() => {});
		}
	});

	it('treats an unknown card type in a hand-typed URL as the default type', () => {
		const key = shared.querySimilarityKey('x', 'content');
		const collection = new CollectionDescription('everything', ['similar-to-query/x/nonsense']).collection(args({[key]: {a: 0.5}}));
		assert.deepStrictEqual(collection.finalSortedCards.map(c => c.id), ['a']);
	});
});

describe('search by meaning: the find dialog text clause (#685)', () => {
	let selectors;
	before(async () => {
		selectors = await import('../../lib/src/selectors.js');
	});

	it('is a word search unless search by meaning is on and permitted', () => {
		const {findTextClause} = selectors;
		assert.strictEqual(findTextClause('systems thinking', false, ''), 'query/systems+thinking');
		assert.strictEqual(findTextClause('systems thinking', true, ''), 'similar-to-query/systems+thinking/content');
		assert.strictEqual(findTextClause('', true, ''), 'query/', 'no text, nothing to embed');
	});

	it('embeds the text as the chosen card type, and a union or none as the default', () => {
		const {findTextClause} = selectors;
		assert.strictEqual(findTextClause('x', true, 'concept'), 'similar-to-query/x/concept');
		assert.strictEqual(findTextClause('x', true, 'concept+work'), 'similar-to-query/x/content');
	});
});

describe('search by meaning: reopening the find dialog (#685 review)', () => {
	it('gets back the words and the mode from a search-by-meaning collection', async () => {
		const {CollectionDescription, queryTextFromCollectionDescription, collectionDescriptionSearchesByMeaning} = await import('../../lib/src/collection_description.js');
		const {similarToQueryFilter, queryFilter} = await import('../../lib/src/filters.js');
		const byMeaning = new CollectionDescription('everything', ['has-body', similarToQueryFilter('either/or thinking', 'concept')]);
		assert.strictEqual(queryTextFromCollectionDescription(byMeaning), 'either/or thinking');
		assert.strictEqual(collectionDescriptionSearchesByMeaning(byMeaning), true);
		const byWords = new CollectionDescription('everything', ['has-body', queryFilter('either/or thinking')]);
		assert.strictEqual(queryTextFromCollectionDescription(byWords), 'either/or thinking');
		assert.strictEqual(collectionDescriptionSearchesByMeaning(byWords), false);
	});

	it('opens in the mode the action says, and resets it otherwise', async () => {
		const findReducer = (await import('../../lib/src/reducers/find.js')).default;
		const actions = await import('../../lib/src/actions.js');
		let state = findReducer(undefined, {type: actions.FIND_DIALOG_OPEN, query: 'x', cardTypeFilter: '', semanticSearch: true});
		assert.strictEqual(state.semanticSearch, true);
		state = findReducer(state, {type: actions.FIND_DIALOG_CLOSE});
		assert.strictEqual(state.semanticSearch, false);
		state = findReducer(state, {type: actions.FIND_UPDATE_SEMANTIC_SEARCH, semanticSearch: true});
		state = findReducer(state, {type: actions.FIND_DIALOG_OPEN, query: '', cardTypeFilter: ''});
		assert.strictEqual(state.semanticSearch, false, 'a plain open is a word search');
	});
});

describe('similarity: both callables apply the shared filter (#796)', () => {
	//The callables are not loaded here (see the header), so a source pin
	//keeps them composing the shared decisions tested above: comment-stripped
	//text of each exported function, cut at the next top-level export.
	const functionBody = async (name) => {
		const {readFile} = await import('fs/promises');
		const source = (await readFile(new URL('../../functions/src/embeddings.ts', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
		const start = source.indexOf(`export const ${name} = async`);
		assert.ok(start >= 0, name);
		const end = source.indexOf('\nexport ', start + 1);
		return source.slice(start, end < 0 ? undefined : end);
	};

	it('similarCards filters its neighbours and gates its source card', async () => {
		const body = await functionBody('similarCards');
		assert.ok(body.includes('filterSimilarityToViewer(points, viewer, readCardVisibility)'), 'neighbours are filtered');
		assert.ok(body.includes('viewerMayReadCard(viewer, data.card_id, readCardVisibility)'), 'the stored-vector source is gated');
		assert.ok(/if \(!point \|\| !mayRead\)/.test(body), 'an unreadable source answers exactly as a missing one, before anything about its point');
		assert.ok(!/cards\s*:\s*points\b/.test(body), 'no unfiltered return');
		assert.ok(body.includes('similarPoints(sourceReadable ? data.card_id : null, vector)'), 'an unreadable source is not excluded from the window (no must_not oracle)');
	});

	it('semanticSort orders only by the embeddings of cards the caller may read', async () => {
		const body = await functionBody('semanticSort');
		assert.ok(body.includes('cardIDsVisibleToViewer(originalOrder, viewer, readCardVisibility)'), 'visibility is read');
		assert.ok(/visible \? Object\.fromEntries\(Object\.entries\(allVectors\)\.filter\(\(\[cardID\]\) => visible\.has\(cardID\)\)\) : allVectors/.test(body), 'unreadable cards lose their vectors');
		assert.ok(!/getExistingPointsVectors\(originalOrder\);/.test(body), 'no unfiltered vectors');
	});

	it('similarCardsForQuery filters its neighbours', async () => {
		const body = await functionBody('similarCardsForQuery');
		assert.ok(body.includes('filterSimilarityToViewer(points,'), 'neighbours are filtered');
		assert.ok(!/cards\s*:\s*points\b/.test(body), 'no unfiltered return');
	});
});

describe('similarity: a cached answer belongs to its asker (#685, #796)', () => {
	it('drops every answer, query and key card alike, when permissions arrive or change', async () => {
		const dataReducer = (await import('../../lib/src/reducers/data.js')).default;
		const actions = await import('../../lib/src/actions.js');
		const key = shared.querySimilarityKey('x', 'content');
		let state = dataReducer(undefined, {type: actions.UPDATE_CARD_SIMILARITY, card_id: 'card-a', similarity: {b: 0.9}});
		state = dataReducer(state, {type: actions.UPDATE_CARD_SIMILARITY, card_id: key, similarity: {}});
		assert.deepStrictEqual(Object.keys(state.cardSimilarity).sort(), [key, 'card-a'].sort());
		//A key card's answer is filtered to what its asker may read (#796):
		//kept past sign-in, a reader's answer would hide an editor's
		//unpublished neighbours until the card next changed.
		const after = dataReducer(state, {type: actions.UPDATE_USER_PERMISSIONS, permissions: {remoteAI: true}});
		assert.deepStrictEqual(after.cardSimilarity, {});
		//Nothing to drop: the state is returned as is, so no subscription re-keys.
		assert.strictEqual(dataReducer(after, {type: actions.UPDATE_USER_PERMISSIONS, permissions: {}}), after);
	});
});

describe('similarity: the one result filter both callables apply (#796)', () => {
	const {filterSimilarityToViewer, viewerMayReadCard} = shared;
	const CARDS = {
		pub: {published: true, author: 'x'},
		mine: {published: false, author: 'me'},
		shared: {published: false, author: 'x', permissions: {editCard: ['me']}},
		hidden: {published: false, author: 'x'},
		odd: {published: 'true', author: 'x'},
	};
	const reader = () => {
		const calls = [];
		const read = async (ids) => {
			calls.push(ids);
			return new Map(ids.filter(id => CARDS[id]).map(id => [id, CARDS[id]]));
		};
		return {read, calls};
	};
	const POINTS = [['hidden', 0.95], ['pub', 0.9], ['gone', 0.85], ['mine', 0.8], ['shared', 0.7], ['odd', 0.6], ['', 0.5]];

	it('keeps exactly the neighbours the cards read rule lets the viewer read, in order, with scores', async () => {
		const {read, calls} = reader();
		assert.deepStrictEqual(await filterSimilarityToViewer(POINTS, {uid: 'me', permissions: {remoteAI: true}}, read), [['pub', 0.9], ['mine', 0.8], ['shared', 0.7]]);
		assert.strictEqual(calls.length, 1, 'one batched read');
		assert.deepStrictEqual(calls[0], ['hidden', 'pub', 'gone', 'mine', 'shared', 'odd'], 'each distinct card once, no empty id');
	});

	it('gives a caller with no auth (anonymous readers, the commonest caller) only published cards', async () => {
		const {read} = reader();
		assert.deepStrictEqual(await filterSimilarityToViewer(POINTS, {uid: '', permissions: null}, read), [['pub', 0.9]]);
	});

	it('skips the read only for a viewer who may read every unpublished card', async () => {
		for (const key of shared.PERMISSIONS_THAT_VIEW_ALL_UNPUBLISHED) {
			const {read, calls} = reader();
			assert.deepStrictEqual(await filterSimilarityToViewer(POINTS, {uid: 'me', permissions: {[key]: true}}, read), POINTS, key);
			assert.strictEqual(calls.length, 0, key);
		}
		const {read, calls} = reader();
		await filterSimilarityToViewer(POINTS, {uid: 'me', permissions: {remoteAI: true, admin: false}}, read);
		assert.strictEqual(calls.length, 1, 'AI permission alone does not');
	});

	it('reads nothing for nothing', async () => {
		const {read, calls} = reader();
		assert.deepStrictEqual(await filterSimilarityToViewer([], {uid: '', permissions: null}, read), []);
		assert.deepStrictEqual(await filterSimilarityToViewer([['', 1]], {uid: '', permissions: null}, read), []);
		assert.strictEqual(calls.length, 0);
	});

	it('names the readable ids once, or null for a viewer who may read them all', async () => {
		const {cardIDsVisibleToViewer} = shared;
		const {read, calls} = reader();
		assert.deepStrictEqual([...await cardIDsVisibleToViewer(['hidden', 'pub', 'pub', 'gone', 'mine', ''], {uid: 'me', permissions: null}, read)].sort(), ['mine', 'pub']);
		assert.deepStrictEqual(calls, [['hidden', 'pub', 'gone', 'mine']]);
		assert.strictEqual(await cardIDsVisibleToViewer(['hidden'], {uid: 'me', permissions: {admin: true}}, read), null);
		assert.strictEqual(calls.length, 1);
	});

	it('gates the source card by the same rule: an unreadable or missing card is not a key card', async () => {
		const {read} = reader();
		const anon = {uid: '', permissions: null};
		const me = {uid: 'me', permissions: {}};
		assert.strictEqual(await viewerMayReadCard(anon, 'pub', read), true);
		assert.strictEqual(await viewerMayReadCard(anon, 'hidden', read), false, 'an anonymous caller may not name an unpublished card');
		assert.strictEqual(await viewerMayReadCard(anon, 'mine', read), false);
		assert.strictEqual(await viewerMayReadCard(me, 'mine', read), true, 'an author may');
		assert.strictEqual(await viewerMayReadCard(me, 'shared', read), true, 'a per-card editor may');
		assert.strictEqual(await viewerMayReadCard(me, 'hidden', read), false);
		assert.strictEqual(await viewerMayReadCard(me, 'gone', read), false);
		assert.strictEqual(await viewerMayReadCard(me, '', read), false);
		const {read: unread, calls} = reader();
		assert.strictEqual(await viewerMayReadCard({uid: 'me', permissions: {viewUnpublished: true}}, 'hidden', unread), true);
		assert.strictEqual(calls.length, 0, 'a privileged viewer costs no read');
	});
});

after(() => {
	dom.window.close();
	for (const handle of process._getActiveHandles()) {
		if (handle.constructor?.name === 'MessagePort' && typeof handle.unref === 'function') handle.unref();
	}
});
