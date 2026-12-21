
//based on https://github.com/firebase/quickstart-nodejs/tree/master/firestore-emulator/javascript-quickstart
/*eslint-env node*/
//@firebase/testing was deprecated and never patched; it pinned firebase@7 and
//request@2, which is where most of this repo's critical advisories came from.
//@firebase/rules-unit-testing is its official successor. Its contexts hand back
//a firebase/compat Firestore, so every `db.collection(...).doc(...)` call below
//is the same API it always was — only the app/token plumbing changed.
import {
	initializeTestEnvironment,
	assertSucceeds,
	assertFails
} from '@firebase/rules-unit-testing';
//Needed only for the FieldValue/Timestamp sentinels the fixtures write; the
//compat namespace is the one the compat Firestore instances understand.
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import fs from 'fs';
import assert from 'assert';

const projectId = 'compendium-tester';
const firebaseConfig = JSON.parse(fs.readFileSync('firebase.json').toString());
const port = firebaseConfig.emulators && firebaseConfig.emulators.firestore ? firebaseConfig.emulators.firestore.port : 8080;
const coverageUrl = `http://localhost:${port}/emulator/v1/projects/${projectId}:ruleCoverage.html`;

const rules = fs.readFileSync('firestore.rules', 'utf8');

//duplicated from src/actions/database.js
const PERMISSIONS_COLLECTION = 'permissions';
const CARDS_COLLECTION = 'cards';
const TAGS_COLLECTION = 'tags';
const SECTIONS_COLLECTION = 'sections';
const MAINTENANCE_COLLECTION = 'maintenance_tasks';
const AUTHORS_COLLECTION = 'authors';
const USERS_COLLECTION = 'users';
const MESSAGES_COLLECTION = 'messages';
const THREADS_COLLECTION = 'threads';
const STARS_COLLECTION = 'stars';
const READS_COLLECTION = 'reads';
const TWEETS_COLLECTION = 'tweets';
const READING_LISTS_COLLECTION = 'reading_lists';
const UPDATES_COLLECTION = 'updates';
const TOMBSTONES_COLLECTION = 'tombstones';
const CHATS_COLLECTION = 'chats';
const CHAT_MESSAGES_COLLECTION = 'chat_messages';

const adminUid = 'admin';
const bobUid = 'bob';
const sallyUid = 'sally';
const jerryUid = 'jerry';
const genericUid = 'generic';
const anonUid = 'anon';

const googleBaseAuth = {firebase: {sign_in_provider: 'google.com'}};
const anonBaseAuth = {firebase: {sign_in_provider: 'anonymous'}};

const adminAuth = {...googleBaseAuth, uid:adminUid, email:'admin@komoroske.com'};
const bobAuth = {...googleBaseAuth, uid:bobUid, email:'bob@gmail.com'};
const sallyAuth = {...googleBaseAuth, uid: sallyUid, email:'sally@gmail.com'};
const jerryAuth = {...googleBaseAuth, uid: jerryUid, email:'jerry@gmail.com'};
const genericAuth = {...googleBaseAuth, uid: genericUid, email: 'generic@gmail.com'};
const anonAuth = {...anonBaseAuth, uid: anonUid, email: ''};

const cardId = 'card';
const unpublishedCardId = 'unpublished-card';
const unpublishedCardIdSallyAuthor = 'unpublished-card-sally-author';
const unpublishedCardIdSallyEditor = 'unpublished-card-sally-editor';
const cardThreadCount = 10;
const cardThreadResolvedCount = 5;
const cardStarCount = 7;

//Production ids are `${uid}+${cardID}` (idForPersonalCardInfo). These fixtures
//previously had the two halves REVERSED, so every star/read test exercised an id
//shape the app never produces — which is why the create rules' missing id/uid
//binding went unnoticed.
const newStarCardId = cardId + 'new';
//A published card the anonymous user has NOT starred, so the star-add path can
//be exercised (cardId is seeded WITH an anon star, which is the unstar case).
const starlessCardId = 'card-no-star';
const starId = anonUid + '+' + cardId;
const newStarId = anonUid + '+' + newStarCardId;

const messageId = 'message';
const newMessageId = 'newMessage';

const updateId = 'update';
const newUpdateId = 'newUpdate';

//Set in the root `before` hook, torn down in `after`.
let testEnv = null;

//The mock-token builder REJECTS a `uid` field outright — the user id is passed
//as its own argument and echoed into `sub`/`user_id` — so uid is split off here
//and every other claim the fixtures set is forwarded verbatim, including the
//`firebase.sign_in_provider` block the anonymous-user rules read.
function tokenOptionsFor(auth) {
	const options = {...auth};
	delete options.uid;
	return options;
}

function authedApp(auth) {
	const context = auth ? testEnv.authenticatedContext(auth.uid, tokenOptionsFor(auth)) : testEnv.unauthenticatedContext();
	return context.firestore();
}

function addPermissionForUser(uid, permissionToSet) {
	return testEnv.withSecurityRulesDisabled(async (context) => {
		const db = context.firestore();
		await db.collection(PERMISSIONS_COLLECTION).doc(uid).set({[permissionToSet]:true}, {merge:true});
	});
}

//withSecurityRulesDisabled tears its context down the instant the callback
//resolves, so the whole fixture write has to happen inside it — hence the
//split, which leaves the fixture body itself untouched.
async function setupDatabase() {
	await testEnv.withSecurityRulesDisabled(context => seedFixtures(context.firestore()));
}

async function seedFixtures(db) {
	await db.collection(PERMISSIONS_COLLECTION).doc(adminUid).set({admin:true});
	await db.collection(PERMISSIONS_COLLECTION).doc(bobUid).set({viewUnpublished: true});
	await db.collection(PERMISSIONS_COLLECTION).doc(jerryUid).set({edit: true});
	await db.collection(CARDS_COLLECTION).doc(cardId).set({
		body: 'this is the body',
		title: 'this is the title',
		author: bobUid,
		permissions:{
			editCard: [sallyUid],
		} ,
		thread_count: cardThreadCount,
		thread_resolved_count: cardThreadResolvedCount,
		star_count: cardStarCount,
		star_count_manual: cardStarCount,
		published: true,
		references_inbound: {},
		references_info_inbound:{},
	});
	await db.collection(CARDS_COLLECTION).doc(starlessCardId).set({
		body: 'this is the body',
		title: 'this is the title',
		author: bobUid,
		published: true,
		star_count: cardStarCount,
		star_count_manual: cardStarCount,
		thread_count: cardThreadCount,
		thread_resolved_count: cardThreadResolvedCount,
	});
	await db.collection(CARDS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(updateId).set({
		foo:3,
	});
	await db.collection(CARDS_COLLECTION).doc(unpublishedCardId).set({
		body: 'this is the body',
		title: 'this is the title',
		author: bobUid,
		thread_count: cardThreadCount,
		thread_resolved_count: cardThreadResolvedCount,
		star_count: cardStarCount,
		star_count_manual: cardStarCount,
		published: false,
		references_inbound: {},
		references_info_inbound:{},
	});

	await db.collection(CARDS_COLLECTION).doc(unpublishedCardIdSallyAuthor).set({
		body: 'this is the body',
		title: 'this is the title',
		author: sallyUid,
		thread_count: cardThreadCount,
		thread_resolved_count: cardThreadResolvedCount,
		star_count: cardStarCount,
		star_count_manual: cardStarCount,
		published: false,
		references_inbound: {},
		references_info_inbound:{},
	});

	await db.collection(CARDS_COLLECTION).doc(unpublishedCardIdSallyEditor).set({
		body: 'this is the body',
		title: 'this is the title',
		permissions: {
			editCard: [sallyUid],
		},
		thread_count: cardThreadCount,
		thread_resolved_count: cardThreadResolvedCount,
		star_count: cardStarCount,
		star_count_manual: cardStarCount,
		published: false,
		references_inbound: {},
		references_info_inbound:{},
	});

	await db.collection(TAGS_COLLECTION).doc(cardId).set({
		foo:3,
	});
	await db.collection(TAGS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(updateId).set({
		foo:4,
	});

	await db.collection(SECTIONS_COLLECTION).doc(cardId).set({
		foo:3,
	});
	await db.collection(SECTIONS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(updateId).set({
		foo:4,
	});

	await db.collection(MAINTENANCE_COLLECTION).doc(cardId).set({
		foo: 3,
	});

	await db.collection(MESSAGES_COLLECTION).doc(messageId).set({
		message: 'blah',
		author: bobUid,
	});
	await db.collection(THREADS_COLLECTION).doc(messageId).set({
		author:bobUid,
		messages: [messageId]
	});
	//This is a star/read/reading-list by anon user, not bob, because we'll use
	//an anon user to test that they can create stars (they're allowed to)
	await db.collection(STARS_COLLECTION).doc(starId).set({
		owner: anonUid,
		card: cardId,
	});
	await db.collection(READS_COLLECTION).doc(starId).set({
		owner: anonUid,
		card: cardId,
	});
	await db.collection(READING_LISTS_COLLECTION).doc(anonUid).set({
		owner: anonUid,
		cards: [cardId],
	});
	await db.collection(READING_LISTS_COLLECTION).doc(anonUid).collection(UPDATES_COLLECTION).doc(messageId).set({
		foo: 3,
	});

	await db.collection(TWEETS_COLLECTION).doc(messageId).set({
		card: cardId,
	});

	// Setup chats and chat_messages
	await db.collection(CHATS_COLLECTION).doc(messageId).set({
		owner: bobUid,
		last_updated: firebase.firestore.FieldValue.serverTimestamp(),
		created: firebase.firestore.FieldValue.serverTimestamp(),
		title: 'Test Chat',
		background_length: 100,
		collection: {
			description: 'test-description',
			configuration: {
				setName: 'main',
				filterNames: [],
				sortName: 'default',
				sortReversed: false,
				viewMode: 'list',
				viewModeExtra: ''
			}
		},
		cards: [cardId],
		published: false
	});

	await db.collection(CHAT_MESSAGES_COLLECTION).doc(messageId).set({
		id: messageId,
		chat: messageId,
		message_index: 0,
		role: 'user',
		streaming: true,
		timestamp: firebase.firestore.FieldValue.serverTimestamp(),
		content: 'Test message'
	});
	
	// Setup a published chat
	const publishedChatId = 'published-chat';
	await db.collection(CHATS_COLLECTION).doc(publishedChatId).set({
		owner: bobUid,
		last_updated: firebase.firestore.FieldValue.serverTimestamp(),
		created: firebase.firestore.FieldValue.serverTimestamp(),
		title: 'Published Chat',
		background_length: 100,
		collection: {
			description: 'test-description',
			configuration: {
				setName: 'main',
				filterNames: [],
				sortName: 'default',
				sortReversed: false,
				viewMode: 'list',
				viewModeExtra: ''
			}
		},
		cards: [cardId],
		published: true
	});
	
	// Add a message to the published chat
	await db.collection(CHAT_MESSAGES_COLLECTION).doc(publishedChatId).set({
		id: publishedChatId,
		chat: publishedChatId,
		message_index: 0,
		role: 'user',
		streaming: true,
		timestamp: firebase.firestore.FieldValue.serverTimestamp(),
		content: 'Public message'
	});
}

beforeEach(async () => {
	// Clear the database between tests
	await testEnv.clearFirestore();
	await setupDatabase();
});

before(async () => {
	//The rules are uploaded for this projectId as part of standing the
	//environment up, which is what loadFirestoreRules used to do on its own.
	testEnv = await initializeTestEnvironment({
		projectId,
		firestore: {
			rules,
			host: 'localhost',
			port
		}
	});
});

after(async () => {
	await testEnv.cleanup();
	console.log(`View rule coverage information at ${coverageUrl}\n`);
});

describe('Compendium Rules', () => {
	it('allows a user to read and write only their own multi-edit chunk markers', async() => {
		const bobDB = authedApp(bobAuth);
		const own = bobDB.collection(USERS_COLLECTION).doc(bobUid).collection('multi_edit_chunks').doc('chunk');
		await assertSucceeds(own.set({next_index: 10}));
		await assertSucceeds(own.get());
		const other = bobDB.collection(USERS_COLLECTION).doc(sallyUid).collection('multi_edit_chunks').doc('chunk');
		await assertFails(other.set({next_index: 10}));
		await assertFails(other.get());
	});
	it('allows anyone to read a published card', async () => {
		const db = authedApp(null);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertSucceeds(card.get());
	});

	it('allows anyone to query for published card', async () => {
		const db = authedApp(null);
		const query = db.collection(CARDS_COLLECTION).where('published', '==', true);
		await assertSucceeds(query.get());
	});

	it('disallows default user to query for cards that may include ones that aren\t published', async () => {
		const db = authedApp(null);
		const query = db.collection(CARDS_COLLECTION);
		await assertFails(query.get());
	});

	it('disallows normal users permission to view unpublished cards', async() => {
		const db = authedApp(sallyAuth);
		const card = db.collection(CARDS_COLLECTION).doc(unpublishedCardId);
		await assertFails(card.get());
	});

	it ('allows users with viewUnpublished permission to view unpublished card', async() => {
		const db = authedApp(bobAuth);
		const card = db.collection(CARDS_COLLECTION).doc(unpublishedCardId);
		await assertSucceeds(card.get());
	});

	it ('allows users with edit permission to view unpublished card', async() => {
		const db = authedApp(jerryAuth);
		const card = db.collection(CARDS_COLLECTION).doc(unpublishedCardId);
		await assertSucceeds(card.get());
	});

	it ('allows users with editCard permission to view unpublished card', async() => {
		const db = authedApp(genericAuth);
		await addPermissionForUser(genericUid, 'editCard');
		const card = db.collection(CARDS_COLLECTION).doc(unpublishedCardId);
		await assertSucceeds(card.get());
	});

	it ('allows users with admin permission to view unpublished card', async() => {
		const db = authedApp(adminAuth);
		const card = db.collection(CARDS_COLLECTION).doc(unpublishedCardId);
		await assertSucceeds(card.get());
	});

	it ('allows users to view unpublished card they are an author of even without viewUnpublished permission', async() => {
		const db = authedApp(sallyAuth);
		const query = db.collection(CARDS_COLLECTION).where('published', '==', false).where('author', '==', sallyUid);
		await assertSucceeds(query.get());
	});

	it ('allows users to view unpublished card they are listed as editor of even without viewUnpublished permission', async() => {
		const db = authedApp(sallyAuth);
		const query = db.collection(CARDS_COLLECTION).where('published', '==', false).where('permissions.editCard', 'array-contains', sallyUid);
		await assertSucceeds(query.get());
	});

	it('allows admins to create a card', async() => {
		const db = authedApp(adminAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId + 'new');
		await assertSucceeds(card.set({tile:'foo', body:'foo', author:adminUid, updated: firebase.firestore.FieldValue.serverTimestamp(), revision: 1}));
	});

	it('allows users with edit permission to create a card', async() => {
		const db = authedApp(jerryAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId + 'new');
		await assertSucceeds(card.set({tile:'foo', body:'foo', author:jerryUid, updated: firebase.firestore.FieldValue.serverTimestamp(), revision: 1}));
	});

	it('allows users with createCard permission to create a card', async() => {
		const db = authedApp(genericAuth);
		await addPermissionForUser(genericUid, 'createCard');
		const card = db.collection(CARDS_COLLECTION).doc(cardId + 'new');
		await assertSucceeds(card.set({tile:'foo', body:'foo', author:genericUid, updated: firebase.firestore.FieldValue.serverTimestamp(), revision: 1}));
	});

	it('disallows admins to create a card they aren\'t author of', async() => {
		const db = authedApp(adminAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId + 'new');
		await assertFails(card.set({tile:'foo', body:'foo', author:bobUid}));
	});

	it('disallows creating a card without bumping updated', async() => {
		const db = authedApp(adminAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId + 'new');
		await assertFails(card.set({tile:'foo', body:'foo', author:adminUid}));
	});

	it('does not allow normal users to create a card', async() => {
		const db = authedApp(bobAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId + 'new');
		await assertFails(card.set({tile:'foo', body:'foo'}));
	});

	it('does not allow unauthenticated users to create a card', async() => {
		const db = authedApp(null);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.set({tile:'foo', body:'foo'}));
	});

	it('allows any non-anon users to increment thread_count', async() => {
		const db = authedApp(bobAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertSucceeds(card.update({thread_count: cardThreadCount + 1}));
	});

	it('disallows any anon users to increment thread_count', async() => {
		const db = authedApp(anonAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({thread_count: cardThreadCount + 1}));
	});

	//The next two tests exercise the increment/decrement behavior in general, effectively.
	it('disallows any non-anon users to increment thread_count by more than 1', async() => {
		const db = authedApp(genericAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({thread_count: cardThreadCount + 2}));
	});

	it('disallows any non-anon users to decrement thread_count', async() => {
		const db = authedApp(genericAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({thread_count: cardThreadCount - 1}));
	});

	it('disallows any non-anon users to modify another field while incremeting thread_count', async() => {
		const db = authedApp(genericAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({thread_count: cardThreadCount + 1, body:'other'}));
	});

	it('allows any non-anon users to decrement thread_count by 1 and increment resolved_thread_count by 1', async() => {
		const db = authedApp(bobAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertSucceeds(card.update({thread_count: cardThreadCount - 1, thread_resolved_count: cardThreadResolvedCount + 1}));
	});

	it('disallows any anon users to decrement thread_count by 1 and increment resolved_thread_count by 1', async() => {
		const db = authedApp(anonAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({thread_count: cardThreadCount - 1, thread_resolved_count: cardThreadResolvedCount + 1}));
	});

	it('disallows any non-anon users to increment thread_count by 1 and increment resolved_thread_count by 1', async() => {
		const db = authedApp(genericAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({thread_count: cardThreadCount + 1, thread_resolved_count: cardThreadResolvedCount + 1}));
	});

	it('disallows any non-anon users to decrement thread_count by 1 and increment resolved_thread_count by 1 if they have other fields', async() => {
		const db = authedApp(genericAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({thread_count: cardThreadCount - 1, thread_resolved_count: cardThreadResolvedCount + 1, body: 'foo'}));
	});

	//The star counters and the star document move together, in one batch, which
	//is exactly what the client's star-add/star-remove executors do. Bare
	//counter updates used to be accepted, which let any signed-in user inflate
	//star_count without ever starring anything.
	it('allows a signed in user to increment star_count by 1 alongside creating their star', async() => {
		const db = authedApp(anonAuth);
		const batch = db.batch();
		batch.update(db.collection(CARDS_COLLECTION).doc(starlessCardId), {star_count: cardStarCount + 1, star_count_manual: cardStarCount + 1});
		batch.set(db.collection(STARS_COLLECTION).doc(anonUid + '+' + starlessCardId), {owner: anonUid, card: starlessCardId});
		await assertSucceeds(batch.commit());
	});

	it('disallows incrementing star_count without creating the corresponding star', async() => {
		const db = authedApp(anonAuth);
		const card = db.collection(CARDS_COLLECTION).doc(starlessCardId);
		await assertFails(card.update({star_count: cardStarCount + 1, star_count_manual: cardStarCount + 1}));
	});

	it('disallows incrementing star_count again when the user already holds the star', async() => {
		const db = authedApp(anonAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({star_count: cardStarCount + 1, star_count_manual: cardStarCount + 1}));
	});

	it('disallows creating a star for one card while incrementing a different card', async() => {
		const db = authedApp(anonAuth);
		const batch = db.batch();
		batch.update(db.collection(CARDS_COLLECTION).doc(starlessCardId), {star_count: cardStarCount + 1, star_count_manual: cardStarCount + 1});
		batch.set(db.collection(STARS_COLLECTION).doc(anonUid + '+' + newStarCardId), {owner: anonUid, card: newStarCardId});
		await assertFails(batch.commit());
	});

	it('disallows moving the two star counters in opposite directions', async() => {
		const db = authedApp(anonAuth);
		const batch = db.batch();
		batch.update(db.collection(CARDS_COLLECTION).doc(starlessCardId), {star_count: cardStarCount + 1, star_count_manual: cardStarCount - 1});
		batch.set(db.collection(STARS_COLLECTION).doc(anonUid + '+' + starlessCardId), {owner: anonUid, card: starlessCardId});
		await assertFails(batch.commit());
	});

	it('disallows any nonauthenticated users to increment star_count by 1', async() => {
		const db = authedApp(null);
		const card = db.collection(CARDS_COLLECTION).doc(starlessCardId);
		await assertFails(card.update({star_count: cardStarCount + 1, star_count_manual: cardStarCount + 1}));
	});

	it('disallows any signed in users to increment star_count by 1 if they edit other fields', async() => {
		const db = authedApp(anonAuth);
		const card = db.collection(CARDS_COLLECTION).doc(starlessCardId);
		await assertFails(card.update({star_count: cardStarCount + 1, thread_count: cardThreadCount + 1}));
	});

	it('allows a signed in user to decrement star_count by 1 alongside deleting their star', async() => {
		const db = authedApp(anonAuth);
		const batch = db.batch();
		batch.update(db.collection(CARDS_COLLECTION).doc(cardId), {star_count: cardStarCount - 1, star_count_manual: cardStarCount - 1});
		batch.delete(db.collection(STARS_COLLECTION).doc(starId));
		await assertSucceeds(batch.commit());
	});

	it('disallows decrementing star_count without deleting the corresponding star', async() => {
		const db = authedApp(anonAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({star_count: cardStarCount - 1, star_count_manual: cardStarCount - 1}));
	});

	it('disallows any nonauthenticated users to decrement star_count by 1', async() => {
		const db = authedApp(null);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({star_count: cardStarCount - 1, star_count_manual: cardStarCount - 1}));
	});

	it('disallows any signed in users to decrement star_count by 1 if they edit other fields', async() => {
		const db = authedApp(anonAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({star_count: cardStarCount - 1, thread_count: cardThreadCount + 1}));
	});

	it('allows any non-anon user to update the updated_message timestamp to now',async() => {
		const db = authedApp(bobAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertSucceeds(card.update({updated_message: firebase.firestore.FieldValue.serverTimestamp()}));
	});

	it('disallows any non-anon user to update the updated_message timestamp to now',async() => {
		const db = authedApp(genericAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({updated_message: new Date(2015,10,10)}));
	});

	it('disallows any non-anon user to update the updated_message timestamp to now if they also change another field',async() => {
		const db = authedApp(genericAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({updated_message: firebase.firestore.FieldValue.serverTimestamp(), star_count: cardStarCount + 1}));
	});

	it('disallows any anon user to update the updated_message timestamp to now',async() => {
		const db = authedApp(anonAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({updated_message: firebase.firestore.FieldValue.serverTimestamp()}));
	});

	it('allows any non-anon user to update the updated_message timestamp to now while also incrementing thread_count',async() => {
		const db = authedApp(bobAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertSucceeds(card.update({updated_message: firebase.firestore.FieldValue.serverTimestamp(), thread_count: cardThreadCount + 1}));
	});

	it('disallows any anon user to update the updated_message timestamp to now while also incrementing thread_count',async() => {
		const db = authedApp(anonAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({updated_message: firebase.firestore.FieldValue.serverTimestamp(), thread_count: cardThreadCount + 1}));
	});

	it('disallows any non-anon user to update the updated_message timestamp to now if they decrement incrementing thread_count',async() => {
		const db = authedApp(genericAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({updated_message: firebase.firestore.FieldValue.serverTimestamp(), thread_count: cardThreadCount - 1}));
	});

	it('disallows any non-anon user to update the updated_message timestamp to now while incrementing thread_count if they also touch another field',async() => {
		const db = authedApp(genericAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({updated_message: firebase.firestore.FieldValue.serverTimestamp(), thread_count: cardThreadCount + 1, star_count: cardStarCount + 1}));
	});

	it('disallows any non-admin user to set arbitrary field on card', async () => {
		const db = authedApp(genericAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({foo:5}));
	});

	it('disallows an editor from editing card content without bumping updated', async() => {
		const db = authedApp(jerryAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({foo:5}));
	});

	it('disallows an editor from editing card content with a non-request-time updated', async() => {
		const db = authedApp(jerryAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({foo:5, updated: new Date(2015,10,10)}));
	});

	it('allows an admin to reset vestigial tweet counters without bumping updated', async() => {
		const db = authedApp(adminAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertSucceeds(card.update({tweet_count: 0, last_tweeted: new Date(0)}));
	});

	it('disallows a non-admin editor from writing tweet counters', async() => {
		const db = authedApp(jerryAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({tweet_count: 0, last_tweeted: new Date(0)}));
	});

	it('allows users with edit permission to arbitrarily edit a card', async () => {
		const db = authedApp(jerryAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertSucceeds(card.update({foo:5, updated: firebase.firestore.FieldValue.serverTimestamp(), revision: firebase.firestore.FieldValue.increment(1)}));
	});

	it('allows users with editCard permission to arbitrarily edit a card', async () => {
		const db = authedApp(genericAuth);
		await addPermissionForUser(genericUid, 'editCard');
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertSucceeds(card.update({foo:5, updated: firebase.firestore.FieldValue.serverTimestamp(), revision: firebase.firestore.FieldValue.increment(1)}));
	});

	it('allows users explicitly marked as author for that card to arbitrarily edit a card', async () => {
		//bob is explictly the author
		const db = authedApp(bobAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertSucceeds(card.update({foo:5, updated: firebase.firestore.FieldValue.serverTimestamp(), revision: firebase.firestore.FieldValue.increment(1)}));
	});

	it('allows users explicitly marked as editors for that card to arbitrarily edit a card', async () => {
		//Sally is explicitly listed as an editor on the card
		const db = authedApp(sallyAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertSucceeds(card.update({foo:5, updated: firebase.firestore.FieldValue.serverTimestamp(), revision: firebase.firestore.FieldValue.increment(1)}));
	});

	it('allows users explicitly marked as editors to arbitrarily edit a card', async () => {
		//jerry has blanket edit permission
		const db = authedApp(jerryAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertSucceeds(card.update({foo:5, updated: firebase.firestore.FieldValue.serverTimestamp(), revision: firebase.firestore.FieldValue.increment(1)}));
	});

	//The card revision clock (shared/card-revision.ts): a content write must
	//advance `revision` by exactly one, a create starts it at 1, and the
	//counter and inbound-reference-mirror branches must leave it alone. The
	//seeded fixture card has NO revision (legacy), so it reads as 0.
	describe('card revision', () => {
		const stamp = () => firebase.firestore.FieldValue.serverTimestamp();
		const inc = (n = 1) => firebase.firestore.FieldValue.increment(n);
		const seedRevision = (id, revision) => testEnv.withSecurityRulesDisabled(context =>
			context.firestore().collection(CARDS_COLLECTION).doc(id).update({revision}));
		//withSecurityRulesDisabled discards the callback's value.
		const storedRevision = async (id) => {
			let value;
			await testEnv.withSecurityRulesDisabled(async context => {
				const snapshot = await context.firestore().collection(CARDS_COLLECTION).doc(id).get();
				value = snapshot.data().revision;
			});
			return value;
		};

		//Global edit (jerry), the card's author (bob) and a per-card editor
		//(sally) all reach the content clause through different branches.
		for (const [who, auth] of [['an admin', () => adminAuth], ['an editor', () => jerryAuth], ['the author', () => bobAuth], ['a per-card editor', () => sallyAuth]]) {
			it(`allows ${who} a content write that advances revision by one, as a literal or an increment`, async () => {
				await seedRevision(cardId, 5);
				const card = authedApp(auth()).collection(CARDS_COLLECTION).doc(cardId);
				await assertSucceeds(card.update({body: 'a', updated: stamp(), revision: 6}));
				await assertSucceeds(card.update({body: 'b', updated: stamp(), revision: inc()}));
				assert.strictEqual(await storedRevision(cardId), 7);
			});

			it(`denies ${who} a content write that skips, repeats, lowers, omits, or mistypes the revision`, async () => {
				await seedRevision(cardId, 5);
				const card = authedApp(auth()).collection(CARDS_COLLECTION).doc(cardId);
				await assertFails(card.update({body: 'x', updated: stamp(), revision: 7}));
				await assertFails(card.update({body: 'x', updated: stamp(), revision: 5}));
				await assertFails(card.update({body: 'x', updated: stamp(), revision: 4}));
				await assertFails(card.update({body: 'x', updated: stamp()}));
				await assertFails(card.update({body: 'x', updated: stamp(), revision: '6'}));
				await assertFails(card.update({body: 'x', updated: stamp(), revision: inc(2)}));
			});
		}

		it('treats a legacy card with no revision as 0: 1 or increment(1) is accepted, 2 is not', async () => {
			const card = authedApp(jerryAuth).collection(CARDS_COLLECTION).doc(cardId);
			await assertFails(card.update({body: 'x', updated: stamp(), revision: 2}));
			await assertSucceeds(card.update({body: 'x', updated: stamp(), revision: inc()}));
			assert.strictEqual(await storedRevision(cardId), 1);
		});

		//AN EDITOR'S CONTENT EDIT OF AN UNPUBLISHED CARD (#778). The fixture
		//card above is published; on an unpublished one the non-admin branch
		//used to spend the rules engine's 1,000-expression budget in the
		//inbound-reference check (whose unpublished path re-evaluates the
		//caller's permissions) before reaching the content update, and the
		//edit was denied — found by replaying the executors' own batches
		//(below), where every card is unpublished. Prod has one editor, an
		//admin, so no one had hit it. Both a small card and the app's full
		//field set, so the cause is pinned as publication, not size.
		it('admits a non-admin editor\'s content update of an unpublished card', async () => {
			await testEnv.withSecurityRulesDisabled(context => context.firestore().collection(CARDS_COLLECTION).doc('rev-small').set({body: 'n', author: jerryUid, published: false, updated: stamp(), revision: 1}));
			await assertSucceeds(authedApp(jerryAuth).collection(CARDS_COLLECTION).doc('rev-small').update({body: 'e', updated: stamp(), revision: inc()}));
			const full = {
				id: 'rev-full', name: 'rev-full', title: 'Full', body: '<p>full</p>', section: '', card_type: 'content',
				author: jerryUid, collaborators: [], permissions: {editCard: []}, published: false, tags: [], slugs: [],
				references: {}, references_info: {}, references_inbound: {}, references_info_inbound: {},
				star_count: 0, star_count_manual: 0, thread_count: 0, thread_resolved_count: 0,
				tweet_count: 0, tweet_favorite_count: 0, tweet_retweet_count: 0, last_tweeted: new firebase.firestore.Timestamp(0, 0),
				auto_todo_overrides: {}, flags: {}, font_size_boost: {}, images: [], notes: '', todo: '', sort_order: 1,
				nlp_tokens: {}, nlp_search_tokens: {}, nlp_source_fingerprint: '', nlp_version: 1,
				created: stamp(), updated: stamp(), updated_substantive: stamp(), updated_message: stamp(), revision: 1,
			};
			await testEnv.withSecurityRulesDisabled(context => context.firestore().collection(CARDS_COLLECTION).doc('rev-full').set(full));
			const card = authedApp(jerryAuth).collection(CARDS_COLLECTION).doc('rev-full');
			await assertSucceeds(card.update({body: '<p>edited</p>', nlp_tokens: {}, nlp_search_tokens: {}, nlp_source_fingerprint: 'x', nlp_version: 1, updated: stamp(), updated_substantive: stamp(), revision: inc()}));
			assert.strictEqual(await storedRevision('rev-full'), 2);
		});

		it('requires revision 1 on create, by literal or increment, and refuses 0 or absent', async () => {
			const db = authedApp(jerryAuth);
			await assertSucceeds(db.collection(CARDS_COLLECTION).doc('rev-create-1').set({body: 'n', author: jerryUid, updated: stamp(), revision: 1}));
			await assertSucceeds(db.collection(CARDS_COLLECTION).doc('rev-create-2').set({body: 'n', author: jerryUid, updated: stamp(), revision: inc()}));
			await assertFails(db.collection(CARDS_COLLECTION).doc('rev-create-3').set({body: 'n', author: jerryUid, updated: stamp(), revision: 0}));
			await assertFails(db.collection(CARDS_COLLECTION).doc('rev-create-4').set({body: 'n', author: jerryUid, updated: stamp()}));
		});

		it('judges a batch by its final state: two increments on one card are +2 and denied; one increment plus an inbound-only update is allowed', async () => {
			await seedRevision(cardId, 5);
			const db = authedApp(jerryAuth);
			const card = db.collection(CARDS_COLLECTION).doc(cardId);
			const twice = db.batch();
			twice.update(card, {body: 'a', updated: stamp(), revision: inc()});
			twice.update(card, {title: 'b', updated: stamp(), revision: inc()});
			await assertFails(twice.commit());
			const once = db.batch();
			once.update(card, {body: 'a', updated: stamp(), revision: inc()});
			once.update(card, {['references_inbound.' + unpublishedCardId]: true, ['references_info_inbound.' + unpublishedCardId + '.link']: '', updated: stamp()});
			await assertSucceeds(once.commit());
			assert.strictEqual(await storedRevision(cardId), 6);
		});

		it('leaves the counter paths revision-neutral: unchanged is allowed, a bump is denied', async () => {
			await seedRevision(cardId, 5);
			const db = authedApp(jerryAuth);
			const card = db.collection(CARDS_COLLECTION).doc(cardId);
			await assertSucceeds(card.update({thread_count: cardThreadCount + 1}));
			await assertFails(card.update({thread_count: cardThreadCount + 2, revision: inc()}));
			await assertFails(card.update({updated_message: stamp(), revision: inc()}));
			//A star write is bound to the user's own star document in the same commit.
			const starDb = authedApp(genericAuth);
			await addPermissionForUser(genericUid, 'star');
			const starCard = starDb.collection(CARDS_COLLECTION).doc(cardId);
			const bumping = starDb.batch();
			bumping.update(starCard, {star_count: cardStarCount + 1, star_count_manual: cardStarCount + 1, revision: inc()});
			bumping.set(starDb.collection(STARS_COLLECTION).doc(genericUid + '+' + cardId), {owner: genericUid, card: cardId});
			await assertFails(bumping.commit());
		});

		it('leaves the inbound-reference mirror revision-neutral: unchanged is allowed, a bump without content is denied for a createCard-only user', async () => {
			await seedRevision(cardId, 5);
			await addPermissionForUser(genericUid, 'createCard');
			const card = authedApp(genericAuth).collection(CARDS_COLLECTION).doc(cardId);
			await assertSucceeds(card.update({['references_inbound.' + unpublishedCardId]: true, ['references_info_inbound.' + unpublishedCardId + '.link']: '', updated: stamp()}));
			await assertFails(card.update({['references_inbound.' + unpublishedCardId]: true, ['references_info_inbound.' + unpublishedCardId + '.link']: '', updated: stamp(), revision: inc()}));
		});
	});

	it('allows admins to read card updates', async() => {
		const db = authedApp(adminAuth);
		const update = db.collection(CARDS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(updateId);
		await assertSucceeds(update.get());
	});

	it('allows explicitly listed author for a card to read card updates', async() => {
		const db = authedApp(bobAuth);
		const update = db.collection(CARDS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(updateId);
		await assertSucceeds(update.get());
	});

	it('allows explicitly listed editors for a card to read card updates', async() => {
		const db = authedApp(sallyAuth);
		const update = db.collection(CARDS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(updateId);
		await assertSucceeds(update.get());
	});

	it('allows explicitly listed editors to read card updates', async() => {
		const db = authedApp(jerryAuth);
		const update = db.collection(CARDS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(updateId);
		await assertSucceeds(update.get());
	});

	it('allows admins to set card updates', async() => {
		const db = authedApp(adminAuth);
		const update = db.collection(CARDS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(newUpdateId);
		await assertSucceeds(update.set({foo:4}));
	});

	it('allows explicitly listed editors for a card to set card updates', async() => {
		const db = authedApp(sallyAuth);
		const update = db.collection(CARDS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(newUpdateId);
		await assertSucceeds(update.set({foo:4}));
	});

	it('allows explicitly listed editors to set card updates', async() => {
		const db = authedApp(jerryAuth);
		const update = db.collection(CARDS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(newUpdateId);
		await assertSucceeds(update.set({foo:4}));
	});

	it('disallows users from reading card updates', async() => {
		const db = authedApp(genericAuth);
		const update = db.collection(CARDS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(updateId);
		await assertFails(update.get());
	});

	it('disallows users from setting card updates', async() => {
		const db = authedApp(genericAuth);
		const update = db.collection(CARDS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(newUpdateId);
		await assertFails(update.set({foo:4}));
	});

	it('allows everyone to read tags collection', async() => {
		const db = authedApp(null);
		const tag = db.collection(TAGS_COLLECTION).doc(cardId);
		await assertSucceeds(tag.get());
	});

	it('allows admins to set tags collection', async() => {
		const db = authedApp(adminAuth);
		const tag = db.collection(TAGS_COLLECTION).doc(cardId);
		await assertSucceeds(tag.set({bar: 3}));
	});

	it('allows users with edit privileges to set tags collection', async() => {
		const db = authedApp(jerryAuth);
		const tag = db.collection(TAGS_COLLECTION).doc(cardId);
		await assertSucceeds(tag.set({bar: 3}));
	});

	it('allows users with editTag privilegs to set tags collection', async() => {
		const db = authedApp(genericAuth);
		await addPermissionForUser(genericUid, 'editTag');
		const tag = db.collection(TAGS_COLLECTION).doc(cardId);
		await assertSucceeds(tag.set({bar: 3}));
	});

	it('disallows everyone to set tags collection', async() => {
		const db = authedApp(bobAuth);
		const tag = db.collection(TAGS_COLLECTION).doc(cardId);
		await assertFails(tag.set({bar: 3}));
	});

	it('disallows everyone from reading tag updates collection', async() => {
		const db = authedApp(bobAuth);
		const update = db.collection(TAGS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(updateId);
		await assertFails(update.get());
	});

	it('allows admin to set tag updates collection', async() => {
		const db = authedApp(adminAuth);
		const update = db.collection(TAGS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(updateId);
		await assertSucceeds(update.set({bar: 3}));
	});

	it('allows users with edit privilege to set tag updates collection', async() => {
		const db = authedApp(jerryAuth);
		const update = db.collection(TAGS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(updateId);
		await assertSucceeds(update.set({bar: 3}));
	});

	it('allows users with editTag privilege to set tag updates collection', async() => {
		const db = authedApp(genericAuth);
		await addPermissionForUser(genericUid, 'editTag');
		const update = db.collection(TAGS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(updateId);
		await assertSucceeds(update.set({bar: 3}));
	});

	it('allows everyone to read sections collection', async() => {
		const db = authedApp(null);
		const section = db.collection(SECTIONS_COLLECTION).doc(cardId);
		await assertSucceeds(section.get());
	});

	it('allows admins to set sections collection', async() => {
		const db = authedApp(adminAuth);
		const section = db.collection(SECTIONS_COLLECTION).doc(cardId);
		await assertSucceeds(section.set({bar: 3}));
	});

	it('allows users with edit privileges to set sections collection', async() => {
		const db = authedApp(jerryAuth);
		const section = db.collection(SECTIONS_COLLECTION).doc(cardId);
		await assertSucceeds(section.set({bar: 3}));
	});

	it('allows users with editSection privileges to set sections collection', async() => {
		const db = authedApp(genericAuth);
		await addPermissionForUser(genericUid,'editSection');
		const section = db.collection(SECTIONS_COLLECTION).doc(cardId);
		await assertSucceeds(section.set({bar: 3}));
	});

	it('disallows everyone to set sections collection', async() => {
		const db = authedApp(bobAuth);
		const section = db.collection(SECTIONS_COLLECTION).doc(cardId);
		await assertFails(section.set({bar: 3}));
	});

	it('disallows everyone from reading section updates collection', async() => {
		const db = authedApp(bobAuth);
		const update = db.collection(SECTIONS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(updateId);
		await assertFails(update.get());
	});

	it('allows admin to set section updates collection', async() => {
		const db = authedApp(adminAuth);
		const update = db.collection(SECTIONS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(updateId);
		await assertSucceeds(update.set({bar: 3}));
	});

	it('allows users with edit privileges to set section updates collection', async() => {
		const db = authedApp(jerryAuth);
		const update = db.collection(SECTIONS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(updateId);
		await assertSucceeds(update.set({bar: 3}));
	});

	it('allows users with editSection privileges to set section updates collection', async() => {
		const db = authedApp(genericAuth);
		await addPermissionForUser(genericUid, 'editSection');
		const update = db.collection(SECTIONS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(updateId);
		await assertSucceeds(update.set({bar: 3}));
	});

	it('allows admins to read maintenance tasks', async() => {
		const db = authedApp(adminAuth);
		const task = db.collection(MAINTENANCE_COLLECTION).doc(cardId);
		await assertSucceeds(task.get());
	});

	it('allows admins to set maintenance tasks', async() => {
		const db = authedApp(adminAuth);
		const task = db.collection(MAINTENANCE_COLLECTION).doc(cardId);
		await assertSucceeds(task.set({foo:4}));
	});

	it('disallows users from reading maintenance tasks', async() => {
		const db = authedApp(bobAuth);
		const task = db.collection(MAINTENANCE_COLLECTION).doc(cardId);
		await assertFails(task.get());
	});

	it('disallows users from setting maintenance tasks', async() => {
		const db = authedApp(bobAuth);
		const task = db.collection(MAINTENANCE_COLLECTION).doc(cardId);
		await assertFails(task.set({foo:4}));
	});

	it('allows users to read back their permissions object', async() => {
		const db = authedApp(bobAuth);
		await assertSucceeds(db.collection(PERMISSIONS_COLLECTION).doc(bobUid).get());
	});

	it('disallows users to read back other users permissions object', async() => {
		const db = authedApp(bobAuth);
		await assertFails(db.collection(PERMISSIONS_COLLECTION).doc(sallyUid).get());
	});

	it('disallows users to modify their permissions object', async() => {
		const db = authedApp(bobAuth);
		await assertFails(db.collection(PERMISSIONS_COLLECTION).doc(bobUid).update({admin:true}));
	});

	it('allows admins to read back other users permissions object', async() => {
		const db = authedApp(adminAuth);
		await assertSucceeds(db.collection(PERMISSIONS_COLLECTION).doc(sallyUid).get());
	});

	it('allows admins to set other users permissions object that don\'t contain admin keys', async() => {
		const db = authedApp(adminAuth);
		await assertSucceeds(db.collection(PERMISSIONS_COLLECTION).doc(sallyUid).set({edit: true, viewUnpublished: true}));
	});

	it('disallows even admins to set other users permissions object that do contain admin keys', async() => {
		const db = authedApp(adminAuth);
		await assertFails(db.collection(PERMISSIONS_COLLECTION).doc(sallyUid).set({admin: true, viewUnpublished: true}));
	});

	it('allows admins to delete users permissions object', async() => {
		const db = authedApp(adminAuth);
		await db.collection(PERMISSIONS_COLLECTION).doc(genericUid).set({foo:true});
		await assertSucceeds(db.collection(PERMISSIONS_COLLECTION).doc(genericUid).delete());
	});

	it('anyone may read authors objects', async() => {
		const db = authedApp(null);
		await assertSucceeds(db.collection(AUTHORS_COLLECTION).doc(bobUid).get());
	});

	it('users may modify their own author object', async() => {
		const db = authedApp(bobAuth);
		await assertSucceeds(db.collection(AUTHORS_COLLECTION).doc(bobUid).set({bob:true}));
	});

	it('users may not modify others author object', async() => {
		const db = authedApp(bobAuth);
		await assertFails(db.collection(AUTHORS_COLLECTION).doc(sallyUid).set({bob:true}));
	});

	it('admins may modify others author object, but only if they don\'t set any keys', async() => {
		const db = authedApp(adminAuth);
		await assertSucceeds(db.collection(AUTHORS_COLLECTION).doc('newUid').set({}, {merge: true}));
	});

	it('admins may not modify others author object if they set any keys', async() => {
		const db = authedApp(adminAuth);
		await assertFails(db.collection(AUTHORS_COLLECTION).doc('newUid').set({bob:true}, {merge: true}));
	});

	it('users may modify their own user object', async() => {
		const db = authedApp(bobAuth);
		await assertSucceeds(db.collection(USERS_COLLECTION).doc(bobUid).set({bob:true}));
	});

	it('users may read their own user object', async() => {
		const db = authedApp(bobAuth);
		await assertSucceeds(db.collection(USERS_COLLECTION).doc(bobUid).get());
	});

	it('users may not modify others user object', async() => {
		const db = authedApp(bobAuth);
		await assertFails(db.collection(USERS_COLLECTION).doc(sallyUid).set({bob:true}));
	});

	it('users may not read others user object', async() => {
		const db = authedApp(bobAuth);
		await assertFails(db.collection(USERS_COLLECTION).doc(sallyUid).get());
	});

	it('allows anyone to read messages', async() => {
		const db = authedApp(null);
		await assertSucceeds(db.collection(MESSAGES_COLLECTION).doc(messageId).get());
	});

	it('allows anyone to update messages they created', async() => {
		const db = authedApp(bobAuth);
		const message = db.collection(MESSAGES_COLLECTION).doc(messageId);
		await assertSucceeds(message.update({message: 'new message'}));
	});

	it('allows admins to update any message', async() => {
		const db = authedApp(adminAuth);
		const message = db.collection(MESSAGES_COLLECTION).doc(messageId);
		await assertSucceeds(message.update({message: 'new message'}));
	});

	it('disallows users who didn\'t create a message to update it', async() => {
		const db = authedApp(sallyAuth);
		const message = db.collection(MESSAGES_COLLECTION).doc(messageId);
		await assertFails(message.update({message: 'new message'}));
	});

	it('allows any non anonymous user to create a message if they are marked as author', async() => {
		const db = authedApp(bobAuth);
		const message = db.collection(MESSAGES_COLLECTION).doc(newMessageId);
		await assertSucceeds(message.set({author: bobUid, message: 'new message'}));
	});

	it('disallows any non anonymous user to create a message if they are not marked as author', async() => {
		const db = authedApp(sallyAuth);
		const message = db.collection(MESSAGES_COLLECTION).doc(newMessageId);
		await assertFails(message.set({author: bobUid, message: 'new message'}));
	});

	it('disallows any anonymous user to create a message even if they are marked as author', async() => {
		const db = authedApp(anonAuth);
		const message = db.collection(MESSAGES_COLLECTION).doc(newMessageId);
		await assertFails(message.set({author: anonUid, message: 'new message'}));
	});

	it('allows anyone to read threads', async() => {
		const db = authedApp(null);
		await assertSucceeds(db.collection(THREADS_COLLECTION).doc(messageId).get());
	});

	it('allows anyone to update threads they created', async() => {
		const db = authedApp(bobAuth);
		const thread = db.collection(THREADS_COLLECTION).doc(messageId);
		await assertSucceeds(thread.update({resolved: true}));
	});

	it('allows admins to update any thread', async() => {
		const db = authedApp(adminAuth);
		const thread = db.collection(THREADS_COLLECTION).doc(messageId);
		await assertSucceeds(thread.update({resolved: true}));
	});

	it('disallows users who didn\'t create a thread to update it', async() => {
		const db = authedApp(sallyAuth);
		const thread = db.collection(THREADS_COLLECTION).doc(messageId);
		await assertFails(thread.update({resolved: true}));
	});

	it('allows any non anonymous user to create a thread if they are marked as author', async() => {
		const db = authedApp(bobAuth);
		const thread = db.collection(THREADS_COLLECTION).doc(newMessageId);
		await assertSucceeds(thread.set({author: bobUid}));
	});

	it('disallows any non anonymous user to create a thread if they are not marked as author', async() => {
		const db = authedApp(sallyAuth);
		const thread = db.collection(THREADS_COLLECTION).doc(newMessageId);
		await assertFails(thread.set({author: bobUid}));
	});

	it('disallows any anonymous user to create a thread even if they are marked as author', async() => {
		const db = authedApp(anonAuth);
		const thread = db.collection(THREADS_COLLECTION).doc(newMessageId);
		await assertFails(thread.set({author: anonUid}));
	});

	it('allows non-authors to update a thraed if they are not anonymous and it only adds a message', async() => {
		const db = authedApp(sallyAuth);
		const thread = db.collection(THREADS_COLLECTION).doc(messageId);
		await assertSucceeds(thread.update({messages: firebase.firestore.FieldValue.arrayUnion(newMessageId), updated:firebase.firestore.FieldValue.serverTimestamp()}));
	});

	it('disallows anonymous users to update a non-author thread even if it only adds message', async() => {
		const db = authedApp(anonAuth);
		const thread = db.collection(THREADS_COLLECTION).doc(messageId);
		await assertFails(thread.update({messages: firebase.firestore.FieldValue.arrayUnion(newMessageId), updated: firebase.firestore.FieldValue.serverTimestamp()}));
	});

	it('allows any user to create a star they own', async() => {
		const db = authedApp(anonAuth);
		const star = db.collection(STARS_COLLECTION).doc(newStarId);
		await assertSucceeds(star.set({owner:anonUid, card: newStarCardId}));
	});

	//Regression: createIsOwner() validates the `owner` FIELD, never the document
	//PATH, so an attacker could create a doc they own at ANOTHER user's canonical
	//id — permanently denying that user's own star write (set on an existing doc
	//evaluates as update) and denying their replay preflight, which the aux queue
	//treats as permanent and DISCARDS.
	it('disallows creating a star at another user\'s canonical id (path squatting)', async() => {
		const db = authedApp(sallyAuth);
		const squatted = db.collection(STARS_COLLECTION).doc(anonUid + '+' + newStarCardId);
		await assertFails(squatted.set({owner: sallyUid, card: newStarCardId}));
	});

	it('disallows creating a star whose id does not match its own card field', async() => {
		const db = authedApp(anonAuth);
		const mismatched = db.collection(STARS_COLLECTION).doc(anonUid + '+' + newStarCardId);
		await assertFails(mismatched.set({owner: anonUid, card: 'some-other-card'}));
	});

	it('disallows user to create a star they don\'t own', async() => {
		const db = authedApp(sallyAuth);
		const star = db.collection(STARS_COLLECTION).doc(newStarId);
		await assertFails(star.set({owner:anonUid, card: newStarCardId}));
	});

	it('allows any user to update a star they own', async() => {
		const db = authedApp(anonAuth);
		const star = db.collection(STARS_COLLECTION).doc(starId);
		await assertSucceeds(star.update({card: newMessageId}));
	});

	it('disallows user to update a star they don\'t own', async() => {
		const db = authedApp(sallyAuth);
		const star = db.collection(STARS_COLLECTION).doc(starId);
		await assertFails(star.update({card: newMessageId}));
	});

	it('allows any user to delete a star they own', async() => {
		const db = authedApp(anonAuth);
		const star = db.collection(STARS_COLLECTION).doc(starId);
		await assertSucceeds(star.delete());
	});

	it('disallows user to delete a star they don\'t own', async() => {
		const db = authedApp(sallyAuth);
		const star = db.collection(STARS_COLLECTION).doc(starId);
		await assertFails(star.delete());
	});

	it('allows any user to read a star they own', async() => {
		const db = authedApp(anonAuth);
		const star = db.collection(STARS_COLLECTION).doc(starId);
		await assertSucceeds(star.get());
	});

	it('disallows user to read a star they don\'t own', async() => {
		const db = authedApp(sallyAuth);
		const star = db.collection(STARS_COLLECTION).doc(starId);
		await assertFails(star.get());
	});

	//Regression: the offline star-replay preflight GETs a star that may not
	//exist yet, to decide whether the original batch committed. `updateIsOwner()`
	//null-dereferences resource.data for a missing document, so the rule ERRORED
	//instead of returning "not exists" — and the queue classified that
	//permission-denied as permanent and silently DISCARDED the user's star.
	//Production ids are `${uid}+${cardID}` (idForPersonalCardInfo).
	it('allows a user to read their OWN not-yet-existing star (replay preflight)', async() => {
		const db = authedApp(anonAuth);
		const missing = db.collection(STARS_COLLECTION).doc(anonUid + '+' + 'card-that-was-never-starred');
		await assertSucceeds(missing.get());
	});

	it('disallows reading a not-yet-existing star belonging to someone else', async() => {
		const db = authedApp(sallyAuth);
		const missing = db.collection(STARS_COLLECTION).doc(anonUid + '+' + 'card-that-was-never-starred');
		await assertFails(missing.get());
	});

	it('allows a user to read their OWN not-yet-existing read (same hazard)', async() => {
		const db = authedApp(anonAuth);
		const missing = db.collection(READS_COLLECTION).doc(anonUid + '+' + 'card-that-was-never-read');
		await assertSucceeds(missing.get());
	});

	it('disallows reading a not-yet-existing read belonging to someone else', async() => {
		const db = authedApp(sallyAuth);
		const missing = db.collection(READS_COLLECTION).doc(anonUid + '+' + 'card-that-was-never-read');
		await assertFails(missing.get());
	});

	it('allows any user to create a read they own', async() => {
		const db = authedApp(anonAuth);
		const read = db.collection(READS_COLLECTION).doc(newStarId);
		await assertSucceeds(read.set({owner:anonUid, card: newStarCardId}));
	});

	it('disallows user to create a read they don\'t own', async() => {
		const db = authedApp(sallyAuth);
		const read = db.collection(READS_COLLECTION).doc(newStarId);
		await assertFails(read.set({owner:anonUid, card: newStarCardId}));
	});

	it('allows any user to update a read they own', async() => {
		const db = authedApp(anonAuth);
		const read = db.collection(READS_COLLECTION).doc(starId);
		await assertSucceeds(read.update({card: newMessageId}));
	});

	it('disallows user to update a read they don\'t own', async() => {
		const db = authedApp(sallyAuth);
		const read = db.collection(READS_COLLECTION).doc(starId);
		await assertFails(read.update({card: newMessageId}));
	});

	it('allows any user to delete a read they own', async() => {
		const db = authedApp(anonAuth);
		const read = db.collection(READS_COLLECTION).doc(starId);
		await assertSucceeds(read.delete());
	});

	it('disallows user to delete a read they don\'t own', async() => {
		const db = authedApp(sallyAuth);
		const read = db.collection(READS_COLLECTION).doc(starId);
		await assertFails(read.delete());
	});

	it('allows any user to read a read they own', async() => {
		const db = authedApp(anonAuth);
		const read = db.collection(READS_COLLECTION).doc(starId);
		await assertSucceeds(read.get());
	});

	it('disallows user to read a read they don\'t own', async() => {
		const db = authedApp(sallyAuth);
		const read = db.collection(READS_COLLECTION).doc(starId);
		await assertFails(read.get());
	});

	it('allows anyone to read tweets info', async() => {
		const db = authedApp(null);
		const tweet = db.collection(TWEETS_COLLECTION).doc(messageId);
		await assertSucceeds(tweet.get());
	});

	it('disallows users to set tweets info', async() => {
		const db = authedApp(bobAuth);
		const tweet = db.collection(TWEETS_COLLECTION).doc(messageId);
		await assertFails(tweet.update({card: cardId + 'new'}));
	});

	it('allows any user to create a reading-list they own', async() => {
		const db = authedApp(anonAuth);
		const list = db.collection(READING_LISTS_COLLECTION).doc(anonUid);
		await assertSucceeds(list.set({owner:anonUid, cards: [cardId]}));
	});

	it('disallows user to create a reading-list they don\'t own', async() => {
		const db = authedApp(sallyAuth);
		const list = db.collection(READING_LISTS_COLLECTION).doc(anonUid);
		await assertFails(list.set({owner:anonUid, cards: [cardId]}));
	});

	it('allows any user to update a reading-list they own', async() => {
		const db = authedApp(anonAuth);
		const list = db.collection(READING_LISTS_COLLECTION).doc(anonUid);
		await assertSucceeds(list.update({cards: firebase.firestore.FieldValue.arrayUnion(newMessageId)}));
	});

	it('disallows user to update a reading-list they don\'t own', async() => {
		const db = authedApp(sallyAuth);
		const list = db.collection(READING_LISTS_COLLECTION).doc(anonUid);
		await assertFails(list.update({cards: firebase.firestore.FieldValue.arrayUnion(newMessageId)}));
	});

	it('allows any user to delete a reading-list they own', async() => {
		const db = authedApp(anonAuth);
		const list = db.collection(READING_LISTS_COLLECTION).doc(anonUid);
		await assertSucceeds(list.delete());
	});

	it('disallows user to delete a reading-list they don\'t own', async() => {
		const db = authedApp(sallyAuth);
		const list = db.collection(READING_LISTS_COLLECTION).doc(anonUid);
		await assertFails(list.delete());
	});

	it('allows any user to read a reading-list they own', async() => {
		const db = authedApp(anonAuth);
		const list = db.collection(READING_LISTS_COLLECTION).doc(anonUid);
		await assertSucceeds(list.get());
	});

	it('disallows user to read a reading-list they don\'t own', async() => {
		const db = authedApp(sallyAuth);
		const list = db.collection(READING_LISTS_COLLECTION).doc(anonUid);
		await assertFails(list.get());
	});

	it('allows owner of reading-list to read updates for a reading-list they own', async() => {
		const db = authedApp(anonAuth);
		const update = db.collection(READING_LISTS_COLLECTION).doc(anonUid).collection(UPDATES_COLLECTION).doc(updateId);
		await assertSucceeds(update.get());
	});

	it('disallows user to read updates for a reading-list updates they don\'t own', async() => {
		const db = authedApp(sallyAuth);
		const update = db.collection(READING_LISTS_COLLECTION).doc(anonUid).collection(UPDATES_COLLECTION).doc(updateId);
		await assertFails(update.get());
	});

	it('allows owner of reading-list to write updates for a reading-list they own', async() => {
		const db = authedApp(anonAuth);
		const update = db.collection(READING_LISTS_COLLECTION).doc(anonUid).collection(UPDATES_COLLECTION).doc(newUpdateId);
		await assertSucceeds(update.set({foo:4}));
	});

	it('disallows user to set updates for a reading-list updates they don\'t own', async() => {
		const db = authedApp(sallyAuth);
		const update = db.collection(READING_LISTS_COLLECTION).doc(anonUid).collection(UPDATES_COLLECTION).doc(newUpdateId);
		await assertFails(update.set({foo:4}));
	});

	it('disallows users to delete a card they don\'t own', async() => {
		const db = authedApp(genericAuth);
		const update = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(update.delete());
	});

	it('disallows users to delete a card they own that is not orphaned', async() => {
		const db = authedApp(jerryAuth);
		const testCardId = 'delete-test';
		const ref = db.collection(CARDS_COLLECTION).doc(testCardId);
		await assertSucceeds(ref.set({
			body: 'this is the body',
			title: 'this is the title',
			author: jerryUid,
			section: 'random-thoughts',
			tags: [],
			references_inbound: {},
			updated: firebase.firestore.FieldValue.serverTimestamp(),
			revision: 1,
		}));
		await assertFails(ref.delete());
	});

	it('disallows users to delete a card they own that has tags', async() => {
		const db = authedApp(jerryAuth);
		const testCardId = 'delete-test';
		const ref = db.collection(CARDS_COLLECTION).doc(testCardId);
		await assertSucceeds(ref.set({
			body: 'this is the body',
			title: 'this is the title',
			author: jerryUid,
			section: '',
			tags: ['bam'],
			references_inbound: {},
			updated: firebase.firestore.FieldValue.serverTimestamp(),
			revision: 1,
		}));
		await assertFails(ref.delete());
	});

	it('disallows users to delete a card they own that has inbound references', async() => {
		const db = authedApp(jerryAuth);
		const testCardId = 'delete-test';
		const ref = db.collection(CARDS_COLLECTION).doc(testCardId);
		await assertSucceeds(ref.set({
			body: 'this is the body',
			title: 'this is the title',
			author: jerryUid,
			section: '',
			tags: [],
			references_inbound: {
				'foo': true,
			},
			updated: firebase.firestore.FieldValue.serverTimestamp(),
			revision: 1,
		}));
		await assertFails(ref.delete());
	});

	it('disallows deleting an orphaned owned card without its tombstone', async() => {
		const db = authedApp(jerryAuth);
		const testCardId = 'delete-test';
		const ref = db.collection(CARDS_COLLECTION).doc(testCardId);
		await assertSucceeds(ref.set({
			body: 'this is the body',
			title: 'this is the title',
			author: jerryUid,
			section: '',
			tags: [],
			references_inbound: {},
			updated: firebase.firestore.FieldValue.serverTimestamp(),
			revision: 1,
		}));
		await assertFails(ref.delete());
	});

	it('allows users with edit permission to delete an orphaned card only with its tombstone', async() => {
		const db = authedApp(jerryAuth);
		const testCardId = 'delete-test';
		const ref = db.collection(CARDS_COLLECTION).doc(testCardId);
		await testEnv.withSecurityRulesDisabled(async (context) => {
			const adminDbRef = context.firestore().collection(CARDS_COLLECTION).doc(testCardId);
			await assertSucceeds(adminDbRef.set({
				body: 'this is the body',
				title: 'this is the title',
				author: bobUid,
				section: '',
				tags: [],
				references_inbound: {},
			}));
		});
		const batch = db.batch();
		batch.set(db.collection(TOMBSTONES_COLLECTION).doc(testCardId), {
			deleted: firebase.firestore.FieldValue.serverTimestamp(),
			by: jerryAuth.uid,
			published: false,
		});
		batch.delete(ref);
		await assertSucceeds(batch.commit());
	});

	it('disallows create-only users from forging a tombstone for a live card', async() => {
		await addPermissionForUser(genericUid, 'createCard');
		const db = authedApp(genericAuth);
		const tombstone = db.collection(TOMBSTONES_COLLECTION).doc(cardId);
		await assertFails(tombstone.set({
			deleted: firebase.firestore.FieldValue.serverTimestamp(),
		}));
	});

	it('disallows editors from writing a tombstone without deleting the card', async() => {
		const db = authedApp(sallyAuth);
		const tombstone = db.collection(TOMBSTONES_COLLECTION).doc(cardId);
		await assertFails(tombstone.set({
			deleted: firebase.firestore.FieldValue.serverTimestamp(),
		}));
	});

	it('allows an editor to atomically delete a card and create its tombstone', async() => {
		const db = authedApp(sallyAuth);
		const batch = db.batch();
		batch.delete(db.collection(CARDS_COLLECTION).doc(cardId));
		batch.set(db.collection(TOMBSTONES_COLLECTION).doc(cardId), {
			deleted: firebase.firestore.FieldValue.serverTimestamp(),
		});
		await assertSucceeds(batch.commit());
	});

	it('allows the REAL client tombstone shape ({deleted, by, published}) — the shape deleteCard actually writes', async() => {
		const db = authedApp(sallyAuth);
		const batch = db.batch();
		batch.delete(db.collection(CARDS_COLLECTION).doc(cardId));
		batch.set(db.collection(TOMBSTONES_COLLECTION).doc(cardId), {
			deleted: firebase.firestore.FieldValue.serverTimestamp(),
			by: sallyAuth.uid,
			published: false,
		});
		await assertSucceeds(batch.commit());
	});

	it('requires a fresh tombstone timestamp when deleting a card recreated under an old ID', async() => {
		const db = authedApp(sallyAuth);
		await testEnv.withSecurityRulesDisabled(async (context) => {
			const tombstone = context.firestore().collection(TOMBSTONES_COLLECTION).doc(cardId);
			await tombstone.set({
				deleted: firebase.firestore.Timestamp.fromMillis(1),
				by: sallyAuth.uid,
				published: false,
			});
		});
		await assertFails(db.collection(CARDS_COLLECTION).doc(cardId).delete());
		const batch = db.batch();
		batch.delete(db.collection(CARDS_COLLECTION).doc(cardId));
		batch.set(db.collection(TOMBSTONES_COLLECTION).doc(cardId), {
			deleted: firebase.firestore.FieldValue.serverTimestamp(),
			by: sallyAuth.uid,
			published: false,
		});
		await assertSucceeds(batch.commit());
	});

	it('disallows a tombstone attributing the deletion to someone else', async() => {
		const db = authedApp(sallyAuth);
		const batch = db.batch();
		batch.delete(db.collection(CARDS_COLLECTION).doc(cardId));
		batch.set(db.collection(TOMBSTONES_COLLECTION).doc(cardId), {
			deleted: firebase.firestore.FieldValue.serverTimestamp(),
			by: 'someone-else',
			published: false,
		});
		await assertFails(batch.commit());
	});

	it('disallows a tombstone with extra fields beyond the client shape', async() => {
		const db = authedApp(sallyAuth);
		const batch = db.batch();
		batch.delete(db.collection(CARDS_COLLECTION).doc(cardId));
		batch.set(db.collection(TOMBSTONES_COLLECTION).doc(cardId), {
			deleted: firebase.firestore.FieldValue.serverTimestamp(),
			by: sallyAuth.uid,
			published: false,
			junk: true,
		});
		await assertFails(batch.commit());
	});

	it('disallows users to delete updates from a card they don\'t own', async() => {
		const db = authedApp(genericAuth);
		const update = db.collection(CARDS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(updateId);
		await assertFails(update.delete());
	});

	it('allows users to delete updates from a card they own', async() => {
		const db = authedApp(bobAuth);
		const update = db.collection(CARDS_COLLECTION).doc(cardId).collection(UPDATES_COLLECTION).doc(updateId);
		await assertSucceeds(update.delete());
	});

	it('allows users to update inbound links on a card they can see but cant edit', async() => {
		//createCard is NOT in userMayEditCard's permission set, so this user
		//still cannot edit the card — but they can author cards, which is what
		//the inbound-reference identity floor requires (only a card author or
		//editor ever generates a denormalized inbound reference).
		await addPermissionForUser(genericUid, 'createCard');
		const db = authedApp(genericAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertSucceeds(card.update({
			['references_inbound.' + unpublishedCardId]: true,
			['references_info_inbound.' + unpublishedCardId + '.link']: '',
			updated: firebase.firestore.FieldValue.serverTimestamp(),
		}));
	});

	it('disallows updating inbound links without bumping updated (tightened 2026-08-15 per the decision-log amendment)', async() => {
		//`updated` is REQUIRED on inbound-link writes: the watermark delta
		//sync depends on the bump, and the carve-out that made it optional
		//(protecting master-era clients during the cutover window) was
		//retired before cutover — the only writers of this shape are
		//editors, and the cutover checklist has them close-and-reopen every
		//logged-in tab after the hosting deploy.
		await addPermissionForUser(genericUid, 'createCard');
		const db = authedApp(genericAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({
			['references_inbound.' + unpublishedCardId]: true,
			['references_info_inbound.' + unpublishedCardId + '.link']: '',
		}));
	});

	it('disallows the no-updated inbound-link write for an admin client too', async() => {
		const db = authedApp(adminAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({
			['references_inbound.' + unpublishedCardId]: true,
			['references_info_inbound.' + unpublishedCardId + '.link']: '',
		}));
	});

	it('disallows updating inbound links with a non-servertime updated', async() => {
		const db = authedApp(genericAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({
			['references_inbound.' + unpublishedCardId]: true,
			['references_info_inbound.' + unpublishedCardId + '.link']: '',
			updated: new Date(),
		}));
	});

	it('disallows users to update inbound links on a card they can see but cant edit if the update contains other edits', async() => {
		const db = authedApp(genericAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({
			['references_inbound.' + unpublishedCardId]: true,
			['references_info_inbound.' + unpublishedCardId + '.link']: '',
			body: 'bam'
		}));
	});

	//Regression: cardEditInboundReferences had NO caller-identity check. Its only
	//gate was `resource.data.published || userMayViewUnpublished()`, and the first
	//disjunct is true for everyone on a published card — so an unauthenticated
	//client could rewrite inbound references AND `updated` on any published card.
	//Because this branch makes `updated` load-bearing for watermark delta sync,
	//that is a remote billed-read exhaustion attack.
	it('disallows an UNAUTHENTICATED client from updating inbound links', async() => {
		const db = authedApp(null);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({
			['references_inbound.' + unpublishedCardId]: true,
			['references_info_inbound.' + unpublishedCardId + '.link']: '',
			updated: firebase.firestore.FieldValue.serverTimestamp(),
		}));
	});

	it('disallows an UNAUTHENTICATED client from bumping updated via the inbound-link carve-out', async() => {
		const db = authedApp(null);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({
			['references_inbound.' + unpublishedCardId]: true,
			updated: firebase.firestore.FieldValue.serverTimestamp(),
		}));
	});

	it('disallows an anonymous user with no card permissions from updating inbound links', async() => {
		const db = authedApp(anonAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({
			['references_inbound.' + unpublishedCardId]: true,
			['references_info_inbound.' + unpublishedCardId + '.link']: '',
			updated: firebase.firestore.FieldValue.serverTimestamp(),
		}));
	});

	//genericAuth, with no permission granted in this test, is the genuinely
	//unprivileged signed-in user; sally is the card's author and is listed in its
	//permissions.editCard, so her write would legitimately succeed via the edit
	//path rather than the inbound-reference carve-out.
	it('disallows a signed-in user with no card permissions from wiping inbound references', async() => {
		const db = authedApp(genericAuth);
		const card = db.collection(CARDS_COLLECTION).doc(cardId);
		await assertFails(card.update({
			references_inbound: {},
			references_info_inbound: {},
			updated: firebase.firestore.FieldValue.serverTimestamp(),
		}));
	});

	it('disallows users to update inbound links on a card they cannot see', async() => {
		const db = authedApp(genericAuth);
		const card = db.collection(CARDS_COLLECTION).doc(unpublishedCardId);
		await assertFails(card.update({
			['references_inbound.' + cardId]: true,
			['references_info_inbound.' + cardId + '.link']: '',
		}));
	});

	it('allows users to update inbound links on an unpublished card they can see but cant edit', async() => {
		const db = authedApp(sallyAuth);
		const card = db.collection(CARDS_COLLECTION).doc(unpublishedCardIdSallyAuthor);
		await assertSucceeds(card.update({
			['references_inbound.' + cardId]: true,
			['references_info_inbound.' + cardId + '.link']: '',
			updated: firebase.firestore.FieldValue.serverTimestamp(),
		}));
	});

	// Chat collection tests
	it('allows the owner to read their chat', async() => {
		const db = authedApp(bobAuth);
		const chat = db.collection(CHATS_COLLECTION).doc(messageId);
		await assertSucceeds(chat.get());
	});

	it('disallows non-owners from reading chats', async() => {
		const db = authedApp(sallyAuth);
		const chat = db.collection(CHATS_COLLECTION).doc(messageId);
		await assertFails(chat.get());
	});

	it('disallows unauthenticated users from reading chats', async() => {
		const db = authedApp(null);
		const chat = db.collection(CHATS_COLLECTION).doc(messageId);
		await assertFails(chat.get());
	});

	it('disallows any user from writing to chats, even owners', async() => {
		const db = authedApp(bobAuth);
		const chat = db.collection(CHATS_COLLECTION).doc(messageId);
		await assertFails(chat.update({ title: 'New Title' }));
	});

	it('disallows admins from writing to chats', async() => {
		const db = authedApp(adminAuth);
		const chat = db.collection(CHATS_COLLECTION).doc(messageId);
		await assertFails(chat.update({ title: 'New Title' }));
	});

	// ChatMessage collection tests
	it('allows the chat owner to read chat messages from their chat', async() => {
		const db = authedApp(bobAuth);
		const chatMessage = db.collection(CHAT_MESSAGES_COLLECTION).doc(messageId);
		await assertSucceeds(chatMessage.get());
	});

	it('disallows non-owners from reading chat messages', async() => {
		const db = authedApp(sallyAuth);
		const chatMessage = db.collection(CHAT_MESSAGES_COLLECTION).doc(messageId);
		await assertFails(chatMessage.get());
	});

	it('disallows unauthenticated users from reading chat messages', async() => {
		const db = authedApp(null);
		const chatMessage = db.collection(CHAT_MESSAGES_COLLECTION).doc(messageId);
		await assertFails(chatMessage.get());
	});

	it('disallows any user from writing to chat messages, even owners', async() => {
		const db = authedApp(bobAuth);
		const chatMessage = db.collection(CHAT_MESSAGES_COLLECTION).doc(messageId);
		await assertFails(chatMessage.update({ content: 'New Content' }));
	});

	it('disallows admins from writing to chat messages', async() => {
		const db = authedApp(adminAuth);
		const chatMessage = db.collection(CHAT_MESSAGES_COLLECTION).doc(messageId);
		await assertFails(chatMessage.update({ content: 'New Content' }));
	});

	// Published chat tests
	it('allows anyone to read a published chat', async() => {
		const db = authedApp(null);
		const chat = db.collection(CHATS_COLLECTION).doc('published-chat');
		await assertSucceeds(chat.get());
	});

	it('allows the owner to read chat messages from their published chat', async() => {
		const db = authedApp(bobAuth);
		const chatMessage = db.collection(CHAT_MESSAGES_COLLECTION).doc('published-chat');
		await assertSucceeds(chatMessage.get());
	});

	it('allows any user to read chat messages from a published chat', async() => {
		const db = authedApp(sallyAuth);
		const chatMessage = db.collection(CHAT_MESSAGES_COLLECTION).doc('published-chat');
		await assertSucceeds(chatMessage.get());
	});

	it('allows unauthenticated users to read chat messages from a published chat', async() => {
		const db = authedApp(null);
		const chatMessage = db.collection(CHAT_MESSAGES_COLLECTION).doc('published-chat');
		await assertSucceeds(chatMessage.get());
	});

	// Published status toggle tests
	it('allows the owner to toggle a chat to published', async() => {
		const db = authedApp(bobAuth);
		const chat = db.collection(CHATS_COLLECTION).doc(messageId);
		await assertSucceeds(chat.update({ published: true }));
	});

	it('allows the owner to toggle a published chat to unpublished', async() => {
		const db = authedApp(bobAuth);
		const chat = db.collection(CHATS_COLLECTION).doc('published-chat');
		await assertSucceeds(chat.update({ published: false }));
	});

	it('disallows non-owners from toggling published status', async() => {
		const db = authedApp(sallyAuth);
		const chat = db.collection(CHATS_COLLECTION).doc(messageId);
		await assertFails(chat.update({ published: true }));
	});

	it('disallows owners from updating published along with other fields', async() => {
		const db = authedApp(bobAuth);
		const chat = db.collection(CHATS_COLLECTION).doc(messageId);
		await assertFails(chat.update({ published: true, title: 'New Title' }));
	});

	it('disallows admins from toggling published status of chats they don\'t own', async() => {
		const db = authedApp(adminAuth);
		const chat = db.collection(CHATS_COLLECTION).doc(messageId);
		await assertFails(chat.update({ published: true }));
	});
});

//A STALE CREATION REPLAY CANNOT UNDO A LATER DELETE (#775). The card-create
//executor writes users/{uid}/card_creations/{intentID} in the batch that
//creates the card. These replay that batch's exact shape — the card set and
//the receipt set — through a create, a delete and a replay of the SAME
//intent, for a create-only author and for a full editor, and check the
//receipt's own conditions. The executor's side (preflight, standing aside
//after a refusal) is in test/card-create-executor/stale-replay.test.js.
describe('card-creation receipts (#775)', () => {
	const RECEIPTS = 'card_creations';
	const serverTime = () => firebase.firestore.FieldValue.serverTimestamp();
	const newCard = (uid) => ({title: 'new', body: '', author: uid, updated: serverTime(), revision: 1, section: '', tags: [], references_inbound: {}});
	//The batch the executor sends to create a card (fanout omitted: it is
	//not what the receipt rule judges).
	const creationBatch = (db, uid, id, intentID) => {
		const batch = db.batch();
		batch.set(db.collection(CARDS_COLLECTION).doc(id), newCard(uid));
		batch.set(db.collection(USERS_COLLECTION).doc(uid).collection(RECEIPTS).doc(intentID), {card: id, created: serverTime()});
		return batch;
	};
	//The batch the card-delete executor sends.
	const deletionBatch = (db, uid, id) => {
		const batch = db.batch();
		batch.set(db.collection(TOMBSTONES_COLLECTION).doc(id), {deleted: serverTime(), by: uid, published: false});
		batch.delete(db.collection(CARDS_COLLECTION).doc(id));
		return batch;
	};
	const cardExists = async (id) => {
		let exists = false;
		await testEnv.withSecurityRulesDisabled(async (context) => {
			exists = (await context.firestore().collection(CARDS_COLLECTION).doc(id).get()).exists;
		});
		return exists;
	};

	const scopes = [
		{name: 'a create-only author', auth: genericAuth, permission: 'createCard'},
		{name: 'a full editor', auth: jerryAuth, permission: null},
	];
	for (const scope of scopes) {
		describe(`as ${scope.name}`, () => {
			beforeEach(async () => {
				if (scope.permission) await addPermissionForUser(scope.auth.uid, scope.permission);
			});

			it('admits the creation batch with its receipt, and lets the creator read the receipt', async () => {
				const db = authedApp(scope.auth);
				await assertSucceeds(creationBatch(db, scope.auth.uid, 'receipt-card', 'intent-1').commit());
				await assertSucceeds(db.collection(USERS_COLLECTION).doc(scope.auth.uid).collection(RECEIPTS).doc('intent-1').get());
			});

			it('refuses a replay of the same intent after the card was deleted, so the card stays deleted', async () => {
				const db = authedApp(scope.auth);
				await assertSucceeds(creationBatch(db, scope.auth.uid, 'replayed-card', 'intent-1').commit());
				//Deleted by its author (who may edit their own card) ...
				await assertSucceeds(deletionBatch(db, scope.auth.uid, 'replayed-card').commit());
				assert.equal(await cardExists('replayed-card'), false);
				//... and then the stale replay arrives at the server.
				await assertFails(creationBatch(db, scope.auth.uid, 'replayed-card', 'intent-1').commit());
				assert.equal(await cardExists('replayed-card'), false, 'the refused replay must not have re-created the card');
			});

			it('refuses the stale replay after ANOTHER user deleted the card too', async () => {
				const db = authedApp(scope.auth);
				await assertSucceeds(creationBatch(db, scope.auth.uid, 'other-deleted', 'intent-1').commit());
				await assertSucceeds(deletionBatch(authedApp(adminAuth), adminUid, 'other-deleted').commit());
				await assertFails(creationBatch(db, scope.auth.uid, 'other-deleted', 'intent-1').commit());
				assert.equal(await cardExists('other-deleted'), false);
			});

			it('admits a deliberate NEW creation (a new intent) of the deleted card id', async () => {
				const db = authedApp(scope.auth);
				await assertSucceeds(creationBatch(db, scope.auth.uid, 'reused-card', 'intent-1').commit());
				await assertSucceeds(deletionBatch(db, scope.auth.uid, 'reused-card').commit());
				await assertSucceeds(creationBatch(db, scope.auth.uid, 'reused-card', 'intent-2').commit());
				assert.equal(await cardExists('reused-card'), true);
			});

			it('admits a replay whose original never landed (no receipt yet): recovery still works', async () => {
				const db = authedApp(scope.auth);
				await assertSucceeds(creationBatch(db, scope.auth.uid, 'late-card', 'intent-1').commit());
				assert.equal(await cardExists('late-card'), true);
			});
		});
	}

	it('refuses a receipt whose batch does not create the card', async () => {
		await addPermissionForUser(genericUid, 'createCard');
		const db = authedApp(genericAuth);
		const receipts = db.collection(USERS_COLLECTION).doc(genericUid).collection(RECEIPTS);
		//No card at all.
		await assertFails(receipts.doc('orphan').set({card: 'no-such-card', created: serverTime()}));
		//A card that already existed before this write.
		await assertFails(receipts.doc('existing').set({card: cardId, created: serverTime()}));
	});

	it('refuses a receipt in another user\'s namespace, or one they cannot read', async () => {
		await addPermissionForUser(genericUid, 'createCard');
		const db = authedApp(genericAuth);
		const batch = db.batch();
		batch.set(db.collection(CARDS_COLLECTION).doc('foreign'), newCard(genericUid));
		batch.set(db.collection(USERS_COLLECTION).doc(sallyUid).collection(RECEIPTS).doc('i'), {card: 'foreign', created: serverTime()});
		await assertFails(batch.commit());
		await testEnv.withSecurityRulesDisabled(async (context) => {
			await context.firestore().collection(USERS_COLLECTION).doc(sallyUid).collection(RECEIPTS).doc('s').set({card: 'x', created: serverTime()});
		});
		await assertFails(db.collection(USERS_COLLECTION).doc(sallyUid).collection(RECEIPTS).doc('s').get());
	});

	it('refuses a receipt with a client timestamp or extra fields', async () => {
		await addPermissionForUser(genericUid, 'createCard');
		const db = authedApp(genericAuth);
		const attempt = (receipt) => {
			const batch = db.batch();
			batch.set(db.collection(CARDS_COLLECTION).doc('shape-card'), newCard(genericUid));
			batch.set(db.collection(USERS_COLLECTION).doc(genericUid).collection(RECEIPTS).doc('i'), receipt);
			return batch.commit();
		};
		await assertFails(attempt({card: 'shape-card', created: firebase.firestore.Timestamp.fromMillis(1)}));
		await assertFails(attempt({card: 'shape-card', created: serverTime(), extra: true}));
		await assertSucceeds(attempt({card: 'shape-card', created: serverTime()}));
	});

	it('keeps receipts immutable: no one, not even an admin, may update or delete one', async () => {
		await addPermissionForUser(genericUid, 'createCard');
		const db = authedApp(genericAuth);
		await assertSucceeds(creationBatch(db, genericUid, 'immutable-card', 'intent-1').commit());
		const own = db.collection(USERS_COLLECTION).doc(genericUid).collection(RECEIPTS).doc('intent-1');
		await assertFails(own.update({card: 'other'}));
		await assertFails(own.delete());
		//A pruned receipt would let its intent's stale replay resurrect the card.
		await assertFails(authedApp(adminAuth).collection(USERS_COLLECTION).doc(genericUid).collection(RECEIPTS).doc('intent-1').delete());
	});
});

//THE WRITES THE CLIENT ACTUALLY SENDS, UNDER THE REAL RULES (#778). Everything
//above writes hand-built documents. The executor suites drive the real client
//write path (card creation, comments, the durable multi-edit loop) against an
//emulator under permissive rules — they test the write PLAN — and while they
//run, MultiBatch's capture sink records every batch: its operations, the
//acting uid, and the pre-image of every document it touches. Those records
//land in test/.generated/executor-batches/ (generated per run, never checked
//in, so they cannot drift from what the executors do), and are replayed here
//as the user the app lets do these things — an editor who may comment — so
//a document shape the Rules would refuse fails a test rather than a rehearsal.
//
//Batches the product committed inside a transaction (the content guard) are
//replayed as plain batches: the Rules judge the writes the same way, and the
//guard's reads are not what is under test here.
describe('the executors\' own write shapes pass the real Rules (#778)', () => {
	const captureDir = new URL('../.generated/executor-batches/', import.meta.url);
	//The suites whose MultiBatch writes are replayed, by name: every suite
	//that bootstraps the app installs the sink, so the directory is not the
	//list. Comment threads and replies go through their own transactions,
	//and the star, read and reading-list executors have no suite here; the
	//replay witnesses MultiBatch writes from these three.
	const CAPTURED_SUITES = ['card-create-executor', 'comment-executors', 'durable-multi-edit-loop'];
	const captureFiles = CAPTURED_SUITES.map(name => name + '.jsonl');
	const editorAuth = (uid) => ({...googleBaseAuth, uid, email: uid + '@gmail.com'});
	//The one permission class replayed: an editor who may comment. A card
	//author with only createCard reads differently in places (the Rules
	//`get` the card for an updates-subdocument write), which this does not
	//cover. No `admin`: the admin branch of the Rules is the cheap one, and
	//a replay as admin would witness nothing (the review ran that mutant).
	const EDITOR_PERMISSIONS = {edit: true, comment: true, viewUnpublished: true};

	const decode = (value) => {
		if (value === null || value === undefined) return value;
		if (Array.isArray(value)) return value.map(decode);
		if (typeof value !== 'object') return value;
		if (value.__timestamp) return new firebase.firestore.Timestamp(value.__timestamp.seconds, value.__timestamp.nanoseconds);
		if (value.__fieldValue) {
			const FieldValue = firebase.firestore.FieldValue;
			switch (value.__fieldValue) {
			case 'serverTimestamp': return FieldValue.serverTimestamp();
			case 'delete': return FieldValue.delete();
			case 'increment': return FieldValue.increment(value.operand);
			case 'arrayUnion': return FieldValue.arrayUnion(...value.elements.map(decode));
			case 'arrayRemove': return FieldValue.arrayRemove(...value.elements.map(decode));
			default: throw new Error(`unknown captured FieldValue ${value.__fieldValue}`);
			}
		}
		return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, decode(entry)]));
	};

	const seedRecord = (record) => testEnv.withSecurityRulesDisabled(async (context) => {
		const db = context.firestore();
		await db.collection(PERMISSIONS_COLLECTION).doc(record.uid).set(EDITOR_PERMISSIONS);
		for (const [path, image] of Object.entries(record.preImages)) {
			if (image === null) continue;
			await db.doc(path).set(decode(image));
		}
	});

	const replay = async (record, auth = editorAuth(record.uid)) => {
		const db = authedApp(auth);
		const batch = db.batch();
		for (const op of record.operations) {
			const ref = db.doc(op.path);
			if (op.type === 'set') batch.set(ref, decode(op.data), op.options || {});
			else if (op.type === 'update') batch.update(ref, decode(op.data));
			else batch.delete(ref);
		}
		return batch.commit();
	};

	const summarize = (record) => record.operations.map(op => `${op.type} ${op.path}`).join(', ');

	it('has the captures to replay (npm test runs the executor suites first)', () => {
		assert.ok(!('admin' in EDITOR_PERMISSIONS), 'the replay must not run as admin');
		const missing = captureFiles.filter(file => !fs.existsSync(new URL(file, captureDir)));
		assert.deepStrictEqual(missing, [], `no capture for ${missing.join(', ')} — run npm run test:card-create-executor, test:comment-executors and test:durable-multi-edit-loop first (npm test does)`);
	});

	it('is not vacuous: with no permissions at all, the same batches are refused', async function () {
		this.timeout(600000);
		const lines = fs.readFileSync(new URL('card-create-executor.jsonl', captureDir), 'utf8').split('\n').filter(Boolean);
		const records = lines.map(line => JSON.parse(line)).filter(record => record.committed).slice(0, 10);
		let refused = 0;
		for (const record of records) {
			await testEnv.clearFirestore();
			await testEnv.withSecurityRulesDisabled(async (context) => {
				const db = context.firestore();
				for (const [path, image] of Object.entries(record.preImages)) {
					if (image !== null) await db.doc(path).set(decode(image));
				}
			});
			try {
				await replay(record, {...googleBaseAuth, uid: record.uid, email: 'nobody@gmail.com'});
			} catch {
				refused++;
			}
		}
		assert.ok(refused > 0, 'a replay that admits every batch for a user with no permissions is not testing the Rules');
	});

	for (const file of captureFiles) {
		it(`admits every batch the ${file.replace('.jsonl', '')} suite committed`, async function () {
			this.timeout(600000);
			const lines = fs.readFileSync(new URL(file, captureDir), 'utf8').split('\n').filter(Boolean);
			const records = lines.map(line => JSON.parse(line)).filter(record => record.committed);
			assert.ok(records.length > 0, `${file} captured no committed batches`);
			assert.ok(records.some(record => record.operations.some(op => op.type === 'update')), `${file} replays no update at all`);
			//The shape that found the first gap (an editor's content update,
			//denied for exceeding the rules engine's expression budget) must be
			//present, or a capture sink that dropped updates would pass here.
			if (file.startsWith('card-create') || file.startsWith('durable-multi-edit')) {
				assert.ok(records.some(record => record.operations.some(op => op.type === 'update' && /^cards\/[^/]+$/.test(op.path) && op.data && op.data.revision)),
					`${file} captured no content update of a card`);
			}
			const refused = [];
			for (const record of records) {
				await testEnv.clearFirestore();
				await seedRecord(record);
				try {
					await replay(record);
				} catch (err) {
					refused.push(`#${record.serial} (${summarize(record)}): ${err && err.message ? err.message.split('\n')[0] : err}`);
				}
			}
			assert.deepStrictEqual(refused, [], `${refused.length} of ${records.length} batches the client committed under permissive rules were refused by the real Rules:\n${refused.join('\n')}`);
		});
	}
});
