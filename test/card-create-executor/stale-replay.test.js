/*eslint-env node, es2022*/

//A STALE CREATION REPLAY MUST NOT UNDO A LATER DELETE (#775).
//
//The card-create executor used to read "the card is absent" as "the creation
//never landed" and re-create it. That is also what a card that was created
//and then DELETED looks like, so replaying an old intent resurrected a card
//someone had deliberately removed. Every creation now writes a receipt keyed
//by its intent, in the card's own batch; the replay reads it, and the Rules
//(mirrored for this one property in firestore.harness.rules) refuse a second
//receipt for the same intent, so a replay that races past the preflight is
//refused by the server rather than trusted to the client.
//
//Each replay below seeds the SAME intent object that committed (same id) —
//a replay is the same intent coming back, not a new one. The authorization
//side (create-only and editor scopes, the receipt's own conditions) is in
//test/security, against the real Rules.

import assert from 'assert';
import {
	bootstrapApp, clearAuxQueue, clearHarnessAlerts, harnessAlerts, seedQueuedIntent,
	setBeforeCommitHook, wireCard as harnessWireCard
} from '../harness-support/app-harness.js';

const app = await bootstrapApp();
const {db, uid: UID, firestore} = app;
const {doc, getDoc, setDoc, writeBatch, serverTimestamp} = firestore;

await import('../../lib/src/actions/data.js');
const queue = await import('../../lib/src/aux-write-queue.js');

const wireCard = (id) => harnessWireCard(id, UID);

const createPayload = (id, extra = {}) => ({
	kind: 'card-create',
	card: wireCard(id),
	section: '',
	sectionUpdateKey: '',
	serverTimestampFields: ['created', 'updated'],
	...extra,
});

const receiptRef = (intent) => doc(db, 'users', intent.uid, 'card_creations', intent.id);
const cardExists = async (id) => (await getDoc(doc(db, 'cards', id))).exists();

const deleteThroughExecutor = async (id) => {
	const outcome = await queue.runDurableAuxWrite(queue.makeAuxWriteIntent(UID, 'card-delete', id, '', {
		kind: 'card-delete', card: wireCard(id)
	}));
	assert.equal(outcome, 'committed', 'the delete itself must land');
	assert.ok(!(await cardExists(id)), 'precondition: the card is deleted');
};

const replay = async (intent) => {
	clearAuxQueue();
	clearHarnessAlerts();
	seedQueuedIntent(intent);
	await queue.replayPendingAuxWrites(UID);
	//Discard reporting is asynchronous to the replay's own promise.
	await new Promise(resolve => setTimeout(resolve, 50));
};

describe('a stale card-create replay (#775)', () => {
	beforeEach(clearAuxQueue);
	afterEach(() => setBeforeCommitHook(null));

	it('writes a receipt for its intent in the creation batch', async () => {
		const id = 'stale-receipt-' + Date.now();
		const intent = queue.makeAuxWriteIntent(UID, 'card-create', id, '', createPayload(id));
		assert.equal(await queue.runDurableAuxWrite(intent), 'committed');
		const receipt = await getDoc(receiptRef(intent));
		assert.ok(receipt.exists(), 'the creation must leave a receipt under its intent id');
		assert.equal(receipt.data().card, id);
		assert.ok(receipt.data().created.toMillis() > 0, 'server-stamped');
	});

	it('does NOT resurrect a card created, then deleted, when the old intent replays', async () => {
		//THE REPRODUCTION FROM THE ISSUE: commit a creation, commit its
		//deletion (tombstone and all), replay the original creation intent.
		const id = 'stale-resurrect-' + Date.now();
		const intent = queue.makeAuxWriteIntent(UID, 'card-create', id, '', createPayload(id));
		assert.equal(await queue.runDurableAuxWrite(intent), 'committed');
		await deleteThroughExecutor(id);

		await replay(intent);

		assert.ok(!(await cardExists(id)), 'the later deletion must stand: the stale replay re-created the card');
		assert.deepEqual(queue.readPendingAuxWrites(), [], 'the satisfied intent clears');
		assert.deepEqual(harnessAlerts, [], 'silently: nothing the user asked for was lost');
	});

	it('still CREATES on replay when the original never landed (the recovery the queue exists for)', async () => {
		//Regression guard for the other meaning of "absent": no receipt, no
		//card. Replay must create, exactly as before.
		const id = 'stale-never-landed-' + Date.now();
		const intent = queue.makeAuxWriteIntent(UID, 'card-create', id, '', createPayload(id));
		await replay(intent);
		assert.ok(await cardExists(id), 'a creation that never landed must be created by its replay');
		assert.ok((await getDoc(receiptRef(intent))).exists(), 'and leave its receipt');
		assert.deepEqual(queue.readPendingAuxWrites(), []);
		assert.deepEqual(harnessAlerts, []);
	});

	it('still repairs a partially landed fanout with the same intent', async () => {
		//The card batch (with its receipt) landed, the section half did not.
		//The card exists, so this is the repair path, unchanged by receipts.
		await setDoc(doc(db, 'sections', 'stale-repair-section'), {cards: [], title: 'Repair'});
		const id = 'stale-repair-' + Date.now();
		const sectionUpdateKey = 'stale-repair-key-' + Date.now();
		const intent = queue.makeAuxWriteIntent(UID, 'card-create', id, '', createPayload(id, {
			card: {...wireCard(id), section: 'stale-repair-section'},
			section: 'stale-repair-section',
			sectionUpdateKey,
		}));
		assert.equal(await queue.runDurableAuxWrite(intent), 'committed');
		await setDoc(doc(db, 'sections', 'stale-repair-section'), {cards: [], title: 'Repair'});

		await replay(intent);

		const section = (await getDoc(doc(db, 'sections', 'stale-repair-section'))).data();
		assert.ok(section.cards.includes(id), 'the replay must restore the membership');
		assert.deepEqual(queue.readPendingAuxWrites(), []);
		assert.deepEqual(harnessAlerts, []);
	});

	it('lets a DELIBERATE new creation reuse a deleted card id (a new intent is not a stale one)', async () => {
		const id = 'stale-reuse-' + Date.now();
		const first = queue.makeAuxWriteIntent(UID, 'card-create', id, '', createPayload(id));
		assert.equal(await queue.runDurableAuxWrite(first), 'committed');
		await deleteThroughExecutor(id);

		const second = queue.makeAuxWriteIntent(UID, 'card-create', id, '', createPayload(id));
		assert.notEqual(second.id, first.id);
		assert.equal(await queue.runDurableAuxWrite(second), 'committed', 'a fresh intent with the same card id creates it');
		assert.ok(await cardExists(id));

		//...and the FIRST intent replaying now must neither re-create nor
		//disturb the second card (card exists: repair path, no set).
		await replay(first);
		assert.ok(await cardExists(id));
		assert.deepEqual(queue.readPendingAuxWrites(), []);
	});

	it('is refused by the SERVER when the original creation and a delete land between its preflight and its commit', async () => {
		//The preflight cannot close this window: it sees no card and no
		//receipt, then the original attempt of the SAME intent lands (its
		//SDK write flushing late, another tab) and the card is deleted, and
		//only then does the replay commit. The receipt is create-only, so the
		//replay's batch is refused as a whole and the card stays deleted;
		//the executor then finds its own receipt and stands aside silently.
		const id = 'stale-race-' + Date.now();
		const intent = queue.makeAuxWriteIntent(UID, 'card-create', id, '', createPayload(id));
		let staged = false;
		setBeforeCommitHook(async (record) => {
			if (staged || !record || !record.operations.some(op => op.type === 'set' && op.path === `cards/${id}`)) return;
			staged = true;
			//The original attempt lands (straight through the SDK)...
			const create = writeBatch(db);
			create.set(doc(db, 'cards', id), {author: UID, title: 'original', updated: serverTimestamp(), revision: 1});
			create.set(receiptRef(intent), {card: id, created: serverTimestamp()});
			await create.commit();
			//...and then the card is deleted, with its tombstone.
			const del = writeBatch(db);
			del.delete(doc(db, 'cards', id));
			del.set(doc(db, 'tombstones', id), {deleted: serverTimestamp(), by: UID, published: false});
			await del.commit();
		});

		await replay(intent);

		assert.ok(staged, 'the race must actually have been staged before the replay committed');
		assert.ok(!(await cardExists(id)), 'the replay that lost the race must not re-create the deleted card');
		assert.deepEqual(queue.readPendingAuxWrites(), [], 'it clears: the creation did land, and was deleted since');
		assert.deepEqual(harnessAlerts, [], 'without telling the user a creation that happened failed');
	});
});
