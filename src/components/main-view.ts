import { html, css, PropertyValues } from 'lit';

import './loading-placeholder.js';
import { customElement, state } from 'lit/decorators.js';
import { connect } from 'pwa-helpers/connect-mixin.js';

// This element is connected to the Redux store.
import { store } from '../store.js';

import {
	APP_TITLE,
	USER_DOMAIN
} from '../config.GENERATED.SECRET.js';

// We are lazy loading its reducer.
import editor from '../reducers/editor.js';
import collection from '../reducers/collection.js';
import prompt from '../reducers/prompt.js';
import comments from '../reducers/comments.js';
import ai from '../reducers/ai.js';
store.addReducers({
	editor,
	collection,
	prompt,
	comments,
	ai
});

import {
	selectActiveCard,
	selectActivePreviewCard,
	selectExpandedTabConfig,
	selectActiveCollectionDescription,
	selectCountsForTabs,
	selectPreviewCardX,
	selectPreviewCardY,
	selectUserMayViewUnpublished,
	selectUserMayViewApp,
	selectUserPermissionsFinal,
	selectKeyboardNavigates,
	selectUid,
	selectBadgeMap,
	selectExpandedPrimaryReferenceBlocksForPreviewCard,
	selectCollectionConstructorArguments,
	selectCardIDsUserMayEdit
} from '../selectors.js';

import {
	connectLivePublishedCards,
	connectLiveUnpublishedCards,
	connectLiveSections,
	connectLiveTags,
	connectLiveAuthors,
	connectLiveThreads,
	connectLiveMessages
} from '../actions/database.js';

import {
	corpusWorkerCanRunCollections,
	corpusWorkerRunCollection,
	maybeStartCorpusWorker
} from '../corpus-bridge.js';

import {
	corpusWorkerServesCollections
} from '../corpus-mode.js';

import {
	sectionResultCommits
} from '../section-coherence.js';

import {
	DEV_MODE
} from '../firebase.js';

import {
	registerShortcuts,
	whenKeyboardNavigates,
	SHORTCUT_COMBOS
} from '../shortcuts.js';

import {
	openFindDialog
} from '../actions/find.js';

import {
	editingStart
} from '../actions/editor.js';

// These are the actions needed by this element.
import {
	openShortcutSheet,
	navigateToNextCard,
	navigateToPreviousCard,
	hoveredCardMouseMoved,
	updateHoveredCard,
	doCommit,
	PAGE_DEFAULT,
	PAGE_COMMENT,
	PAGE_MAINTENANCE,
	PAGE_404,
	PAGE_PERMISSIONS,
	PAGE_CONNECT,
	PAGE_CHAT
} from '../actions/app.js';

// These are the elements needed by this element.
import './user-chip.js';
import './corpus-status-indicator.js';
import './find-dialog.js';
import './shortcut-sheet.js';
import './compose-dialog.js';
import './configure-collection-dialog.js';
import './card-preview.js';
import './multi-edit-dialog.js';
import './ai-dialog.js';
import './bulk-import-dialog.js';
import './destructive-confirm-dialog.js';
import { 
	CARD_WIDTH_IN_EMS,
	CARD_HEIGHT_IN_EMS
} from './card-renderer.js';

import {
	BadgeMap,
	Card,
	State,
	Uid,
	ExpandedTabConfig,
} from '../types.js';

import {
	CollectionDescription
} from '../collection_description.js';

import {
	ExpandedReferenceBlocks,
	expandReferenceBlocksViaRunner,
	primaryReferenceBlocksForCard
} from '../reference_blocks.js';

import { PageViewElement } from './page-view-element.js';

const NO_REFERENCE_BLOCKS : ExpandedReferenceBlocks = Object.freeze([]) as unknown as ExpandedReferenceBlocks;

import {
	CardHoveredEvent,
	CARD_HOVERED_EVENT_NAME
} from '../events.js';

import {
	toggleCardSelected
} from '../actions/collection.js';

@customElement('main-view')
class MainView extends connect(store)(PageViewElement) {

	@state()
		_page: string;

	@state()
		_headerPanelOpen: boolean;

	@state()
		_presentationMode: boolean;

	@state()
		_editing: boolean;

	@state()
		_devMode: boolean;

	@state()
		_card: Card | null;

	@state()
		_collectionDescription: CollectionDescription;

	@state()
		_tabs: ExpandedTabConfig;

	@state()
		_countsForTabs : {[serializedCollectionDescription : string] : number };

	@state()
		_keyboardNavigates: boolean;

	@state()
		_activePreviewCard: Card;

	@state()
		_previewCardX : number;

	@state()
		_previewCardY : number;

	@state()
		_previewCardReferenceBlocks: ExpandedReferenceBlocks;

	@state()
		_mayViewUnpublished : boolean;

	@state()
		_mayViewApp: boolean;

	@state()
		_userPermissionsFinal: boolean;

	@state()
		_uid : Uid;

	@state()
		_badgeMap: BadgeMap;

	static override styles = [
		css`
			.container {
				height:100vh;
				width: 100vw;
				display:flex;
				flex-direction:column;
				background-color: var(--app-light-text-color);
			}

			.header {
				padding: 0 1em;
				box-sizing:border-box;

				width: 100%;
				text-align: center;
				background-color: var(--app-header-background-color);
				color: var(--app-header-text-color);
				border-bottom: 1px solid var(--app-divider-color);
			}

			.header > .inner {
				/* bug in many browsers with nested flexboxes; splitting like this fixes it. See issue #25 */
				display:flex;
				flex-direction:row;
				align-items: center; 
			}

			.spacer {
				flex-grow:1;
			}

			.toolbar-list {
				align-self: flex-end;
			}

			.dev {
				font-size: 18px;
				color: red;
				font-weight:bold;
			}

			.toolbar-top {
				background-color: var(--app-header-background-color);
			}

			[data-main-title] {
				font-family: var(--app-header-font-family);
				font-weight:bold;
				font-size: 26px;
				color: var(--app-dark-text-color-light);
			}

			[data-main-title] span {
				color: var(--app-primary-color);
			}

			.toolbar-list {
				display:flex;
			}

			.toolbar-list > a {
				display: inline-block;
				color: var(--app-header-text-color);
				text-decoration: none;
				line-height: 30px;
				padding: 4px 8px;
				font-size: 14px;
				/* make it so that when it's selected and there's a border there's no jump */
				border-bottom: 4px solid transparent;
			}

			.toolbar-list > a.icon-item {
				display:inline-flex;
				flex-direction: column;
				justify-content: center;
				position:relative;	
			}

			.toolbar-list > a.icon-item span {
				position:absolute;
				display:inline-block;
				bottom:-0.75em;
				right:0.25em;
				font-size:12px;
			}

			.toolbar-list > a[data-selected] {
				color: var(--app-header-selected-color);
				border-bottom: 4px solid var(--app-header-selected-color);
			}

			.toolbar-list > a > svg {
				fill: var(--app-header-text-color);
			}

			.toolbar-list > a[data-selected] > svg {
				fill: var(--app-header-selected-color);
			}

			.toolbar-list > a:hover > svg {
				fill: var(--app-header-selected-color);
			}

			.toolbar-list > a:hover {
				color: var(--app-header-selected-color);
			}

			#may-view-warning {
				display:none;
				flex-direction:column;
				justify-content:center;
				align-items: center;
			}

			#may-view-warning div {
				max-width:50%;
				text-align:center;
			}

			#may-view-warning h3 {
				font-style:italic;
				font-size:3.0em;
				color: var(--app-dark-text-color-subtle);
			}

			.may-not-view #may-view-warning {
				position:absolute;
				height: 100%;
				width: 100%;
				top: 0;
				left: 0;
				background-color: white;
				display:flex;
				/* This is a hack to ensure the message shows up over the action
				buttons, see the note in card-stage for their style and why it's
				set. */
				z-index:2;
			}

			/* Workaround for IE11 displaying <main> as inline */
			div [role=main] {
				display: block;
			}

			.main-content {
				flex-grow:1;
				overflow:hidden;
				position:relative;
			}

			.page {
				display: none;
			}

			.page[active] {
				display: block;
			}

			[hidden] {
				display:none !important;
			}
		`
	];

	override render() {
		// Anything that's related to rendering should be done in here.
		return html`
		<div @mousemove=${this._handleMouseMove} class='container ${this._mayViewApp ? '' : 'may-not-view'}'>
			<multi-edit-dialog></multi-edit-dialog>
			<find-dialog></find-dialog>
			<shortcut-sheet></shortcut-sheet>
			<compose-dialog></compose-dialog>
			<configure-collection-dialog></configure-collection-dialog>
			<ai-dialog></ai-dialog>
			<bulk-import-dialog></bulk-import-dialog>
			<destructive-confirm-dialog></destructive-confirm-dialog>
			<card-preview .card=${this._activePreviewCard} .x=${this._previewCardX} .y=${this._previewCardY} .badgeMap=${this._badgeMap} .expandedReferenceBlocks=${this._previewCardReferenceBlocks}></card-preview>
			<!-- Header -->
			<div class='header' ?hidden=${!this._headerPanelOpen}>
				<div class='inner'>
					<div data-main-title>${this._appTitleFirstPart}<span>${this._appTitleSecondPart}</span></div>
					<div class='spacer'></div>
					<nav class="toolbar-list">
						${this._tabs.map(tab => html`<a class='${tab.icon ? 'icon-item' : ''}' title='${tab.display_name || ''}' ?data-selected=${tab.expandedCollection && tab.expandedCollection.equivalent(this._collectionDescription)} @click=${tab.action ? tab.action : () => {return;}} href='${tab.href ? tab.href : '/' + PAGE_DEFAULT + '/' + tab.expandedCollection.serializeShort()}' target=${tab.href ? '_blank': ''} ?hidden=${tab.hide || (tab.hideIfEmpty && this._countsForTabs[tab.expandedCollection.serialize()] === 0)}>${tab.icon ? html`${tab.icon} ${tab.count ? html`<span>${this._countsForTabs[tab.expandedCollection.serialize()]}</span>` : ''}` : tab.italics ? html`<em>${tab.display_name}</em>` : html`${tab.display_name}`}</a>`)}
					</nav>
					<div class='spacer dev'>
						${this._devMode ? html`DEVMODE` : ''}
					</div>
					<corpus-status-indicator></corpus-status-indicator>
					<user-chip></user-chip>
				</div>
			</div>
			<!-- Also hidden in presentation mode: that mode CLOSES the header
			panel, so the hidden-when-header-open rule had the opposite effect
			and left a fixed white pill over the top-right of every slide. -->
			<corpus-status-indicator floating ?hidden=${this._headerPanelOpen || this._presentationMode}></corpus-status-indicator>

			<!-- Main content -->
			<div role="main" class="main-content">
				<card-view class="page" ?active="${this._page === PAGE_DEFAULT}"></card-view>
				<comment-redirect-view class='page' ?active="${this._page === PAGE_COMMENT}"></comment-redirect-view>
				<my-view404 class="page" ?active="${this._page === PAGE_404}"></my-view404>
				<maintenance-view class='page' ?active="${this._page === PAGE_MAINTENANCE}"></maintenance-view>
				<permissions-view class='page' ?active="${this._page === PAGE_PERMISSIONS}"></permissions-view>
				<chat-view class='page' ?active="${this._page === PAGE_CHAT}"></chat-view>
				<connect-view class='page' ?active="${this._page === PAGE_CONNECT}"></connect-view>
				<div id='may-view-warning'>
					<div ?hidden=${!this._userPermissionsFinal}> 
						<h2>Log in required</h2>
						<p>You don't have access to this web app.</p>
						<p>Try signing in with a Google account that does.</p>
						<p>(Using the button in the upper right corner.)</p>
						${USER_DOMAIN ? html`<p>Note: user accounts associated with ${USER_DOMAIN} get special permissions. Try logging in to an account from that domain.</p>`: ''}
					</div>
					<div ?hidden=${this._userPermissionsFinal}>
						<!-- NOT inside the h3: that heading is 3em, so the boot
						     line rendered as a 36px bold italic slab on the
						     app's first-impression screen. -->
						<loading-placeholder noun='the app' .delayMs=${250}></loading-placeholder>
					</div>
				</div>
			</div>
		</div>
		`;
	}

	get appTitle() {
		return APP_TITLE;
	}

	get _appTitleFirstPart() {
		return this.appTitle.startsWith('The ') ? 'The ' : '';
	}

	get _appTitleSecondPart() {
		return this.appTitle.substring(this._appTitleFirstPart.length);
	}

	override firstUpdated() {
		window.addEventListener('resize', () => this._handleResize());
		this._handleResize();
		this.addEventListener(CARD_HOVERED_EVENT_NAME, (e : CardHoveredEvent) => this._handleCardHovered(e));
		// Connect to view app data if user may view app. This handles the case where
		// viewApp permission is true by default, so _mayViewApp never changes from false
		// to true, which means the updated() hook never triggers the connection.
		// Without this, Firestore persistence shows cached tags/sections but live updates
		// never arrive. See issue where new tags didn't appear after creation.
		if (this._mayViewApp) {
			this._connectViewAppData();
		}
	}

	_connectViewAppData() {
		connectLivePublishedCards();
		connectLiveSections();
		connectLiveTags();
		connectLiveAuthors();
		connectLiveThreads();
		connectLiveMessages();
		//Starts the default required corpus worker (or the selected diagnostic mode).
		//(IDF now arrives from the worker as a per-epoch delivery; there is no
		//server map to load. See docs/visible-corpus-idf-design.md.)
		maybeStartCorpusWorker();
	}

	_handleResize() {
		this._updateInnerHeight();
		this._updatePreviewSize();
	}

	_updateInnerHeight() {
		//Safari sizes 100vh layouts to ignore the address bar and toolbar,
		//which can be HUGE in landscape mode. So set it to innerHeight
		//automatically.  See
		//https://medium.com/@susiekim9/how-to-compensate-for-the-ios-viewport-unit-bug-46e78d54af0d
		const shadowRoot = this.shadowRoot;
		if (!shadowRoot) throw new Error('no shadow root');
		const ele = shadowRoot.querySelector('.container') as HTMLElement;
		ele.style.height = '' + window.innerHeight + 'px';
	}

	_updatePreviewSize() {
		const shadowRoot = this.shadowRoot;
		if (!shadowRoot) throw new Error('no shadow root');
		const ele = shadowRoot.querySelector('card-preview');
		if (!ele) return;

		// The width should never be more than 40% of available size, which also
		// guarantees it can fit (as long as cardOffset isn't too large).
		const targetWidth = window.innerWidth * 0.4;
		const targetHeight = window.innerHeight * 0.4;

		let targetSize = 10.0;

		if (targetWidth / targetHeight > CARD_WIDTH_IN_EMS / CARD_HEIGHT_IN_EMS) {
			//The width is larger than height, meaning height is most constraining.
			targetSize = targetHeight / CARD_HEIGHT_IN_EMS;
		} else {
			//The height is larger than width, meaning width is most constarining
			targetSize = targetWidth / CARD_WIDTH_IN_EMS;
		}
		
		ele.previewSize = Math.round(targetSize);
	}

	//The keyboard bindings that used to live in a _handleKeyPressed here are
	//declared as data at this module's bottom (#740): one registry, one
	//shared applicability check, one suppression discipline.

	_handleCardHovered(e : CardHoveredEvent) {
		store.dispatch(hoveredCardMouseMoved());
		store.dispatch(updateHoveredCard(e.detail.x, e.detail.y, e.detail.card));
	}

	_handleMouseMove() {
		store.dispatch(hoveredCardMouseMoved());
	}

	//The card whose preview blocks were last requested from the worker, so a
	//reply commits only while that card is still the one previewed.
	_previewBlocksRequestedCard : Card | null = null;

	//One frozen empty value, assigned only when the blocks change: a fresh
	//[] per stateChanged re-rendered this view on every store change while
	//nothing was hovered (the review's measurement: 100 of 100).
	_setPreviewCardReferenceBlocks(blocks : ExpandedReferenceBlocks) {
		if (blocks.length === 0 && this._previewCardReferenceBlocks?.length === 0) return;
		if (blocks === this._previewCardReferenceBlocks) return;
		this._previewCardReferenceBlocks = blocks.length === 0 ? NO_REFERENCE_BLOCKS : blocks;
	}

	//The hover preview's reference blocks. They used to come from a
	//synchronous selector, which for a concept card ran the missing-concept
	//block — a configurable filter over the whole corpus — on the main
	//thread for every hover (#777). The card view and the info panel already
	//expand their blocks in the corpus worker; the preview does the same,
	//showing none until the reply lands.
	_updatePreviewCardReferenceBlocks(state : State) {
		const card = this._activePreviewCard;
		if (!card) {
			this._setPreviewCardReferenceBlocks(NO_REFERENCE_BLOCKS);
			this._previewBlocksRequestedCard = null;
			return;
		}
		if (!corpusWorkerCanRunCollections()) {
			this._previewBlocksRequestedCard = null;
			//A serving worker that is not ready yet: hold the empty state
			//rather than scanning the corpus here; compute locally only when
			//the worker never serves.
			this._setPreviewCardReferenceBlocks(corpusWorkerServesCollections() ? NO_REFERENCE_BLOCKS : selectExpandedPrimaryReferenceBlocksForPreviewCard(state));
			return;
		}
		if (card === this._previewBlocksRequestedCard) return;
		this._previewBlocksRequestedCard = card;
		//A new card's request starts from no blocks: the previous card's
		//must not sit under the new preview until the reply lands.
		this._setPreviewCardReferenceBlocks(NO_REFERENCE_BLOCKS);
		const promise = expandReferenceBlocksViaRunner(
			card,
			primaryReferenceBlocksForCard(card),
			selectCollectionConstructorArguments(state),
			selectCardIDsUserMayEdit(state),
			corpusWorkerRunCollection
		);
		void promise.then(blocks => {
			if (this._previewBlocksRequestedCard !== card) return;
			if (!sectionResultCommits(card.id, this._activePreviewCard?.id || '')) return;
			if (blocks === null) {
				//Release the card so the next stateChanged asks again, instead
				//of leaving this hover without blocks until the next hover.
				this._previewBlocksRequestedCard = null;
				if (corpusWorkerServesCollections()) return;
				this._setPreviewCardReferenceBlocks(selectExpandedPrimaryReferenceBlocksForPreviewCard(store.getState() as State));
				return;
			}
			this._setPreviewCardReferenceBlocks(blocks);
		});
	}

	override stateChanged(state : State) {
		this._card = selectActiveCard(state);
		this._headerPanelOpen = state.app.headerPanelOpen;
		this._presentationMode = state.app.presentationMode;
		this._page = state.app.page;
		this._editing = state.editor ? state.editor.editing : false;
		this._devMode = DEV_MODE;
		this._collectionDescription = selectActiveCollectionDescription(state);
		this._tabs = selectExpandedTabConfig(state);
		this._countsForTabs = selectCountsForTabs(state);
		this._keyboardNavigates = selectKeyboardNavigates(state);
		this._activePreviewCard = selectActivePreviewCard(state);
		this._previewCardX = selectPreviewCardX(state);
		this._previewCardY = selectPreviewCardY(state);
		this._updatePreviewCardReferenceBlocks(state);
		this._mayViewUnpublished = selectUserMayViewUnpublished(state);
		this._mayViewApp = selectUserMayViewApp(state);
		this._userPermissionsFinal = selectUserPermissionsFinal(state);
		this._uid = selectUid(state);
		this._badgeMap = selectBadgeMap(state);
	}

	override updated(changedProps : PropertyValues<this>) {
		if (changedProps.has('_mayViewUnpublished') || changedProps.has('_uid')) {
			//connectLiveUnpublishedCards will handle connecting if it needs to or not.
			connectLiveUnpublishedCards();
		}
		if (changedProps.has('_mayViewApp')) {
			if (this._mayViewApp) {
				//We must have not been able to view the app by default but our user
				//says we are now.
				this._connectViewAppData();
			} else {
				//TODO: disconnet all live data here
			}
		}
	}
}

declare global {
	interface HTMLElementTagNameMap {
		'main-view': MainView;
	}
}

//The page-level bindings (#740). Everything these guards used to check by
//hand — isComposing, the focused-control list (now including
//contenteditable), the corpus gate — is the registry's shared
//applicability; `when` carries only what is specific to each binding.
registerShortcuts([
	{
		id: 'commit-edit',
		keys: SHORTCUT_COMBOS['commit-edit'],
		group: 'editing',
		label: 'Save the open editor or dialog',
		//Deliberately NOT gated on keyboardNavigates: committing is exactly
		//for when an editor or dialog is open, and doCommit itself decides
		//what (if anything) commits. any-focus, not allow-text-fields (the
		//adversarial review caught this): Chrome focuses a <button> or
		//<select> on click, so "change the section dropdown, hit Cmd-Enter
		//to save" had a focused CONTROL — the old handler fired with any
		//focus whatsoever, and blocking here both dead-keyed the core save
		//flow and let the unconsumed modified-Enter ACTIVATE the focused
		//button instead.
		focusPolicy: 'any-focus',
		handler: () => store.dispatch(doCommit()),
	},
	{
		id: 'edit-card',
		//REQUIRES a modifier. As a bare letter this was a data-mutation
		//hazard: opening the editor focuses the contenteditable body and
		//moves the caret to the end, so typing any phrase containing 'e'
		//with the card view focused silently inserted the rest of that
		//phrase into the card. Observed for real.
		keys: SHORTCUT_COMBOS['edit-card'],
		label: 'Edit card',
		when: whenKeyboardNavigates,
		handler: () => store.dispatch(editingStart()),
	},
	{
		id: 'find-card',
		keys: SHORTCUT_COMBOS['find-card'],
		label: 'Find a card',
		when: whenKeyboardNavigates,
		handler: () => store.dispatch(openFindDialog()),
	},
	{
		//#740 stage 2. '?' is the older and more widely recognised convention
		//for this than Cmd-/ and needs no modifier; the default
		//no-focused-control policy is what makes an unmodified key safe, so
		//typing '?' into the find box or a card body never opens it.
		id: 'show-shortcuts',
		keys: SHORTCUT_COMBOS['show-shortcuts'],
		label: 'Show keyboard shortcuts',
		when: whenKeyboardNavigates,
		handler: () => { store.dispatch(openShortcutSheet()); },
	},
	{
		id: 'toggle-card-selected',
		keys: SHORTCUT_COMBOS['toggle-card-selected'],
		label: 'Select or unselect this card',
		when: whenKeyboardNavigates,
		handler: (_e, state) => {
			const card = selectActiveCard(state);
			if (!card) return false;
			store.dispatch(toggleCardSelected(card.id));
			return true;
		},
	},
	{
		id: 'next-card',
		keys: SHORTCUT_COMBOS['next-card'],
		label: 'Next card',
		//Navigation is the one place key-repeat is the point: holding an
		//arrow scrolls through the collection.
		allowRepeat: true,
		when: whenKeyboardNavigates,
		handler: () => store.dispatch(navigateToNextCard()),
	},
	{
		id: 'previous-card',
		keys: SHORTCUT_COMBOS['previous-card'],
		label: 'Previous card',
		allowRepeat: true,
		when: whenKeyboardNavigates,
		handler: () => store.dispatch(navigateToPreviousCard()),
	},
]);
