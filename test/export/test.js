/*eslint-env node, mocha*/

//The export core (tools/export): REST decoding, serialization parity with
//the admin path, collection parsing, the delta-sync engine, auth-error
//mapping, the writers and the CLI's exit codes.
//
//Parity is checked against two independent references, not against this
//code's own idea of correct: cards.golden.ndjson was produced by the ORIGINAL
//tools/dump.ts serializer (pre-refactor) over documents decoded by
//firebase-admin's own serializer, and the admin-path tests below decode the
//same fixture through that real serializer at test time.

import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { Firestore, Timestamp as AdminTimestamp } from '@google-cloud/firestore';

import {
	decodeDocument,
	decodeFields,
	decodeValue,
	parseRFC3339,
	RestTimestamp,
	FirestoreRest,
	FirestoreRestError,
	newReadStats,
	queryFilters,
	fetchText,
} from '../../lib/tools/export/firestore-rest.js';

import {
	cardRecord,
	buildManifest,
	serializeCard,
} from '../../lib/tools/export/serialize.js';

import {
	parseCollectionFilters,
	UnsupportedFiltersError,
	cardMatchesCollection,
	filterByAdditionalTags,
} from '../../lib/tools/export/collection.js';

import {
	syncCollection,
	cardsForOutput,
	readScopeFromPermissions,
	resolveReadScope,
	effectiveCollection,
	ScopeError,
	syncTagIndex,
	compareDocumentIDs,
} from '../../lib/tools/export/sync.js';

import {
	exchangeRefreshToken,
	KeyDeadError,
	TokenExchangeError,
	deadKeyReason,
	keyDeadMessage,
	EXIT_KEY_DEAD,
} from '../../lib/tools/export/auth.js';

import {
	writeMarkdownDir,
	ndjsonText,
} from '../../lib/tools/export/writers.js';

import {
	createTurndownService,
	generateMarkdown,
} from '../../lib/tools/export/markdown.js';

import {
	run,
	parseArgs,
	refreshTokenToUse,
} from '../../lib/tools/export/cli.js';

import {
	encodeConnectorKey,
} from '../../lib/shared/connector-key.js';

const FIXTURE_DIR = new URL('./fixtures/', import.meta.url);
const REST_DOCS = JSON.parse(fs.readFileSync(new URL('cards.rest.json', FIXTURE_DIR), 'utf-8'));
const GOLDEN = fs.readFileSync(new URL('cards.golden.ndjson', FIXTURE_DIR), 'utf-8');

//--- firebase-admin as the reference decoder ---

//REST JSON -> the gRPC proto shape firebase-admin's serializer decodes.
const restToProto = (v) => {
	if ('timestampValue' in v) {
		const m = /^(.*?)(?:\.(\d+))?Z$/.exec(v.timestampValue);
		return { timestampValue: { seconds: String(Math.floor(Date.parse(m[1] + 'Z') / 1000)), nanos: m[2] ? parseInt(m[2].padEnd(9, '0'), 10) : 0 } };
	}
	if ('doubleValue' in v) return { doubleValue: Number(v.doubleValue) };
	if ('bytesValue' in v) return { bytesValue: Buffer.from(v.bytesValue, 'base64') };
	if ('arrayValue' in v) return { arrayValue: { values: (v.arrayValue.values || []).map(restToProto) } };
	if ('mapValue' in v) {
		const fields = {};
		for (const k of Object.keys(v.mapValue.fields || {})) fields[k] = restToProto(v.mapValue.fields[k]);
		return { mapValue: v.mapValue.fields ? { fields } : {} };
	}
	return v;
};

const adminSerializer = new Firestore({ projectId: 'fixture' })._serializer;
const adminDecodeDocument = (doc) => ({ ...adminSerializer.decodeValue(restToProto({ mapValue: { fields: doc.fields || {} } })), id: doc.name.split('/').pop() });

//--- REST encoding helpers for fixtures ---

const toRest = (value) => {
	if (value === null) return { nullValue: null };
	if (value instanceof RestTimestamp) return { timestampValue: value.toRFC3339() };
	if (typeof value === 'string') return { stringValue: value };
	if (typeof value === 'boolean') return { booleanValue: value };
	if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
	if (Array.isArray(value)) return { arrayValue: value.length ? { values: value.map(toRest) } : {} };
	const fields = {};
	for (const [k, v] of Object.entries(value)) fields[k] = toRest(v);
	return { mapValue: Object.keys(fields).length ? { fields } : {} };
};

describe('export: Firestore REST decoding', () => {

	it('matches firebase-admin\'s decoder on every value type in the fixture', () => {
		for (const doc of REST_DOCS) {
			const ours = decodeDocument(doc);
			const admin = adminDecodeDocument(doc);
			assert.strictEqual(JSON.stringify(ours), JSON.stringify(admin), doc.name);
			assert.deepStrictEqual(Object.keys(ours), Object.keys(admin), 'key order ' + doc.name);
		}
	});

	it('timestamps round to the millisecond exactly as firebase-admin does (Math.round, not truncation)', () => {
		const cases = ['2024-05-06T07:08:09.999999999Z', '2024-05-06T07:08:09.000500Z', '2024-05-06T07:08:09.000499999Z', '1999-12-31T23:59:59.9995Z', '2024-01-01T00:00:00Z', '2024-01-01T00:00:00.1Z'];
		for (const text of cases) {
			const ours = parseRFC3339(text);
			const admin = adminSerializer.decodeValue(restToProto({ timestampValue: text }));
			assert.ok(admin instanceof AdminTimestamp);
			assert.strictEqual(ours.toDate().toISOString(), admin.toDate().toISOString(), text);
			assert.strictEqual(ours.toMillis(), admin.toMillis(), text);
			assert.strictEqual(ours.seconds, admin.seconds);
			assert.strictEqual(ours.nanoseconds, admin.nanoseconds);
		}
	});

	it('round-trips RFC 3339 at nanosecond precision', () => {
		for (const text of ['2024-05-06T07:08:09.123456789Z', '2024-05-06T07:08:09.000000001Z', '1970-01-01T00:00:00.000000000Z']) {
			assert.strictEqual(parseRFC3339(text).toRFC3339(), text);
		}
		assert.strictEqual(parseRFC3339('2024-05-06T07:08:09Z').toRFC3339(), '2024-05-06T07:08:09.000000000Z');
		assert.throws(() => parseRFC3339('yesterday'));
	});

	it('integers are numbers, doubles keep NaN/Infinity, empty containers are empty', () => {
		assert.strictEqual(decodeValue({ integerValue: '42' }), 42);
		assert.ok(Number.isNaN(decodeValue({ doubleValue: 'NaN' })));
		assert.strictEqual(decodeValue({ doubleValue: '-Infinity' }), -Infinity);
		assert.deepStrictEqual(decodeValue({ arrayValue: {} }), []);
		assert.deepStrictEqual(decodeValue({ mapValue: {} }), {});
		assert.deepStrictEqual(decodeFields({}), {});
		assert.throws(() => decodeValue({ mysteryValue: 1 }), /Cannot decode/);
	});
});

describe('export: serialization parity (golden NDJSON)', () => {

	it('the admin path reproduces the pre-refactor dump.ts output byte for byte', () => {
		const lines = REST_DOCS.map(doc => JSON.stringify(cardRecord(adminDecodeDocument(doc))));
		assert.strictEqual(lines.join('\n') + '\n', GOLDEN);
	});

	it('the connector-key (REST) path produces the identical NDJSON', () => {
		const lines = REST_DOCS.map(doc => JSON.stringify(cardRecord(decodeDocument(doc))));
		assert.strictEqual(lines.join('\n') + '\n', GOLDEN);
	});

	it('ndjsonText writes the manifest then one record per card', () => {
		const cards = REST_DOCS.map(decodeDocument);
		const manifest = buildManifest('everything/bits-and-bobs', 'fixture', cards.length, new Map([['bits-and-bobs', 'bits-and-bobs']]), new Date('2025-01-01T00:00:00Z'));
		const text = ndjsonText(manifest, cards);
		const [first, ...rest] = text.split('\n');
		assert.deepStrictEqual(JSON.parse(first), { _type: 'manifest', collection: 'everything/bits-and-bobs', project_id: 'fixture', dumped_at: '2025-01-01T00:00:00.000Z', card_count: 3, tag_index: { 'bits-and-bobs': 'bits-and-bobs' } });
		assert.strictEqual(rest.join('\n'), GOLDEN);
	});

	it('serializeCard blanks missing timestamps and leaves non-timestamp fields alone', () => {
		const out = serializeCard({ id: 'x', created: null, title: 'T' });
		assert.strictEqual(out.created, '');
		assert.strictEqual(out.updated, '');
		assert.strictEqual(out.title, 'T');
	});
});

describe('export: collection parsing', () => {
	const tags = new Set(['bits-and-bobs', 'other-tag']);

	it('parses the supported subset with the app\'s own URL grammar', () => {
		assert.deepStrictEqual(parseCollectionFilters('everything/bits-and-bobs', tags), { publishedFilter: null, typeFilter: null, tagFilters: ['bits-and-bobs'] });
		assert.deepStrictEqual(parseCollectionFilters('/c/main/published/type-content/bits-and-bobs/other-tag/', tags), { publishedFilter: 'published', typeFilter: 'content', tagFilters: ['bits-and-bobs', 'other-tag'] });
		assert.deepStrictEqual(parseCollectionFilters('everything', tags), { publishedFilter: null, typeFilter: null, tagFilters: [] });
		assert.deepStrictEqual(parseCollectionFilters('c/everything/unpublished/', tags).publishedFilter, 'unpublished');
	});

	it('rejects unsupported filters with dump.ts\'s two-line message', () => {
		try {
			parseCollectionFilters('everything/no-such-tag/starred', tags);
			assert.fail('should throw');
		} catch (err) {
			assert.ok(err instanceof UnsupportedFiltersError);
			assert.deepStrictEqual(err.filters, ['no-such-tag', 'starred']);
			assert.strictEqual(err.message, 'Unsupported filters: no-such-tag, starred\nSupported: published, unpublished, type-<name>, <tag-name>');
		}
	});

	it('client-side membership agrees with the server query plus the additional-tag filter', () => {
		const index = new Map([['a', 'a'], ['b', 'b']]);
		const parsed = { publishedFilter: 'published', typeFilter: 'content', tagFilters: ['a', 'b'] };
		const cards = [
			{ id: '1', published: true, card_type: 'content', tags: ['a', 'b'] },
			{ id: '2', published: true, card_type: 'content', tags: ['a'] },
			{ id: '3', published: false, card_type: 'content', tags: ['a', 'b'] },
			{ id: '4', published: true, card_type: 'working-notes', tags: ['a', 'b'] },
			{ id: '5', published: true, card_type: 'content' },
		];
		assert.deepStrictEqual(cards.filter(c => cardMatchesCollection(c, parsed, index)).map(c => c.id), ['1']);
		assert.deepStrictEqual(filterByAdditionalTags(cards, parsed, index).map(c => c.id), ['1', '3', '4']);
	});
});

//--- A fake Firestore that enforces the rules' shape for list queries ---

class FakeFirestore {
	constructor({ scope = 'all' } = {}) {
		this.scope = scope;
		this.collections = { cards: new Map(), tags: new Map(), tombstones: new Map(), permissions: new Map() };
		this.clockSeconds = 1700000000;
		this.stats = newReadStats();
		this.queryLog = [];
	}
	tick() {
		//Further apart than the sync's 5-minute overlap, so each test sees
		//exactly the changes it made (the overlap has its own test).
		this.clockSeconds += 3600;
		return new RestTimestamp(this.clockSeconds, 123456789);
	}
	now() {
		return new RestTimestamp(this.clockSeconds, 999999999);
	}
	put(collection, id, data) {
		const fields = toRest(data).mapValue.fields || {};
		this.collections[collection].set(id, { name: `projects/fake/databases/(default)/documents/${collection}/${id}`, fields });
	}
	//Writes a card the way the app does: `updated` is a server timestamp.
	writeCard(id, data, { bump = true } = {}) {
		const existing = this.collections.cards.get(id);
		const previous = existing ? decodeFields(existing.fields) : {};
		const next = { ...previous, ...data };
		if (bump) next.updated = this.tick();
		this.put('cards', id, next);
	}
	deleteCard(id, { tombstone = true } = {}) {
		this.collections.cards.delete(id);
		if (tombstone) this.put('tombstones', id, { deleted: this.tick() });
	}
	resetStats() {
		this.stats = newReadStats();
		this.queryLog = [];
	}
	matches(doc, filters) {
		const fields = doc.fields;
		return filters.every(({ fieldFilter: { field: { fieldPath }, op, value } }) => {
			const actual = fields[fieldPath];
			if (!actual) return false;
			if (op === 'EQUAL') return JSON.stringify(actual) === JSON.stringify(value);
			if (op === 'ARRAY_CONTAINS') return (actual.arrayValue?.values || []).some(v => JSON.stringify(v) === JSON.stringify(value));
			if (op === 'GREATER_THAN') return parseRFC3339(actual.timestampValue).compare(parseRFC3339(value.timestampValue)) > 0;
			throw new Error('fake: unsupported op ' + op);
		});
	}
	checkRules(collection, filters) {
		if (this.scope === 'all') return;
		if (collection === 'tombstones') throw new FirestoreRestError(403, 'PERMISSION_DENIED', 'Missing or insufficient permissions.');
		if (collection === 'cards' && !filters.some(f => f.fieldFilter.field.fieldPath === 'published' && f.fieldFilter.op === 'EQUAL' && f.fieldFilter.value.booleanValue === true)) {
			throw new FirestoreRestError(403, 'PERMISSION_DENIED', 'Missing or insufficient permissions.');
		}
	}
	select(query) {
		const collection = query.from[0].collectionId;
		const filters = queryFilters(query);
		this.checkRules(collection, filters);
		const docs = [...this.collections[collection].values()].filter(doc => this.matches(doc, filters));
		const orderField = query.orderBy?.[0]?.field.fieldPath;
		docs.sort((a, b) => {
			if (orderField && orderField !== '__name__') {
				const c = parseRFC3339(a.fields[orderField].timestampValue).compare(parseRFC3339(b.fields[orderField].timestampValue));
				if (c) return c;
			}
			return compareDocumentIDs(a.name, b.name);
		});
		return docs;
	}
	async runQuery(query) {
		this.stats.queries++;
		this.queryLog.push(query);
		const documents = this.select(query).map(doc => structuredClone(doc));
		this.stats.documentReads += Math.max(1, documents.length);
		return { documents, readTime: this.now().toRFC3339() };
	}
	async runQueryPage(query) {
		const result = await this.runQuery(query);
		return { ...result, documents: query.limit ? result.documents.slice(0, query.limit) : result.documents };
	}
	async count(query) {
		this.stats.aggregations++;
		const n = this.select(query).length;
		this.stats.aggregationBilledReads += Math.max(1, Math.ceil(n / 1000));
		return n;
	}
	async getDocument(docPath) {
		this.stats.documentReads++;
		const [collection, id] = docPath.split('/');
		return this.collections[collection].get(id) || null;
	}
}

const ALL_TAGS = new Map([['bits-and-bobs', 'bits-and-bobs'], ['other', 'other']]);

const seed = (fake) => {
	fake.put('tags', 'bits-and-bobs', {});
	fake.put('tags', 'other', {});
	fake.writeCard('a', { title: 'A', published: true, card_type: 'content', tags: ['bits-and-bobs'], star_count: 1 });
	fake.writeCard('b', { title: 'B', published: false, card_type: 'content', tags: ['bits-and-bobs'] });
	fake.writeCard('c', { title: 'C', published: true, card_type: 'content', tags: ['other'] });
	fake.writeCard('d', { title: 'D', published: true, card_type: 'working-notes', tags: ['bits-and-bobs', 'other'] });
};

const syncOptions = (scope, parsed, overrides = {}) => ({
	scope,
	parsed: effectiveCollection(parsed, scope),
	tagIndex: ALL_TAGS,
	signature: JSON.stringify({ scope, parsed }),
	now: new Date('2025-01-01T00:00:00Z'),
	overlapMs: 5 * 60 * 1000,
	fullRefreshMs: 7 * 24 * 60 * 60 * 1000,
	...overrides,
});

const BITS = { publishedFilter: null, typeFilter: null, tagFilters: ['bits-and-bobs'] };
const ids = (cache, parsed = BITS) => cardsForOutput(cache, parsed, ALL_TAGS).map(c => c.id);

describe('export: delta sync', () => {

	it('reads everything once, then only what changed', async () => {
		const fake = new FakeFirestore();
		seed(fake);
		const first = await syncCollection(fake, null, syncOptions('all', BITS));
		assert.strictEqual(first.mode, 'full');
		assert.strictEqual(first.fullReason, 'no local cache');
		assert.deepStrictEqual(ids(first.cache), ['a', 'b', 'd']);

		fake.resetStats();
		const second = await syncCollection(fake, first.cache, syncOptions('all', BITS));
		assert.strictEqual(second.mode, 'delta');
		assert.strictEqual(second.changed, 0);
		//tombstones + delta (each empty, one billed read) + one count.
		assert.deepStrictEqual([fake.stats.queries, fake.stats.documentReads, fake.stats.aggregations], [2, 2, 1]);

		fake.writeCard('a', { title: 'A2' });
		fake.resetStats();
		const third = await syncCollection(fake, second.cache, syncOptions('all', BITS));
		assert.strictEqual(third.mode, 'delta');
		assert.strictEqual(third.changed, 1);
		assert.strictEqual(cardsForOutput(third.cache, BITS, ALL_TAGS).find(c => c.id === 'a').title, 'A2');
		//One empty tombstone read, the changed card, and `d` again: it was
		//the newest card at the last watermark, so inside the overlap.
		assert.strictEqual(fake.stats.documentReads, 3);
	});

	it('the watermark is the server read time, never the local clock', async () => {
		const fake = new FakeFirestore();
		seed(fake);
		const first = await syncCollection(fake, null, syncOptions('all', BITS, { now: new Date('2099-01-01T00:00:00Z') }));
		assert.strictEqual(first.cache.cardsWatermark, fake.now().toRFC3339());
	});

	it('re-reads an overlap behind the watermark', async () => {
		const fake = new FakeFirestore();
		seed(fake);
		const first = await syncCollection(fake, null, syncOptions('all', BITS));
		fake.resetStats();
		await syncCollection(fake, first.cache, syncOptions('all', BITS));
		const delta = fake.queryLog.find(q => q.from[0].collectionId === 'cards');
		const bound = parseRFC3339(queryFilters(delta).find(f => f.fieldFilter.field.fieldPath === 'updated').fieldFilter.value.timestampValue);
		const watermark = parseRFC3339(first.cache.cardsWatermark);
		assert.strictEqual(watermark.seconds - bound.seconds, 300);
		assert.strictEqual(watermark.nanoseconds, bound.nanoseconds);
	});

	it('a multi-tag collection stays a delta when a first-tag-only card changes', async () => {
		const fake = new FakeFirestore();
		seed(fake);
		const both = { publishedFilter: null, typeFilter: null, tagFilters: ['bits-and-bobs', 'other'] };
		const first = await syncCollection(fake, null, syncOptions('all', both));
		assert.deepStrictEqual(ids(first.cache, both), ['d']);
		fake.writeCard('a', { title: 'A2' });
		fake.writeCard('e', { title: 'E', published: true, card_type: 'content', tags: ['bits-and-bobs'] });
		const second = await syncCollection(fake, first.cache, syncOptions('all', both));
		assert.strictEqual(second.mode, 'delta', second.fullReason);
		assert.deepStrictEqual(ids(second.cache, both), ['d']);
		fake.writeCard('e', { tags: ['bits-and-bobs', 'other'] });
		const third = await syncCollection(fake, second.cache, syncOptions('all', both));
		assert.strictEqual(third.mode, 'delta', third.fullReason);
		assert.deepStrictEqual(ids(third.cache, both), ['d', 'e']);
	});

	it('a delta advances the watermark to its read time, not to max(updated)', async () => {
		const fake = new FakeFirestore();
		seed(fake);
		const first = await syncCollection(fake, null, syncOptions('all', BITS));
		fake.writeCard('a', { title: 'A2' });
		fake.clockSeconds += 7200;
		const second = await syncCollection(fake, first.cache, syncOptions('all', BITS));
		assert.strictEqual(second.cache.cardsWatermark, fake.now().toRFC3339());
	});

	it('drops a card that left the collection (tag removed) without a full read', async () => {
		const fake = new FakeFirestore();
		seed(fake);
		const first = await syncCollection(fake, null, syncOptions('all', BITS));
		fake.writeCard('d', { tags: ['other'] });
		const second = await syncCollection(fake, first.cache, syncOptions('all', BITS));
		assert.strictEqual(second.mode, 'delta');
		assert.strictEqual(second.removed, 1);
		assert.deepStrictEqual(ids(second.cache), ['a', 'b']);
	});

	it('picks up a card that joined the collection', async () => {
		const fake = new FakeFirestore();
		seed(fake);
		const first = await syncCollection(fake, null, syncOptions('all', BITS));
		fake.writeCard('c', { tags: ['other', 'bits-and-bobs'] });
		fake.writeCard('e', { title: 'E', published: true, card_type: 'content', tags: ['bits-and-bobs'] });
		const second = await syncCollection(fake, first.cache, syncOptions('all', BITS));
		assert.strictEqual(second.mode, 'delta');
		assert.deepStrictEqual(ids(second.cache), ['a', 'b', 'c', 'd', 'e']);
	});

	it('applies tombstones for a user who may read them, with no full read', async () => {
		const fake = new FakeFirestore();
		seed(fake);
		const first = await syncCollection(fake, null, syncOptions('all', BITS));
		fake.deleteCard('b');
		const second = await syncCollection(fake, first.cache, syncOptions('all', BITS));
		assert.strictEqual(second.mode, 'delta');
		assert.strictEqual(second.removed, 1);
		assert.deepStrictEqual(ids(second.cache), ['a', 'd']);
	});

	it('a card deleted and recreated under the same ID ends up present', async () => {
		const fake = new FakeFirestore();
		seed(fake);
		const first = await syncCollection(fake, null, syncOptions('all', BITS));
		fake.deleteCard('b');
		fake.writeCard('b', { title: 'B again', published: true, card_type: 'content', tags: ['bits-and-bobs'] });
		const second = await syncCollection(fake, first.cache, syncOptions('all', BITS));
		assert.strictEqual(second.mode, 'delta');
		assert.strictEqual(cardsForOutput(second.cache, BITS, ALL_TAGS).find(c => c.id === 'b').title, 'B again');
	});

	it('a delete with no tombstone (console) fails the count gate and forces a full read', async () => {
		const fake = new FakeFirestore();
		seed(fake);
		const first = await syncCollection(fake, null, syncOptions('all', BITS));
		fake.deleteCard('a', { tombstone: false });
		const second = await syncCollection(fake, first.cache, syncOptions('all', BITS));
		assert.strictEqual(second.mode, 'full');
		assert.match(second.fullReason, /count gate: server has 2, cache has 3/);
		assert.deepStrictEqual(ids(second.cache), ['b', 'd']);
	});

	it('a published-only reader gets exactly the published subset and never queries what rules deny', async () => {
		const fake = new FakeFirestore({ scope: 'published' });
		seed(fake);
		const first = await syncCollection(fake, null, syncOptions('published', BITS));
		assert.deepStrictEqual(ids(first.cache, effectiveCollection(BITS, 'published')), ['a', 'd']);
		const second = await syncCollection(fake, first.cache, syncOptions('published', BITS));
		assert.strictEqual(second.mode, 'delta');
		assert.ok(!fake.queryLog.some(q => q.from[0].collectionId === 'tombstones'));
	});

	it('a published-only reader sees an unpublish through the count gate', async () => {
		const fake = new FakeFirestore({ scope: 'published' });
		seed(fake);
		const first = await syncCollection(fake, null, syncOptions('published', BITS));
		fake.writeCard('a', { published: false });
		const second = await syncCollection(fake, first.cache, syncOptions('published', BITS));
		assert.strictEqual(second.mode, 'full');
		assert.deepStrictEqual(ids(second.cache, effectiveCollection(BITS, 'published')), ['d']);
	});

	it('a full-scope reader sees an unpublish in a published collection through the delta alone', async () => {
		const fake = new FakeFirestore();
		seed(fake);
		const parsed = { ...BITS, publishedFilter: 'published' };
		const first = await syncCollection(fake, null, syncOptions('all', parsed));
		fake.writeCard('a', { published: false });
		const second = await syncCollection(fake, first.cache, syncOptions('all', parsed));
		assert.strictEqual(second.mode, 'delta');
		assert.deepStrictEqual(ids(second.cache, parsed), ['d']);
	});

	it('refuses an unpublished collection for a published-only reader', () => {
		assert.throws(() => effectiveCollection({ ...BITS, publishedFilter: 'unpublished' }, 'published'), ScopeError);
	});

	it('discards the cache when the signature changes, and on the periodic refresh', async () => {
		const fake = new FakeFirestore();
		seed(fake);
		const first = await syncCollection(fake, null, syncOptions('all', BITS));
		const changed = await syncCollection(fake, first.cache, syncOptions('all', BITS, { signature: 'other' }));
		assert.strictEqual(changed.fullReason, 'collection, account or permissions changed');
		const later = await syncCollection(fake, first.cache, syncOptions('all', BITS, { now: new Date('2025-01-08T00:00:01Z') }));
		assert.strictEqual(later.fullReason, 'periodic full refresh');
		const disabled = await syncCollection(fake, first.cache, syncOptions('all', BITS, { now: new Date('2030-01-01T00:00:00Z'), fullRefreshMs: 0 }));
		assert.strictEqual(disabled.mode, 'delta');
	});

	it('documents the accepted drift: a counter edit that does not bump `updated` waits for the full refresh', async () => {
		const fake = new FakeFirestore();
		seed(fake);
		const first = await syncCollection(fake, null, syncOptions('all', BITS));
		fake.writeCard('a', { star_count: 99 }, { bump: false });
		const second = await syncCollection(fake, first.cache, syncOptions('all', BITS));
		assert.strictEqual(cardsForOutput(second.cache, BITS, ALL_TAGS).find(c => c.id === 'a').star_count, 1);
		const refreshed = await syncCollection(fake, second.cache, syncOptions('all', BITS, { now: new Date('2025-02-01T00:00:00Z') }));
		assert.strictEqual(cardsForOutput(refreshed.cache, BITS, ALL_TAGS).find(c => c.id === 'a').star_count, 99);
	});

	it('emits cards in document-ID byte order, as a server-side query does', () => {
		const sorted = ['b', 'a', 'Z', '\u{1F600}', '\uFFFF'].sort(compareDocumentIDs);
		assert.deepStrictEqual(sorted, ['Z', 'a', 'b', '\uFFFF', '\u{1F600}']);
	});

	it('re-lists tags only when the count changed or a tag is unknown', async () => {
		const fake = new FakeFirestore();
		seed(fake);
		const first = await syncTagIndex(fake, null);
		assert.ok(first.relisted);
		assert.deepStrictEqual([...first.tagIndex.keys()], ['bits-and-bobs', 'other']);
		fake.resetStats();
		const cached = await syncTagIndex(fake, ['bits-and-bobs', 'other']);
		assert.ok(!cached.relisted);
		assert.deepStrictEqual([fake.stats.queries, fake.stats.aggregations], [0, 1]);
		fake.put('tags', 'new-tag', {});
		assert.ok((await syncTagIndex(fake, ['bits-and-bobs', 'other'])).relisted);
		assert.ok((await syncTagIndex(fake, ['bits-and-bobs', 'other', 'new-tag'], ['brand-new'])).relisted);
	});

	it('resolves scope as the rules do: the permissions doc, else a one-read probe (user-type grants)', async () => {
		const granted = new FakeFirestore({ scope: 'published' });
		assert.strictEqual(await resolveReadScope(granted, { viewUnpublished: true }), 'all');
		assert.strictEqual(granted.stats.queries, 0, 'no probe when the document already grants it');

		//A deployment whose user-type permissions grant viewUnpublished: no
		//per-user document, but the rules admit the unfiltered query.
		const byUserType = new FakeFirestore({ scope: 'all' });
		seed(byUserType);
		byUserType.resetStats();
		assert.strictEqual(await resolveReadScope(byUserType, null), 'all');
		assert.deepStrictEqual([byUserType.stats.queries, byUserType.queryLog[0].limit, queryFilters(byUserType.queryLog[0]).length], [1, 1, 0]);

		const denied = new FakeFirestore({ scope: 'published' });
		assert.strictEqual(await resolveReadScope(denied, {}), 'published');

		const broken = { runQueryPage: async () => { throw new FirestoreRestError(500, 'INTERNAL', 'boom'); } };
		await assert.rejects(resolveReadScope(broken, null), /boom/);
	});

	it('decides scope from the user\'s own permissions document', () => {
		assert.strictEqual(readScopeFromPermissions(null), 'published');
		assert.strictEqual(readScopeFromPermissions({}), 'published');
		assert.strictEqual(readScopeFromPermissions({ comment: true }), 'published');
		assert.strictEqual(readScopeFromPermissions({ viewUnpublished: false }), 'published');
		for (const key of ['admin', 'edit', 'editCard', 'viewUnpublished']) {
			assert.strictEqual(readScopeFromPermissions({ [key]: true }), 'all', key);
		}
	});
});

//--- HTTP-level fakes ---

const FAST = { timeoutMs: 200, retries: 2, sleep: async () => {} };

const jsonResponse = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) });

describe('export: token exchange and dead-key mapping', () => {

	it('returns the ID token and any rotated refresh token, sending a Referer', async () => {
		let seen;
		const result = await exchangeRefreshToken({
			apiKey: 'K', refreshToken: 'old/+=', siteDomain: 'example.cards',
			fetch: async (url, init) => {
				seen = { url, init };
				return jsonResponse(200, { id_token: 'ID', refresh_token: 'NEW', user_id: 'u1', expires_in: '3600' });
			},
		});
		assert.deepStrictEqual(result, { idToken: 'ID', refreshToken: 'NEW', uid: 'u1', expiresInSeconds: 3600 });
		assert.strictEqual(seen.url, 'https://securetoken.googleapis.com/v1/token?key=K');
		assert.strictEqual(seen.init.headers.Referer, 'https://example.cards/');
		assert.strictEqual(seen.init.body, 'grant_type=refresh_token&refresh_token=old%2F%2B%3D');
	});

	it('keeps the old refresh token when none comes back', async () => {
		const result = await exchangeRefreshToken({ apiKey: 'K', refreshToken: 'old', fetch: async () => jsonResponse(200, { id_token: 'ID', user_id: 'u1' }) });
		assert.strictEqual(result.refreshToken, 'old');
	});

	for (const reason of ['TOKEN_EXPIRED', 'USER_DISABLED', 'USER_NOT_FOUND', 'INVALID_REFRESH_TOKEN']) {
		it(`maps ${reason} (prefix match) to KeyDeadError`, async () => {
			await assert.rejects(
				exchangeRefreshToken({ apiKey: 'K', refreshToken: 'secret-token', fetch: async () => jsonResponse(400, { error: { code: 400, message: `${reason} : detail`, status: 'INVALID_ARGUMENT' } }) }),
				(err) => err instanceof KeyDeadError && err.reason === reason
					&& err.message === `Your card-web sign-in for card-web-export no longer works (${reason}). Run \`card-web-export login\` (or re-run the installer) to sign in again.`,
			);
		});
	}

	it('other failures are not "key dead", and never echo the refresh token', async () => {
		await assert.rejects(
			exchangeRefreshToken({ apiKey: 'K', refreshToken: 'secret-token', fetch: async () => jsonResponse(400, { error: { message: 'API key not valid. Please pass a valid API key.' } }) }),
			(err) => err instanceof TokenExchangeError && !(err instanceof KeyDeadError) && !err.message.includes('secret-token'),
		);
		await assert.rejects(
			exchangeRefreshToken({ apiKey: 'K', refreshToken: 'secret-token', retryPolicy: FAST, fetch: async () => { throw new Error('ENOTFOUND'); } }),
			(err) => err instanceof TokenExchangeError && /ENOTFOUND/.test(err.message),
		);
		assert.strictEqual(deadKeyReason('INVALID_REFRESH_TOKEN'), 'INVALID_REFRESH_TOKEN');
		assert.strictEqual(deadKeyReason('SOMETHING_ELSE TOKEN_EXPIRED'), '');
		assert.strictEqual(keyDeadMessage('X'), 'Your card-web sign-in for card-web-export no longer works (X). Run `card-web-export login` (or re-run the installer) to sign in again.');
	});
});

describe('export: FirestoreRest transport', () => {

	it('retries network errors, timeouts, 429 and 5xx — and nothing else', async () => {
		const sleeps = [];
		const policy = { timeoutMs: 50, retries: 3, sleep: async (ms) => { sleeps.push(ms); } };
		const scripted = (steps) => {
			let i = 0;
			return async (url, init) => {
				const step = steps[i++];
				if (step === 'throw') throw new TypeError('fetch failed');
				if (step === 'hang') return new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))));
				return jsonResponse(step, { n: i });
			};
		};
		assert.deepStrictEqual(await fetchText(scripted(['throw', 'hang', 503, 200]), 'u', { method: 'GET', headers: {} }, policy), { ok: true, status: 200, text: '{"n":4}' });
		assert.deepStrictEqual(sleeps, [1000, 4000, 16000]);
		assert.strictEqual((await fetchText(scripted([429, 404]), 'u', { method: 'GET', headers: {} }, policy)).status, 404);
		assert.strictEqual((await fetchText(scripted([400, 200]), 'u', { method: 'GET', headers: {} }, policy)).status, 400, '4xx is an answer');
		await assert.rejects(fetchText(scripted(['hang', 'hang', 'hang', 'hang']), 'u', { method: 'GET', headers: {} }, policy), /no response within/);
		assert.strictEqual((await fetchText(scripted([500, 500, 500, 500]), 'u', { method: 'GET', headers: {} }, policy)).status, 500, 'gives up with the last answer');
	});

	const makeDoc = (id, updated) => ({ name: `projects/p/databases/(default)/documents/cards/${id}`, fields: { updated: { timestampValue: updated } } });

	it('pages with a cursor on the order fields plus __name__, and reports the first page\'s read time', async () => {
		const bodies = [];
		const pages = [
			[{ document: makeDoc('a', '2024-01-01T00:00:01Z'), readTime: 'R1' }, { document: makeDoc('b', '2024-01-01T00:00:02Z'), readTime: 'R1' }],
			[{ document: makeDoc('c', '2024-01-01T00:00:03Z'), readTime: 'R2' }],
		];
		const rest = new FirestoreRest({
			projectId: 'p', pageSize: 2, getIdToken: async () => 'TOKEN',
			fetch: async (url, init) => {
				assert.strictEqual(url, 'https://firestore.googleapis.com/v1/projects/p/databases/(default)/documents:runQuery');
				assert.strictEqual(init.headers.Authorization, 'Bearer TOKEN');
				bodies.push(JSON.parse(init.body));
				return jsonResponse(200, pages[bodies.length - 1]);
			},
		});
		const result = await rest.runQuery({ from: [{ collectionId: 'cards' }], orderBy: [{ field: { fieldPath: 'updated' }, direction: 'ASCENDING' }] });
		assert.deepStrictEqual(result.documents.map(d => d.name.split('/').pop()), ['a', 'b', 'c']);
		assert.strictEqual(result.readTime, 'R1');
		assert.strictEqual(bodies[0].structuredQuery.limit, 2);
		assert.deepStrictEqual(bodies[0].structuredQuery.orderBy.map(o => o.field.fieldPath), ['updated', '__name__']);
		assert.deepStrictEqual(bodies[1].structuredQuery.startAt, { values: [{ timestampValue: '2024-01-01T00:00:02Z' }, { referenceValue: 'projects/p/databases/(default)/documents/cards/b' }], before: false });
		assert.deepStrictEqual([rest.stats.queries, rest.stats.documentReads], [2, 3]);
	});

	it('an empty result still yields a read time and bills one read', async () => {
		const rest = new FirestoreRest({ projectId: 'p', getIdToken: async () => 'T', fetch: async () => jsonResponse(200, [{ readTime: '2024-01-01T00:00:00Z' }]) });
		const result = await rest.runQuery({ from: [{ collectionId: 'cards' }] });
		assert.deepStrictEqual(result, { documents: [], readTime: '2024-01-01T00:00:00Z' });
		assert.strictEqual(rest.stats.documentReads, 1);
	});

	it('refreshes the ID token once on a 401, then surfaces errors with their status', async () => {
		const forced = [];
		let calls = 0;
		const rest = new FirestoreRest({
			projectId: 'p', retryPolicy: FAST, getIdToken: async (force) => { forced.push(!!force); return 'T'; },
			fetch: async () => {
				calls++;
				if (calls === 1) return jsonResponse(401, { error: { status: 'UNAUTHENTICATED', message: 'expired' } });
				return jsonResponse(403, [{ error: { status: 'PERMISSION_DENIED', message: 'Missing or insufficient permissions.' } }]);
			},
		});
		await assert.rejects(rest.runQuery({ from: [{ collectionId: 'cards' }] }), (err) => err instanceof FirestoreRestError && err.status === 403 && err.code === 'PERMISSION_DENIED');
		assert.deepStrictEqual(forced, [false, true]);
	});

	it('counts via runAggregationQuery and returns null for a missing document', async () => {
		const rest = new FirestoreRest({
			projectId: 'p', getIdToken: async () => 'T',
			fetch: async (url) => {
				if (url.endsWith(':runAggregationQuery')) return jsonResponse(200, [{ result: { aggregateFields: { count: { integerValue: '2500' } } }, readTime: 'R' }]);
				return jsonResponse(404, { error: { status: 'NOT_FOUND', message: 'nope' } });
			},
		});
		assert.strictEqual(await rest.count({ from: [{ collectionId: 'cards' }] }), 2500);
		assert.strictEqual(rest.stats.aggregationBilledReads, 3);
		assert.strictEqual(await rest.getDocument('permissions/u1'), null);
	});
});

describe('export: markdown writer', () => {

	it('renders exactly what mount renders, writes only changed files, and deletes departed cards', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwe-md-'));
		const cards = REST_DOCS.map(decodeDocument);
		const tagIndex = new Map([['bits-and-bobs', 'bits-and-bobs'], ['other-tag', 'other-tag']]);
		const first = writeMarkdownDir(dir, cards, tagIndex);
		assert.deepStrictEqual(first, { written: 3, unchanged: 0, deleted: 0 });
		const basic = fs.readFileSync(path.join(dir, 'cards', 'c-basic.md'), 'utf-8');
		assert.strictEqual(basic, generateMarkdown(cards[0], tagIndex, createTurndownService()));
		assert.ok(basic.includes('[[c-other|other]]'));
		assert.ok(basic.includes('prioritized: true'));
		assert.ok(basic.includes('updated: 2024-05-06T07:08:10.000Z'));

		const before = fs.statSync(path.join(dir, 'cards', 'c-basic.md')).mtimeMs;
		fs.writeFileSync(path.join(dir, 'cards', 'notes.txt'), 'not ours');
		const second = writeMarkdownDir(dir, cards.slice(0, 2), tagIndex);
		assert.deepStrictEqual(second, { written: 0, unchanged: 2, deleted: 1 });
		assert.strictEqual(fs.statSync(path.join(dir, 'cards', 'c-basic.md')).mtimeMs, before);
		assert.ok(!fs.existsSync(path.join(dir, 'cards', 'c-minimal.md')));
		assert.ok(fs.existsSync(path.join(dir, 'cards', 'notes.txt')), 'non-card files are left alone');
		fs.rmSync(dir, { recursive: true, force: true });
	});
});

describe('export: CLI', () => {

	const KEY = encodeConnectorKey({ v: 1, apiKey: 'K', projectId: 'p', siteDomain: 'example.cards', refreshToken: 'R0', uid: 'u1', email: 'e@example.com' });

	it('parses arguments and rejects bad ones', () => {
		assert.deepStrictEqual(parseArgs(['--collection', 'everything', '--state-dir', 's', '--ndjson', 'o.ndjson']).collection, 'everything');
		assert.throws(() => parseArgs(['--collection', 'everything', '--state-dir', 's']), /--ndjson or --markdown/);
		assert.throws(() => parseArgs(['--bogus']), /Unknown argument/);
		assert.throws(() => parseArgs(['--collection']), /needs a value/);
		assert.throws(() => parseArgs(['--collection', 'x', '--state-dir', 's', '--ndjson', 'o', '--full-refresh-days', '-1']), /non-negative/);
	});

	it('uses a rotated refresh token only while it descends from the same key', () => {
		const key = { uid: 'u1', refreshToken: 'R0' };
		const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');
		assert.strictEqual(refreshTokenToUse(null, key), 'R0');
		assert.strictEqual(refreshTokenToUse({ uid: 'u1', keyTokenHash: hash('R0'), refreshToken: 'R1' }, key), 'R1');
		//A new key (a new login: a different token) wins over the stored rotation.
		assert.strictEqual(refreshTokenToUse({ uid: 'u1', keyTokenHash: hash('OLD'), refreshToken: 'R1' }, key), 'R0');
		assert.strictEqual(refreshTokenToUse({ uid: 'u2', keyTokenHash: hash('R0'), refreshToken: 'R1' }, key), 'R0');
	});

	const withFetch = async (fake, fn) => {
		const original = globalThis.fetch;
		globalThis.fetch = fake;
		try {
			return await fn();
		} finally {
			globalThis.fetch = original;
		}
	};

	it('exits 3 with the re-key message when the key is dead', async () => {
		const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwe-state-'));
		const logs = [];
		const code = await withFetch(async () => jsonResponse(400, { error: { message: 'TOKEN_EXPIRED' } }), () =>
			run(['--collection', 'everything', '--state-dir', stateDir, '--ndjson', path.join(stateDir, 'out.ndjson')], { env: { CARD_WEB_KEY: KEY }, log: m => logs.push(m), retryPolicy: FAST }));
		assert.strictEqual(code, EXIT_KEY_DEAD);
		assert.strictEqual(code, 3);
		assert.deepStrictEqual(logs, ['Your card-web sign-in for card-web-export no longer works (TOKEN_EXPIRED). Run `card-web-export login` (or re-run the installer) to sign in again.']);
		assert.ok(!fs.existsSync(path.join(stateDir, 'lock')), 'lock released');
		fs.rmSync(stateDir, { recursive: true, force: true });
	});

	it('exits 2 on usage errors and on a malformed key, 1 on other failures', async () => {
		const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwe-state-'));
		const args = ['--collection', 'everything', '--state-dir', stateDir, '--ndjson', path.join(stateDir, 'o')];
		assert.strictEqual(await run([], { env: {}, log: () => {} }), 2);
		const printed = [];
		assert.strictEqual(await run(['--help'], { env: {}, log: () => assert.fail('help goes to stdout'), print: m => printed.push(m) }), 0);
		assert.match(printed[0], /^Usage: card-web-export/);
		assert.strictEqual(await run(args, { env: {}, log: () => {} }), 2);
		assert.strictEqual(await run(args, { env: { CARD_WEB_KEY: 'not-a-key' }, log: () => {} }), 2);
		const code = await withFetch(async () => jsonResponse(500, { error: { message: 'backend down' } }), () => run(args, { env: { CARD_WEB_KEY: KEY }, log: () => {}, retryPolicy: FAST }));
		assert.strictEqual(code, 1);
		fs.rmSync(stateDir, { recursive: true, force: true });
	});

	it('reclaims a lock left by a killed run, even when its PID now belongs to a live process', async () => {
		const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwe-lock-'));
		const lockPath = path.join(stateDir, 'lock');
		const args = ['--collection', 'everything', '--state-dir', stateDir, '--ndjson', path.join(stateDir, 'o')];
		const dead = async () => jsonResponse(400, { error: { message: 'TOKEN_EXPIRED' } });
		//A fresh lock held by a live process (this one) is respected.
		fs.writeFileSync(lockPath, String(process.pid));
		const logs = [];
		assert.strictEqual(await withFetch(dead, () => run(args, { env: { CARD_WEB_KEY: KEY }, log: m => logs.push(m), retryPolicy: FAST })), 1);
		assert.match(logs[0], /Another card-web-export/);
		//The same lock, hours old, is stale (the PID was reused).
		const old = new Date(Date.now() - 4 * 60 * 60 * 1000);
		fs.utimesSync(lockPath, old, old);
		assert.strictEqual(await withFetch(dead, () => run(args, { env: { CARD_WEB_KEY: KEY }, log: () => {}, retryPolicy: FAST })), 3);
		assert.ok(!fs.existsSync(lockPath));
		fs.rmSync(stateDir, { recursive: true, force: true });
	});

	it('runs end to end against a fake Firestore: full, then delta, persisting a rotated token privately', async () => {
		const fake = new FakeFirestore({ scope: 'published' });
		seed(fake);
		let tokenCalls = 0;
		const fakeFetch = async (url, init) => {
			if (url.startsWith('https://securetoken.googleapis.com/')) {
				tokenCalls++;
				return jsonResponse(200, { id_token: 'ID', refresh_token: `R${tokenCalls}`, user_id: 'u1' });
			}
			const body = init.body ? JSON.parse(init.body) : null;
			if (url.endsWith(':runQuery')) {
				let result;
				try {
					result = await fake.runQuery(body.structuredQuery);
				} catch (err) {
					if (err instanceof FirestoreRestError) return jsonResponse(err.status, [{ error: { status: err.code, message: err.message } }]);
					throw err;
				}
				const { documents, readTime } = result;
				const limit = body.structuredQuery.limit;
				let docs = documents;
				if (body.structuredQuery.startAt) {
					const after = body.structuredQuery.startAt.values.at(-1).referenceValue;
					docs = docs.slice(docs.findIndex(d => d.name === after) + 1);
				}
				docs = docs.slice(0, limit);
				return jsonResponse(200, docs.length ? docs.map(document => ({ document, readTime })) : [{ readTime }]);
			}
			if (url.endsWith(':runAggregationQuery')) {
				return jsonResponse(200, [{ result: { aggregateFields: { count: { integerValue: String(await fake.count(body.structuredAggregationQuery.structuredQuery)) } } } }]);
			}
			if (url.includes('/documents/permissions/')) return jsonResponse(404, { error: { status: 'NOT_FOUND', message: 'no' } });
			throw new Error('unexpected ' + url);
		};
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cwe-e2e-'));
		const stateDir = path.join(root, 'state');
		const out = path.join(root, 'out.ndjson');
		const md = path.join(root, 'md');
		const args = ['--collection', 'everything/bits-and-bobs', '--state-dir', stateDir, '--ndjson', out, '--markdown', md];
		const logs = [];
		const code1 = await withFetch(fakeFetch, () => run(args, { env: { CARD_WEB_KEY: KEY }, log: m => logs.push(m), retryPolicy: FAST }));
		assert.strictEqual(code1, 0, logs.join('\n'));
		const lines = fs.readFileSync(out, 'utf-8').trim().split('\n').map(l => JSON.parse(l));
		assert.strictEqual(lines[0]._type, 'manifest');
		assert.strictEqual(lines[0].card_count, 2);
		assert.deepStrictEqual(lines.slice(1).map(c => c.id), ['a', 'd']);
		assert.match(logs.at(-1), /2 cards \(published only\); full \(no local cache\)/);
		assert.deepStrictEqual(fs.readdirSync(path.join(md, 'cards')).sort(), ['a.md', 'd.md']);
		const credentials = JSON.parse(fs.readFileSync(path.join(stateDir, 'credentials.json'), 'utf-8'));
		assert.strictEqual(credentials.refreshToken, 'R1');
		assert.strictEqual(fs.statSync(path.join(stateDir, 'credentials.json')).mode & 0o777, 0o600);
		assert.strictEqual(fs.statSync(path.join(stateDir, 'cache.json')).mode & 0o777, 0o600);

		//A run with nothing to change leaves the (possibly huge) cache alone.
		const cachePath = path.join(stateDir, 'cache.json');
		const stamp = new Date('2000-01-01T00:00:00Z');
		fs.utimesSync(cachePath, stamp, stamp);
		fake.clockSeconds += 3600;
		assert.strictEqual(await withFetch(fakeFetch, () => run(args, { env: { CARD_WEB_KEY: KEY }, log: m => logs.push(m), retryPolicy: FAST })), 0);
		assert.match(logs.at(-1), /delta; 0 changed, 0 removed/);
		assert.strictEqual(fs.statSync(cachePath).mtimeMs, stamp.getTime(), 'quiet run did not rewrite the cache');

		fake.writeCard('d', { title: 'D2' });
		const code2 = await withFetch(fakeFetch, () => run(args, { env: { CARD_WEB_KEY: KEY }, log: m => logs.push(m), retryPolicy: FAST }));
		assert.strictEqual(code2, 0, logs.join('\n'));
		assert.match(logs.at(-1), /2 cards \(published only\); delta; 1 changed, 0 removed/);
		assert.ok(fs.readFileSync(path.join(md, 'cards', 'd.md'), 'utf-8').includes('# D2'));
		assert.strictEqual(JSON.parse(fs.readFileSync(path.join(stateDir, 'credentials.json'), 'utf-8')).refreshToken, 'R3', 'each run used the last rotated token and stored the next');
		fs.rmSync(root, { recursive: true, force: true });
	});
});
