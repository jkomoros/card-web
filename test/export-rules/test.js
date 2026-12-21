/*eslint-env node, mocha*/

//The connector-key export path against the REAL rules (firestore.rules,
//generated from the owner's config) in the Firestore emulator, over REST
//with per-user ID tokens — the same requests card-web-export makes in
//production. Run inside test:security's emulator.
//
//Two users, as in the owner's deployment where every user type has viewApp:
//- viewer: permissions/{uid} = {viewUnpublished: true}. May list cards
//  unfiltered and read tombstones.
//- reader: no permissions document. May list only published cards.
//
//Also checks admin/REST parity through a real server round trip: documents
//written by firebase-admin, read back by firebase-admin (dump.ts's code) and
//by REST (card-web-export's code), must serialize to identical NDJSON.
//
//The emulator does not enforce composite indexes, so this cannot prove the
//queries are index-backed; the DEV acceptance run does that.

import assert from 'assert';
import fs from 'fs';

import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

import {
	FirestoreRest,
	FirestoreRestError,
	buildQuery,
	decodeFields,
	parseRFC3339,
} from '../../lib/tools/export/firestore-rest.js';

import {
	syncCollection,
	cardsForOutput,
	readScopeFromPermissions,
	resolveReadScope,
	effectiveCollection,
	syncTagIndex,
	tombstonesQuery,
} from '../../lib/tools/export/sync.js';

import {
	fetchAdminCards,
	fetchAdminTagIndex,
} from '../../lib/tools/export/admin.js';

import {
	ndjsonText,
} from '../../lib/tools/export/writers.js';

import {
	buildManifest,
} from '../../lib/tools/export/serialize.js';

const projectId = 'export-rules-tester';
//emulators:exec exports FIRESTORE_EMULATOR_HOST; fall back to firebase.json.
const firebaseConfig = JSON.parse(fs.readFileSync('firebase.json').toString());
const configuredPort = firebaseConfig.emulators && firebaseConfig.emulators.firestore ? firebaseConfig.emulators.firestore.port : 8080;
const host = process.env.FIRESTORE_EMULATOR_HOST || `127.0.0.1:${configuredPort}`;
const port = Number(host.split(':').pop());

//An unsigned ID token, which the emulator accepts (as
//@firebase/rules-unit-testing does internally).
const fakeIdToken = (uid) => {
	const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
	const now = Math.floor(Date.now() / 1000);
	return `${b64({ alg: 'none', kid: 'fakekid', typ: 'JWT' })}.${b64({
		iss: `https://securetoken.google.com/${projectId}`,
		aud: projectId,
		iat: now,
		exp: now + 3600,
		auth_time: now,
		sub: uid,
		user_id: uid,
		email: `${uid}@example.com`,
		email_verified: true,
		firebase: { sign_in_provider: 'google.com', identities: {} },
	})}.`;
};

const readerFor = (uid) => new FirestoreRest({ projectId, baseUrl: `http://${host}`, getIdToken: async () => fakeIdToken(uid) });

const BITS = { publishedFilter: null, typeFilter: null, tagFilters: ['bits-and-bobs'] };

const options = (scope, tagIndex, overrides = {}) => ({
	scope,
	parsed: effectiveCollection(BITS, scope),
	tagIndex,
	signature: scope,
	now: new Date(),
	overlapMs: 5 * 60 * 1000,
	fullRefreshMs: 0,
	...overrides,
});

describe('export over REST against the real rules (emulator)', function() {

	let testEnv;
	let adminDb;

	before(async () => {
		process.env.FIRESTORE_EMULATOR_HOST = host;
		testEnv = await initializeTestEnvironment({
			projectId,
			firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port },
		});
		await testEnv.clearFirestore();
		adminDb = getFirestore(initializeApp({ projectId }, 'export-rules'));
		await adminDb.doc('permissions/viewer').set({ viewUnpublished: true });
		await adminDb.doc('tags/bits-and-bobs').set({ title: 'Bits and bobs' });
		await adminDb.doc('tags/other').set({ title: 'Other' });
		const card = (id, data, seconds) => adminDb.doc(`cards/${id}`).set({
			title: id.toUpperCase(),
			body: `<p>Body of ${id}</p>`,
			card_type: 'content',
			author: 'someone-else',
			permissions: { editCard: [] },
			created: new Timestamp(seconds - 100, 0),
			updated: new Timestamp(seconds, 987654321),
			star_count: 3,
			sort_order: 0.5,
			references_info: {},
			...data,
		});
		const base = Math.floor(Date.now() / 1000) - 7200;
		await card('pub-a', { published: true, tags: ['bits-and-bobs'] }, base);
		await card('pub-b', { published: true, tags: ['bits-and-bobs', 'other'], nested: { when: new Timestamp(base, 1) } }, base + 1);
		await card('unpub-c', { published: false, tags: ['bits-and-bobs'] }, base + 2);
		await card('pub-other', { published: true, tags: ['other'] }, base + 3);
	});

	after(async () => {
		await testEnv.cleanup();
	});

	it('a user can read their own permissions document, and it decides the scope', async () => {
		const viewerDoc = await readerFor('viewer').getDocument('permissions/viewer');
		assert.strictEqual(readScopeFromPermissions(decodeFields(viewerDoc.fields)), 'all');
		assert.strictEqual(await readerFor('reader').getDocument('permissions/reader'), null);
		assert.strictEqual(readScopeFromPermissions(null), 'published');
		//The probe agrees with the rules for both users.
		assert.strictEqual(await resolveReadScope(readerFor('viewer'), null), 'all');
		assert.strictEqual(await resolveReadScope(readerFor('reader'), null), 'published');
	});

	it('the rules deny a published-only user exactly the queries the scope avoids', async () => {
		const reader = readerFor('reader');
		await assert.rejects(reader.runQuery(buildQuery('cards', [])), (err) => err instanceof FirestoreRestError && err.status === 403);
		await assert.rejects(reader.runQuery(tombstonesQuery(parseRFC3339(new Date(0).toISOString()))), (err) => err instanceof FirestoreRestError && err.status === 403);
	});

	it('viewUnpublished: full then delta (with tombstones and the count gate) sees published and unpublished', async () => {
		const reader = readerFor('viewer');
		const { tagIndex } = await syncTagIndex(reader, null);
		assert.deepStrictEqual([...tagIndex.keys()], ['bits-and-bobs', 'other']);
		const first = await syncCollection(reader, null, options('all', tagIndex));
		assert.strictEqual(first.mode, 'full');
		assert.deepStrictEqual(cardsForOutput(first.cache, BITS, tagIndex).map(c => c.id), ['pub-a', 'pub-b', 'unpub-c']);

		//The app's delete writes a tombstone in the same batch.
		const batch = adminDb.batch();
		batch.delete(adminDb.doc('cards/pub-a'));
		batch.set(adminDb.doc('tombstones/pub-a'), { deleted: Timestamp.now() });
		await batch.commit();
		await adminDb.doc('cards/unpub-c').update({ title: 'C2', updated: Timestamp.now() });

		const second = await syncCollection(reader, first.cache, options('all', tagIndex));
		assert.strictEqual(second.mode, 'delta', second.fullReason);
		assert.strictEqual(second.removed, 1);
		const cards = cardsForOutput(second.cache, BITS, tagIndex);
		assert.deepStrictEqual(cards.map(c => c.id), ['pub-b', 'unpub-c']);
		assert.strictEqual(cards[1].title, 'C2');
	});

	it('published-only: full then delta succeed and see only published cards; an unpublish trips the count gate', async () => {
		const reader = readerFor('reader');
		const { tagIndex } = await syncTagIndex(reader, null);
		const parsed = effectiveCollection(BITS, 'published');
		const first = await syncCollection(reader, null, options('published', tagIndex));
		assert.deepStrictEqual(cardsForOutput(first.cache, parsed, tagIndex).map(c => c.id), ['pub-b']);

		const quiet = await syncCollection(reader, first.cache, options('published', tagIndex));
		assert.strictEqual(quiet.mode, 'delta', quiet.fullReason);

		await adminDb.doc('cards/pub-b').update({ published: false, updated: Timestamp.now() });
		const second = await syncCollection(reader, quiet.cache, options('published', tagIndex));
		assert.strictEqual(second.mode, 'full');
		assert.match(second.fullReason, /count gate/);
		assert.deepStrictEqual(cardsForOutput(second.cache, parsed, tagIndex).map(c => c.id), []);
		await adminDb.doc('cards/pub-b').update({ published: true, updated: Timestamp.now() });
	});

	it('admin (dump.ts) and REST (card-web-export) read the same stored documents into identical NDJSON', async () => {
		const tagIndex = await fetchAdminTagIndex(adminDb);
		const adminCards = await fetchAdminCards(adminDb, BITS, tagIndex);
		const rest = readerFor('viewer');
		const { tagIndex: restTags } = await syncTagIndex(rest, null);
		const { cache } = await syncCollection(rest, null, options('all', restTags));
		const restCards = cardsForOutput(cache, BITS, restTags);
		const now = new Date('2025-01-01T00:00:00Z');
		const adminText = ndjsonText(buildManifest('everything/bits-and-bobs', projectId, adminCards.length, tagIndex, now), adminCards);
		const restText = ndjsonText(buildManifest('everything/bits-and-bobs', projectId, restCards.length, restTags, now), restCards);
		assert.ok(adminCards.length >= 2);
		assert.strictEqual(restText, adminText);
		assert.ok(restText.includes('"nested":{"when":{"_seconds":'), 'a nested timestamp went through both paths');
	});
});
