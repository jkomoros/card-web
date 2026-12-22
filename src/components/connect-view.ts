//CONNECT THE EXPORT TOOL: the page `card-web-export login` opens. A signed-in
//person presses Allow, and their credential goes straight from this page to
//the tool listening on their own machine (src/connect-link.ts has the flow
//and docs/export-tool-login.md the contract).
//
//It replaces a dialog that showed a copyable "connector key". The owner's call:
//copying a credential around is the dangerous part — it ends up in chats,
//screenshots, clipboard managers and git — so nothing here ever displays it.
//The credential exists only for the instant between Allow and the browser
//leaving for the tool's callback, in a hidden form this page builds and
//submits.
//
//A PAGE, not a dialog: it is a destination a link from outside the app lands
//on, like an OAuth consent screen, and it must work for someone who arrives
//signed out — main-view's header still carries Sign in.

import { html, css } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { connect } from 'pwa-helpers/connect-mixin.js';

import { PageViewElement } from './page-view-element.js';

import { store } from '../store.js';

import { markIntendedExit, clearIntendedExit } from '../intended-exit.js';

import { SharedStyles } from './shared-styles.js';

import { ButtonSharedStyles } from './button-shared-styles.js';

import {
	WARNING_ICON
} from '../../shared/icons.js';

import {
	selectPageExtra,
	selectUser,
	selectUserSignedIn
} from '../selectors.js';

import {
	signIn
} from '../actions/user.js';

import {
	currentConnectorKey
} from '../connector-key.js';

import {
	decodeConnectorKey
} from '../../shared/connector-key.js';

import {
	ConnectLink,
	parseConnectLink,
	connectCallbackURL
} from '../connect-link.js';

import {
	getDocument
} from '../../shared/document.js';

import {
	APP_TITLE
} from '../config.GENERATED.SECRET.js';

import {
	State
} from '../types.js';

export const CONNECT_TITLE = 'Connect the Export Tool';

export const CONNECT_INVALID_LINK_MESSAGE = 'This isn’t a working link from the export tool. Run the tool’s login command again, and use the page it opens.';
export const CONNECT_FRAMED_MESSAGE = 'For your safety, the export tool can’t be connected from inside another page. Open the link from the tool in its own tab.';
export const CONNECT_SIGN_IN_MESSAGE = 'Sign in to connect the export tool to your account.';
export const CONNECT_UNAVAILABLE_MESSAGE = 'Your sign-in isn’t available to share right now. Sign out, sign in again, and try once more.';
export const CONNECT_ALLOWED_MESSAGE = 'Sending your sign-in to the export tool…';
export const CONNECT_CANCELLED_MESSAGE = 'Telling the export tool you said no…';
export const CONNECT_STALLED_MESSAGE = 'The export tool hasn’t answered here. If its terminal says you’re connected, you’re done; if it’s still waiting, answer again.';

//Only the fields the contract names, as a hidden form posted by a TOP-LEVEL
//navigation:
//  - not fetch(): Chrome's Local Network Access gates subresource requests
//    from a public site to loopback, and a page cannot read the answer anyway;
//  - not a GET: the refresh token would land in the browser's history.
//The form is hidden, and removed again straight after submit(): the browser
//captures the form's data synchronously when submit() is called, so removing
//it does not cancel the navigation (checked in Chromium), and the credential
//is not left in the page's DOM. The POST body does live on in the history
//entry: the tool answers with a redirect to a GET page to drop it, but if
//nothing was listening, a reload re-sends it to whatever has the port then.
export const postToExportTool = (link : ConnectLink, fields : Record<string, string>) => {
	const doc = getDocument();
	if (!doc) return;
	const form = doc.createElement('form');
	form.method = 'post';
	form.action = connectCallbackURL(link.port);
	form.hidden = true;
	for (const [name, value] of Object.entries({state: link.state, ...fields})) {
		const input = doc.createElement('input');
		input.type = 'hidden';
		input.name = name;
		input.value = value;
		form.appendChild(input);
	}
	doc.body.appendChild(form);
	form.submit();
	form.remove();
};

const isFramed = () : boolean => {
	try {
		return window.top !== window.self;
	} catch (_err) {
		//A cross-origin parent throws on access: that is framed too.
		return true;
	}
};

@customElement('connect-view')
class ConnectView extends connect(store)(PageViewElement) {

	@state()
		_link : ConnectLink | null = null;

	@state()
		_signedIn = false;

	@state()
		_email = '';

	@state()
		_uid = '';

	@state()

	//'' until the person answers; then which answer is on its way.
	@state()
		_sent : '' | 'allowed' | 'cancelled' = '';

	@state()
		_unavailable = false;

	//Set when an answer was sent but this tab never left for the tool:
	//something cancelled the navigation, or the tool is not answering.
	@state()
		_stalled = false;

	//How long to wait for the tab to leave before offering to answer again.
	//Long enough for the tool's verifying token exchange; static so tests
	//can shorten it.
	static stallMs = 15000;

	private _stallTimer = 0;
	private _left = false;
	private _pageHideHandler = () => { this._left = true; };
	//Back to this page from the back/forward cache, after the answer went: the
	//tool has had it (or not); either way, stop saying "Sending…" and let the
	//person answer again if the terminal is still waiting.
	private _pageShowHandler = (event : PageTransitionEvent) => {
		if (!event.persisted) return;
		clearIntendedExit();
		window.clearTimeout(this._stallTimer);
		this._stallTimer = 0;
		if (!this._sent) return;
		this._sent = '';
		this._stalled = true;
	};

	static override styles = [
		ButtonSharedStyles,
		SharedStyles,
		css`
			:host {
				height: 100%;
				/* auto, not scroll (#759). */
				overflow: auto;
			}

			section {
				margin: 1em auto;
				max-width: 36rem;
				padding: 0 1em;
			}

			h2 {
				font-family: var(--app-header-font-family);
				font-weight: normal;
			}

			/* The one thing on this page a reader must not skim. Its icon takes
			   the warning colour because what it guards is §3.7-grade — once
			   allowed, the tool holds the account until an admin revokes it —
			   while the text stays body colour: an instruction, not an error. */
			.warning {
				display: flex;
				gap: 0.5em;
				align-items: flex-start;
				padding: 0.5em 0;
				margin: 0 0 1em 0;
				border-top: 1px solid var(--app-divider-color);
				border-bottom: 1px solid var(--app-divider-color);
				font-weight: 700;
			}

			.warning svg {
				flex-shrink: 0;
				fill: var(--app-warning-color);
			}

			.warning p {
				margin: 0;
			}

			.buttons {
				display: flex;
				justify-content: flex-end;
				gap: 0.5em;
			}

			.refusal {
				color: var(--app-warning-color);
			}
		`
	];

	//Not read from this tab's permissions: a tab that is not the corpus owner
	//(Compendium is open in another tab, the usual case here) drops its
	//permissions listener and holds {}, so a scope worked out from them told
	//an admin "published cards only". The credential reads whatever the
	//account can read, so that is what the page says.
	_scopeSentence() {
		return 'It will be able to export every card your account can see, including any unpublished cards you have access to.';
	}

	_body() {
		if (isFramed()) return html`<p class='refusal' role='alert'>${CONNECT_FRAMED_MESSAGE}</p>`;
		if (!this._link) return html`<p class='refusal' role='alert'>${CONNECT_INVALID_LINK_MESSAGE}</p>`;
		if (!this._signedIn) {
			return html`
				<p>${CONNECT_SIGN_IN_MESSAGE}</p>
				<div class='buttons'>
					<button class='primary' id='sign-in' @click=${this._handleSignInClicked}>Sign in</button>
				</div>
			`;
		}
		if (this._sent) {
			return html`<p role='status'>${this._sent === 'allowed' ? CONNECT_ALLOWED_MESSAGE : CONNECT_CANCELLED_MESSAGE}</p>`;
		}
		const stalled = this._stalled ? html`<p class='refusal' role='alert'>${CONNECT_STALLED_MESSAGE}</p>` : '';
		return html`
			<p>The export tool on your computer is asking to read your cards as <strong>${this._email}</strong>. ${this._scopeSentence()}</p>
			<div class='warning' role='note'>
				${WARNING_ICON}
				<p>Only allow this if you just started the export tool’s login yourself, on this computer. Once allowed, the tool can read everything you can read and act as you in ${APP_TITLE}, until an admin signs your account out everywhere.</p>
			</div>
			${stalled}
			${this._unavailable ? html`<p class='refusal' role='alert'>${CONNECT_UNAVAILABLE_MESSAGE}</p>` : ''}
			<div class='buttons'>
				<button id='cancel' @click=${this._handleCancelClicked}>Cancel</button>
				<button class='primary' id='allow' @click=${this._handleAllowClicked}>Allow</button>
			</div>
		`;
	}

	override render() {
		return html`
			<section>
				<h2>${CONNECT_TITLE}</h2>
				${this._body()}
			</section>
		`;
	}

	_handleSignInClicked() {
		store.dispatch(signIn());
	}

	//The credential is read from Firebase Auth HERE, at the click, and only
	//handed over if Auth's account is the one this page just named.
	_handleAllowClicked() {
		const link = this._link;
		if (!link || this._sent || isFramed()) return;
		const key = currentConnectorKey();
		if (!key || decodeConnectorKey(key).uid !== this._uid) {
			this._unavailable = true;
			return;
		}
		this._unavailable = false;
		this._send('allowed', link, {key});
	}

	_handleCancelClicked() {
		const link = this._link;
		if (!link || this._sent) return;
		this._send('cancelled', link, {error: 'access_denied'});
	}

	_send(answer : 'allowed' | 'cancelled', link : ConnectLink, fields : Record<string, string>) {
		this._sent = answer;
		this._stalled = false;
		this._left = false;
		window.clearTimeout(this._stallTimer);
		this._stallTimer = window.setTimeout(this._checkLeft, (this.constructor as typeof ConnectView).stallMs);
		markIntendedExit();
		postToExportTool(link, fields);
	}

	//The answer goes by navigating away. If the tab is still here, the
	//navigation did not happen (or the tool is not answering): stop saying
	//"Sending…" for ever, let the guard hold again, and offer the question
	//once more. The same state is reused; the tool accepts it once.
	_checkLeft = () => {
		this._stallTimer = 0;
		//Whatever happened, this answer's exit is over.
		clearIntendedExit();
		if (this._left || !this._sent) return;
		this._sent = '';
		this._stalled = true;
	};

	override connectedCallback() {
		super.connectedCallback();
		window.addEventListener('pagehide', this._pageHideHandler);
		window.addEventListener('pageshow', this._pageShowHandler);
	}

	override disconnectedCallback() {
		window.removeEventListener('pagehide', this._pageHideHandler);
		window.removeEventListener('pageshow', this._pageShowHandler);
		window.clearTimeout(this._stallTimer);
		this._stallTimer = 0;
		clearIntendedExit();
		super.disconnectedCallback();
	}

	override stateChanged(state : State) {
		const link = parseConnectLink(selectPageExtra(state) || '');
		//A new link (another login attempt) starts the page over.
		if (!link || !this._link || link.state !== this._link.state || link.port !== this._link.port) {
			//Including leaving /connect: an answer's exit that has not happened
			//by then is not the exit the person is about to make.
			if (this._sent) clearIntendedExit();
			window.clearTimeout(this._stallTimer);
			this._stallTimer = 0;
			this._sent = '';
			this._stalled = false;
		}
		this._link = link;
		const user = selectUser(state);
		this._signedIn = selectUserSignedIn(state);
		//An account change after Allow was offered must be re-asked, not
		//answered for the previous account.
		if (user?.uid !== this._uid) this._unavailable = false;
		this._uid = user?.uid || '';
		this._email = user?.email || '';
	}
}

declare global {
	interface HTMLElementTagNameMap {
		'connect-view': ConnectView;
	}
}
