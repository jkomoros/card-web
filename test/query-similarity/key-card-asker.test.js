/*eslint-env node, mocha, es2022*/

//A KEY CARD'S NEIGHBOURS BELONG TO THEIR ASKER (#796).
//
//similarCards now returns only the cards its caller may read, so an answer
//fetched for one asker must never be cached for the next: a reader's
//filtered answer kept past sign-in would hide an editor's unpublished
//neighbours, and an editor's unfiltered answer landing after sign-out would
//sit in a reader's map. Driven through the real src/actions/similarity.ts,
//the real Firebase callable client and the real data reducer.
//
//NO NETWORK. The Functions SDK's node build imports fetch from undici (a
//globalThis.fetch stub never sees it), so the callable's HTTP request is
//answered by undici's MockAgent installed as the global dispatcher, with
//disableNetConnect: a request the mock does not match FAILS rather than
//reaching a deployed project. (A first draft stubbed globalThis.fetch and
//its requests went to the live endpoint.)
//
//NEEDS QDRANT_ENABLED in the generated config: with it off (CI builds from
//config.SAMPLE.json-shaped config with no qdrant credentials) similarity.ts
//never calls the callable at all, so there is nothing to drive and the suite
//skips, saying so. It runs wherever the config enables Qdrant (a local
//`npm test` with config.SECRET.json). The reducer half of this rule is
//tested unconditionally in test.js.

import assert from 'assert';
import {JSDOM} from 'jsdom';
import {MockAgent, setGlobalDispatcher, getGlobalDispatcher} from 'undici';

const dom = new JSDOM('', {url: 'https://example.com/c/main/a'});
for (const name of ['window', 'document', 'Document', 'HTMLElement', 'customElements', 'CSSStyleSheet', 'navigator']) {
	globalThis[name] = name === 'window' ? dom.window : name === 'document' ? dom.window.document : dom.window[name];
}
globalThis.localStorage = dom.window.localStorage;

const requests = [];
const originalDispatcher = getGlobalDispatcher();
const agent = new MockAgent();
agent.disableNetConnect();

const waitFor = async (predicate, what) => {
	for (let i = 0; i < 200; i++) {
		if (predicate()) return;
		await new Promise(resolve => setTimeout(resolve, 10));
	}
	assert.fail('timed out waiting for ' + what);
};

describe('a key card\'s similarity answer belongs to its asker (#796)', () => {
	let store;
	let actions;
	let similarity;
	let patch;

	before(async function() {
		const {QDRANT_ENABLED} = await import('../../lib/src/config.GENERATED.SECRET.js');
		if (!QDRANT_ENABLED) {
			console.log('    (skipped: QDRANT_ENABLED is false in this build\'s generated config, so similarity.ts makes no calls to drive)');
			this.skip();
		}
		setGlobalDispatcher(agent);
		//The answers, in order: the first is slow, so permissions can change
		//while it is in flight.
		const answers = [
			{success: true, cards: [['reader-visible', 0.9]]},
			{success: true, cards: [['reader-visible', 0.9], ['unpublished', 0.8]]},
		];
		const reply = opts => {
			requests.push(JSON.parse(opts.body));
			return {statusCode: 200, data: JSON.stringify({result: answers[requests.length - 1]}), responseOptions: {headers: {'content-type': 'application/json'}}};
		};
		const pool = agent.get(origin => origin.endsWith('.cloudfunctions.net'));
		const similarCardsRequest = {path: path => path.endsWith('/similarCards'), method: 'POST'};
		pool.intercept(similarCardsRequest).reply(reply).delay(400);
		pool.intercept(similarCardsRequest).reply(reply);
		({store} = await import('../../lib/src/store.js'));
		actions = await import('../../lib/src/actions.js');
		const [{default: data}, {default: user}] = await Promise.all([
			import('../../lib/src/reducers/data.js'), import('../../lib/src/reducers/user.js'),
		]);
		const initial = {...store.getState(), data: data(undefined, {type: '@@INIT'}), user: user(undefined, {type: '@@INIT'})};
		store.replaceReducer((state = initial, action) => {
			if (action.type === 'TEST_PATCH') return {...state, ...action.changes};
			return {...state, data: data(state.data, action), user: user(state.user, action)};
		});
		patch = changes => store.dispatch({type: 'TEST_PATCH', changes});
		similarity = await import('../../lib/src/actions/similarity.js');
		patch({data: {...store.getState().data, cards: {k: {id: 'k', updated: {seconds: 100, nanoseconds: 0}}}}});
	});

	after(async () => {
		//Runs even when before() skipped.
		setGlobalDispatcher(originalDispatcher);
		await agent.close();
		dom.window.close();
	});

	it('discards an answer that lands after permissions changed, and asks again for the new asker', async () => {
		assert.strictEqual(similarity.fetchSimilarCardsIfEnabled('k'), true);
		await waitFor(() => requests.length === 1, 'the first request');
		assert.strictEqual(requests[0].data.card_id, 'k');

		//Sign-in delivers permissions while the first answer is in flight.
		store.dispatch({type: actions.UPDATE_USER_PERMISSIONS, permissions: {admin: true}});
		await waitFor(() => requests.length === 2, 'the card to be asked about again, for the new asker');
		await waitFor(() => store.getState().data.cardSimilarity.k, 'the new asker\'s answer');
		assert.deepStrictEqual(store.getState().data.cardSimilarity.k, {'reader-visible': 0.9, unpublished: 0.8}, 'the old asker\'s answer was never cached in its place');
		agent.assertNoPendingInterceptors();
	});

	it('drops a cached answer when permissions change', async () => {
		assert.ok(store.getState().data.cardSimilarity.k);
		store.dispatch({type: actions.UPDATE_USER_PERMISSIONS, permissions: {}});
		assert.strictEqual(store.getState().data.cardSimilarity.k, undefined);
	});
});
