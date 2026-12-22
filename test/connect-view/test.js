/*eslint-env node, es2022*/

//CONNECT THE EXPORT TOOL (docs/export-tool-login.md): `card-web-export login`
//opens /connect?port=&state=, the signed-in person presses Allow, and the page
//hands their credential to the tool on 127.0.0.1 by a top-level form POST.
//Nothing is ever shown, copied or put in a URL. The suite pins:
//
//  - only a well-formed link from the tool is accepted, and the destination
//    is always loopback — only the port comes from the link;
//  - an anonymous or signed-out visitor is asked to sign in and offered no
//    Allow;
//  - Allow posts exactly {state, key} to http://127.0.0.1:<port>/callback,
//    the key decodes to the app's own project and the account the page named,
//    and nothing of it is left in the document afterwards; Cancel posts
//    {state, error} and no key;
//  - a mismatch between Auth's account and the one the page named refuses;
//  - the route reaches the page with the query intact.
//
//The real connect-view is mounted in jsdom against the real store and the real
//firebase module. Faked: Auth's currentUser (only a real sign-in produces one;
//the DEV verification in the PR exercises it), and HTMLFormElement.submit,
//which jsdom does not implement and which is captured instead.

import assert from 'assert';
import fs from 'fs';
import {createRequire} from 'module';
import {bootstrapApp} from '../harness-support/app-harness.js';

const app = await bootstrapApp();
const {store, dom} = app;
const document = dom.window.document;

const {auth, firebaseAppOptions} = await import('../../lib/src/firebase.js');
const {decodeConnectorKey, CONNECTOR_KEY_PREFIX} = await import('../../lib/shared/connector-key.js');
const {buildConnectorKeyPayload, connectorKeySiteDomain} = await import('../../lib/src/connector-key.js');
const {parseConnectLink, connectCallbackURL, CONNECT_LOOPBACK_HOST} = await import('../../lib/src/connect-link.js');
const {APP_PAGE_NAMES, PAGE_CONNECT, navigated} = await import('../../lib/src/actions/app.js');
const {
	CONNECT_TITLE,
	CONNECT_INVALID_LINK_MESSAGE,
	CONNECT_SIGN_IN_MESSAGE,
	CONNECT_UNAVAILABLE_MESSAGE,
	CONNECT_ALLOWED_MESSAGE,
	CONNECT_CANCELLED_MESSAGE
} = await import('../../lib/src/components/connect-view.js');

//A unique token makes "is it anywhere" a meaningful search, alongside the key
//envelope (the key is base64url, so the raw token never appears in it).
const REFRESH_TOKEN = 'AMf-test-refresh-token-0123456789-not-a-real-credential';
const STATE = 'Q2xpLW1pbnRlZC1ub25jZS0wMTIzNDU2Nzg5YWJjZGVm';
const PORT = 53682;

const signedInUser = {uid: 'harness-user', isAnonymous: false, photoURL: '', displayName: 'Harness', email: 'harness@example.com'};

let fakeCurrentUser = null;
Object.defineProperty(auth, 'currentUser', {configurable: true, get: () => fakeCurrentUser});

const signInAs = (user, {refreshToken = REFRESH_TOKEN} = {}) => {
	fakeCurrentUser = user ? {...user, refreshToken} : null;
	store.dispatch(user ? {type: 'SIGNIN_SUCCESS', user} : {type: 'SIGNOUT_SUCCESS'});
};

//Every form the page submits, as {action, method, fields, connectedAtSubmit}.
const submissions = [];
dom.window.HTMLFormElement.prototype.submit = function() {
	const fields = {};
	for (const input of this.querySelectorAll('input')) fields[input.name] = input.value;
	submissions.push({action: this.action, method: this.method, fields, connectedAtSubmit: this.isConnected, hidden: this.hidden});
};

const settle = async (element) => { for (let round = 0; round < 4; round++) await element.updateComplete; };

//Everything a person, a screenshot or a script could read off the document:
//light DOM markup, every open shadow root, and every live input value.
const everythingRendered = () => {
	const parts = [document.documentElement.outerHTML];
	const visit = (root) => {
		for (const node of root.querySelectorAll('*')) {
			if ('value' in node && typeof node.value === 'string') parts.push(node.value);
			if (node.shadowRoot) {
				parts.push(node.shadowRoot.innerHTML);
				visit(node.shadowRoot);
			}
		}
	};
	visit(document);
	return parts.join('\n');
};
const keyIsRendered = () => {
	const rendered = everythingRendered();
	return rendered.includes(CONNECTOR_KEY_PREFIX) || rendered.includes(REFRESH_TOKEN);
};

const linkExtra = (port = PORT, state = STATE) => `?port=${port}&state=${state}`;

describe('the connect link (src/connect-link.ts)', () => {
	it('accepts the tool\u2019s link and always sends to loopback', () => {
		assert.deepStrictEqual(parseConnectLink(linkExtra()), {port: PORT, state: STATE});
		assert.deepStrictEqual(parseConnectLink('/' + linkExtra()), {port: PORT, state: STATE}, 'a trailing slash is fine');
		assert.strictEqual(CONNECT_LOOPBACK_HOST, '127.0.0.1');
		assert.strictEqual(connectCallbackURL(PORT), `http://127.0.0.1:${PORT}/callback`);
	});

	it('refuses anything else', () => {
		for (const bad of [
			'',
			'?state=' + STATE,
			'?port=' + PORT,
			linkExtra(80),
			linkExtra(65536),
			linkExtra('5368x'),
			linkExtra('053682'.repeat(2)),
			linkExtra(PORT, 'short'),
			linkExtra(PORT, STATE + '!'),
			linkExtra(PORT, 'x'.repeat(129)),
			'/evil.example.com' + linkExtra(),
			'?port=' + PORT + '&state=' + STATE + '&port=1',
		]) {
			const parsed = parseConnectLink(bad);
			//The duplicate-port case: URLSearchParams.get takes the FIRST, so
			//it parses to the first port. Pin that it never takes the second.
			if (bad.endsWith('&port=1')) {
				assert.strictEqual(parsed.port, PORT);
				continue;
			}
			assert.strictEqual(parsed, null, `expected ${JSON.stringify(bad)} to be refused`);
		}
	});
});

describe('connector key payload (src/connector-key.ts)', () => {
	const environment = {apiKey: 'k', projectId: 'p', configuredSiteDomain: 'thecompendium.cards', locationHost: 'dev-example.web.app', devMode: false};

	it('names the configured domain in prod, and the page host in dev, where the config names prod', () => {
		assert.strictEqual(connectorKeySiteDomain(environment), 'thecompendium.cards');
		assert.strictEqual(connectorKeySiteDomain({...environment, devMode: true}), 'dev-example.web.app');
		assert.strictEqual(connectorKeySiteDomain({...environment, configuredSiteDomain: ''}), 'dev-example.web.app');
	});

	it('gives nobody, an anonymous session, or a tokenless user nothing', () => {
		assert.strictEqual(buildConnectorKeyPayload(null, environment), null);
		assert.strictEqual(buildConnectorKeyPayload({uid: 'a', isAnonymous: true, email: null, refreshToken: 't'}, environment), null);
		assert.strictEqual(buildConnectorKeyPayload({uid: 'a', isAnonymous: false, email: null, refreshToken: ''}, environment), null);
		assert.strictEqual(buildConnectorKeyPayload({uid: 'a', isAnonymous: false, email: null, refreshToken: 't'}, {...environment, apiKey: undefined}), null);
	});
});

describe('the route', () => {
	it('is a known app page, mounted in main-view', () => {
		assert.strictEqual(PAGE_CONNECT, 'connect');
		assert.ok(APP_PAGE_NAMES.has('connect'));
		const source = fs.readFileSync(new URL('../../src/components/main-view.ts', import.meta.url), 'utf8');
		assert.match(source, /<connect-view class='page' \?active="\$\{this\._page === PAGE_CONNECT\}"><\/connect-view>/);
	});

	it('reaches the page with the query intact', () => {
		store.dispatch(navigated('/connect', linkExtra()));
		assert.strictEqual(store.getState().app.page, 'connect');
		assert.deepStrictEqual(parseConnectLink(store.getState().app.pageExtra), {port: PORT, state: STATE});
	});
});

describe('connect-view', () => {
	let element;

	const visit = async (extra = linkExtra()) => {
		store.dispatch({type: 'UPDATE_PAGE', location: 'connect' + extra, page: 'connect', pageExtra: extra});
		await settle(element);
	};
	const shadow = () => element.shadowRoot;
	const text = () => shadow().querySelector('section').textContent.replace(/\s+/g, ' ');
	const button = (id) => shadow().querySelector('#' + id);

	before(async () => {
		element = document.createElement('connect-view');
		element.active = true;
		document.body.appendChild(element);
		await settle(element);
	});

	beforeEach(async () => {
		submissions.length = 0;
		(await import('../../lib/src/intended-exit.js')).clearIntendedExit();
		signInAs(signedInUser);
		//A fresh link each time, so a previous answer does not carry over.
		await visit(linkExtra(PORT, STATE.slice(0, -4) + String(Math.floor(Math.random() * 9000) + 1000)));
		await visit();
	});

	it('names the account, the scope and the warning, and offers Cancel and Allow, with no credential anywhere', async () => {
		assert.strictEqual(shadow().querySelector('h2').textContent.trim(), CONNECT_TITLE);
		assert.match(text(), /asking to read your cards as harness@example\.com/);
		assert.match(text(), /every card your account can see, including any unpublished cards you have access to/);
		assert.match(text(), /Only allow this if you just started the export tool’s login yourself, on this computer/);
		assert.match(text(), /act as you/);
		assert.match(text(), /until an admin signs your account out everywhere/);
		assert.ok(button('allow') && button('cancel'));
		assert.ok(!keyIsRendered());
		assert.strictEqual(submissions.length, 0, 'nothing is sent until the person answers');
	});

	it('states the scope the same whatever this tab\u2019s permissions say, since a tab without the corpus lease holds none', async () => {
		store.dispatch({type: 'UPDATE_USER_PERMISSIONS', permissions: {}});
		await settle(element);
		const withNone = text();
		store.dispatch({type: 'UPDATE_USER_PERMISSIONS', permissions: {viewUnpublished: true, viewApp: true}});
		await settle(element);
		assert.strictEqual(text(), withNone);
		assert.doesNotMatch(withNone, /published cards only/);
		store.dispatch({type: 'UPDATE_USER_PERMISSIONS', permissions: {}});
	});

	it('Allow posts {state, key} to the tool on loopback, by a hidden top-level form, and leaves nothing behind', async () => {
		button('allow').click();
		await settle(element);
		assert.strictEqual(submissions.length, 1);
		const [sent] = submissions;
		assert.strictEqual(sent.action, `http://127.0.0.1:${PORT}/callback`);
		assert.strictEqual(sent.method, 'post');
		assert.strictEqual(sent.hidden, true);
		assert.strictEqual(sent.connectedAtSubmit, true, 'submitted from the document, as a top-level navigation');
		assert.deepStrictEqual(Object.keys(sent.fields).sort(), ['key', 'state']);
		assert.strictEqual(sent.fields.state, STATE);
		const options = firebaseAppOptions();
		assert.deepStrictEqual(decodeConnectorKey(sent.fields.key), {
			v: 1,
			apiKey: options.apiKey,
			projectId: options.projectId,
			siteDomain: 'localhost',
			refreshToken: REFRESH_TOKEN,
			uid: signedInUser.uid,
			email: signedInUser.email,
		});
		assert.ok(!keyIsRendered(), 'the form is gone once submitted');
		assert.ok(!JSON.stringify(store.getState()).includes(REFRESH_TOKEN), 'the credential never enters the store');
		assert.match(text(), new RegExp(CONNECT_ALLOWED_MESSAGE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
		assert.strictEqual(button('allow'), null, 'it cannot be sent twice');
	});

	it('marks its answer as an intended exit, so the unload guard does not cancel it', async () => {
		const {exitIsIntended} = await import('../../lib/src/intended-exit.js');
		assert.strictEqual(exitIsIntended(), false, 'precondition: nothing marked before an answer');
		button('allow').click();
		assert.strictEqual(exitIsIntended(), true, 'marked by the time the form is submitted');
		assert.strictEqual(submissions.length, 1);
	});

	it('offers the question again if the tab never left, and lets the guard hold again', async () => {
		const {exitIsIntended} = await import('../../lib/src/intended-exit.js');
		const View = element.constructor;
		const realStall = View.stallMs;
		View.stallMs = 20;
		try {
			button('allow').click();
			await settle(element);
			assert.strictEqual(button('allow'), null, 'precondition: sending');
			await new Promise(resolve => setTimeout(resolve, 60));
			await settle(element);
			assert.match(text(), /The export tool hasn’t answered here\. If its terminal says you’re connected, you’re done; if it’s still waiting, answer again\./);
			assert.ok(button('allow') && button('cancel'), 'Allow and Cancel are back');
			assert.strictEqual(exitIsIntended(), false, 'the unload guard holds again');
			button('allow').click();
			await settle(element);
			assert.strictEqual(submissions.length, 2, 'answering again sends again');
			assert.strictEqual(submissions[1].fields.state, STATE);
		} finally {
			View.stallMs = realStall;
		}
	});

	it('keeps saying Sending once the tab has left for the tool', async () => {
		const View = element.constructor;
		const realStall = View.stallMs;
		View.stallMs = 20;
		try {
			button('allow').click();
			dom.window.dispatchEvent(new dom.window.Event('pagehide'));
			await new Promise(resolve => setTimeout(resolve, 60));
			await settle(element);
			assert.strictEqual(button('allow'), null);
			assert.doesNotMatch(text(), /hasn’t answered/);
		} finally {
			View.stallMs = realStall;
		}
	});

	it('spends the intended exit if the person leaves /connect before the answer goes', async () => {
		const {exitIsIntended} = await import('../../lib/src/intended-exit.js');
		button('allow').click();
		assert.strictEqual(exitIsIntended(), true, 'precondition');
		store.dispatch({type: 'UPDATE_PAGE', location: 'c/some-card', page: 'c', pageExtra: 'some-card'});
		await settle(element);
		assert.strictEqual(exitIsIntended(), false, 'leaving the page must not leave the guard disarmed');
		await visit();
	});

	it('after a back/forward-cache return, offers the question again and leaves the guard armed', async () => {
		const {exitIsIntended} = await import('../../lib/src/intended-exit.js');
		button('allow').click();
		dom.window.dispatchEvent(new dom.window.Event('pagehide'));
		const restore = new dom.window.Event('pageshow');
		Object.defineProperty(restore, 'persisted', {value: true});
		dom.window.dispatchEvent(restore);
		await settle(element);
		assert.strictEqual(exitIsIntended(), false);
		assert.ok(button('allow'), 'Allow is back');
		assert.match(text(), /hasn’t answered/);
	});

	it('a plain pageshow (not a cache restore) changes nothing', async () => {
		button('allow').click();
		dom.window.dispatchEvent(new dom.window.Event('pageshow'));
		await settle(element);
		assert.strictEqual(button('allow'), null, 'still sending');
	});

	it('Cancel tells the tool no, and sends no key', async () => {
		button('cancel').click();
		await settle(element);
		assert.strictEqual(submissions.length, 1);
		assert.deepStrictEqual(submissions[0].fields, {state: STATE, error: 'access_denied'});
		assert.strictEqual(submissions[0].action, `http://127.0.0.1:${PORT}/callback`);
		assert.match(text(), new RegExp(CONNECT_CANCELLED_MESSAGE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
	});

	it('sends once, however fast the buttons are pressed before the page updates', async () => {
		const allow = button('allow');
		const cancel = button('cancel');
		allow.click();
		allow.click();
		cancel.click();
		await settle(element);
		assert.strictEqual(submissions.length, 1, 'a double click, or Allow then Cancel, sends one answer');
		assert.deepStrictEqual(Object.keys(submissions[0].fields).sort(), ['key', 'state']);
	});

	it('sends one Cancel, however fast it is pressed', async () => {
		const cancel = button('cancel');
		cancel.click();
		cancel.click();
		button('allow').click();
		await settle(element);
		assert.strictEqual(submissions.length, 1);
		assert.deepStrictEqual(submissions[0].fields, {state: STATE, error: 'access_denied'});
	});

	it('clears a refusal once the account changes', async () => {
		fakeCurrentUser = {...signedInUser, uid: 'someone-else', refreshToken: REFRESH_TOKEN};
		button('allow').click();
		await settle(element);
		assert.match(text(), /isn’t available to share right now/, 'precondition: refused');
		signInAs({...signedInUser, uid: 'second-user', email: 'second@example.com'});
		await settle(element);
		assert.doesNotMatch(text(), /isn’t available to share right now/);
		assert.match(text(), /as second@example\.com/);
		button('allow').click();
		await settle(element);
		assert.strictEqual(submissions.length, 1);
		assert.strictEqual(decodeConnectorKey(submissions[0].fields.key).uid, 'second-user');
	});

	it('refuses when Auth\u2019s account is not the one the page named', async () => {
		fakeCurrentUser = {...signedInUser, uid: 'someone-else', refreshToken: REFRESH_TOKEN};
		button('allow').click();
		await settle(element);
		assert.strictEqual(submissions.length, 0);
		assert.match(text(), /isn’t available to share right now/);
		assert.ok(CONNECT_UNAVAILABLE_MESSAGE.includes('isn’t available'));
	});

	it('refuses when Auth has no user to take a credential from', async () => {
		fakeCurrentUser = null;
		button('allow').click();
		await settle(element);
		assert.strictEqual(submissions.length, 0);
	});

	it('asks an anonymous or signed-out visitor to sign in, and offers no Allow', async () => {
		for (const user of [{...signedInUser, uid: 'anon', isAnonymous: true, email: ''}, null]) {
			signInAs(user);
			await settle(element);
			assert.match(text(), new RegExp(CONNECT_SIGN_IN_MESSAGE));
			assert.ok(button('sign-in'));
			assert.strictEqual(button('allow'), null);
			assert.ok(!keyIsRendered());
		}
		assert.strictEqual(submissions.length, 0);
	});

	it('refuses to work inside a frame (clickjacking), even if Allow is reached', async () => {
		const realTop = Object.getOwnPropertyDescriptor(dom.window, 'top');
		Object.defineProperty(dom.window, 'top', {configurable: true, get: () => ({})});
		try {
			const allow = button('allow');
			element.requestUpdate();
			await settle(element);
			assert.match(text(), /can’t be connected from inside another page/);
			assert.strictEqual(button('allow'), null);
			//A click already in flight on the old button must not send either.
			allow.click();
			assert.strictEqual(submissions.length, 0);
		} finally {
			if (realTop) Object.defineProperty(dom.window, 'top', realTop);
			else delete dom.window.top;
		}
		element.requestUpdate();
		await settle(element);
		assert.ok(button('allow'), 'unframed again, it offers Allow');
	});

	it('offers nothing for a link that is not the tool\u2019s', async () => {
		await visit(linkExtra(80));
		assert.match(text(), /isn’t a working link from the export tool/);
		assert.ok(CONNECT_INVALID_LINK_MESSAGE.length);
		assert.strictEqual(button('allow'), null);
		assert.strictEqual(button('sign-in'), null);
	});
});

//The people this page is for usually have Compendium open in another tab
//already, so this tab is not the corpus owner. Found on DEV, by the export
//CLI's real login: the ownership gate covered /connect with "Compendium is
//open in another tab… Use this tab", and the tool's login window ran out.
describe('the corpus ownership gate on /connect', () => {
	let gate;
	const realRAF = globalThis.requestAnimationFrame;

	before(async () => {
		//The gate defers focus by a frame; the harness has no frames.
		if (typeof realRAF !== 'function') globalThis.requestAnimationFrame = (callback) => setTimeout(callback, 0);
		await import('../../lib/src/components/corpus-ownership-gate.js');
		gate = document.createElement('corpus-ownership-gate');
		document.body.appendChild(gate);
	});

	after(() => {
		store.dispatch({type: 'UPDATE_CORPUS_STATUS', status: 'off', message: ''});
		gate.remove();
		globalThis.requestAnimationFrame = realRAF;
	});

	const contend = async (page) => {
		const extra = page === 'connect' ? linkExtra() : '';
		store.dispatch({type: 'UPDATE_PAGE', location: page + extra, page, pageExtra: extra});
		store.dispatch({type: 'UPDATE_CORPUS_STATUS', status: 'contended', message: 'Compendium can be active in only one tab at a time.'});
		await gate.updateComplete;
	};

	it('still blocks the rest of the app in a tab that does not own the corpus', async () => {
		await contend('c');
		assert.strictEqual(gate.hasAttribute('open'), true, 'precondition: the gate is real and contended blocks');
		assert.ok(gate.shadowRoot.querySelector('[data-testid=corpus-use-this-tab]'));
	});

	it('does not cover /connect, and offers no "Use this tab" there', async () => {
		await contend('connect');
		assert.strictEqual(gate.hasAttribute('open'), false);
		assert.strictEqual(gate.shadowRoot.querySelector('[data-testid=corpus-use-this-tab]'), null);
		for (const sibling of Array.from(document.body.children)) {
			assert.ok(!sibling.inert, 'nothing on /connect is made inert');
		}
	});
});

//The export tool opens /connect.html, not /connect. Found on DEV: a browser
//still on the previous deploy's service worker answered /connect with its own
//precached app, which has no such route, and showed a 404 until a reload.
//tools/build-connect-shell.cjs explains the door; these pin its two halves.
describe('the export tool\u2019s door (/connect.html)', () => {
	const require = createRequire(import.meta.url);
	const {connectShellFrom, ENTRY_TAG} = require('../../tools/build-connect-shell.cjs');
	const workbox = require('../../workbox-config.cjs');
	const indexHtml = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
	const door = `/connect.html?port=${PORT}&state=${STATE}`;

	//Workbox's NavigationRoute tests pathname + search against the denylist.
	const passedToNetwork = (pathAndSearch) => workbox.navigateFallbackDenylist.some(pattern => pattern.test(pathAndSearch));

	//A guard on the PREMISE, not a test of this change: it passed before the
	//door existed. If the denylist ever stops passing the door through, the
	//door stops working, and this is what says so.
	it('is a navigation the service worker passes to the network, where /connect is not', () => {
		assert.strictEqual(passedToNetwork(door), true);
		assert.strictEqual(passedToNetwork(`/connect?port=${PORT}&state=${STATE}`), false, 'the reason for the door: /connect is answered from the precache');
		assert.ok(!workbox.globPatterns.some(pattern => pattern.includes('connect')), 'and the door itself is never precached');
	});

	it('is index.html with the entry loaded under a URL no service worker precached', () => {
		const shell = connectShellFrom(indexHtml);
		assert.ok(indexHtml.includes(ENTRY_TAG), 'precondition: index.html loads the stable entry');
		assert.ok(!shell.includes(ENTRY_TAG));
		assert.match(shell, /import\('\/lib\/src\/components\/card-web-app-entry\.js\?shell=' \+ Date\.now\(\)\)/);
		assert.strictEqual(shell.replace(/<script type="module">\s*\/\/build\/connect\.html[\s\S]*?<\/script>/, ENTRY_TAG), indexHtml, 'nothing else differs');
		assert.ok(!shell.includes('replaceState'), 'the address is left alone, so a reload comes back through the door');
		assert.throws(() => connectShellFrom(indexHtml.replace(ENTRY_TAG, '')), /exactly one app entry tag/);
	});

	it('is routed to the connect page with the tool\u2019s query, and keeps its own address', async () => {
		const {navigated} = await import('../../lib/src/actions/app.js');
		store.dispatch(navigated('/connect.html', `?port=${PORT}&state=${STATE}`));
		const state = store.getState();
		assert.strictEqual(state.app.page, 'connect');
		assert.strictEqual(state.app.location, 'connect.html', 'so a reload, or a redirect sign-in returning, comes back through the door');
		assert.deepStrictEqual(parseConnectLink(state.app.pageExtra), {port: PORT, state: STATE});
	});

	it('is built before the service worker, so the build ships it', () => {
		const pkg = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
		assert.match(pkg.scripts.build, /build:rollup && npm run build:connect-shell && npm run build:service-worker/);
	});
});
