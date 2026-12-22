import { createSelector } from 'reselect';
import type { CollectionComposerCandidate } from './collection-composer-suggestions.js';
//A VALUE IMPORT OF THE COMPOSER'S VOCABULARY MODULE, and it is not the reason
//that module is eager. Review flagged this line as putting ~1,250 lines (plus
//collection-source, the synonym table and the boolean speller behind them) into
//the app-wide eager graph for one function, and proposed moving that function to
//a leaf. Measured: moving it changes nothing, because the import below —
//readableCollectionExpression, which several always-on surfaces need — reaches
//collection-expression.ts, and THAT imports collectionFilterDisplayName from the
//same module. Same 102 modules either way.
//
//Cutting it for real means relocating the whole filter-NAMING layer
//(collectionFilterDisplayName, booleanSpellingName, curatedFilterDescription and
//the option speller), which is a refactor with its own risk and not a close-out
//edit. Recorded here rather than half-done, so the next person measures before
//moving one function and believing it helped.
import { collectionFilterLabels } from './collection-composer-suggestions.js';

import {
	perfCount,
	perfEnabled
} from './perf.js';

import {
	URLDiagnostic
} from '../shared/url-diagnostics.js';

import {
	urlDiagnosticsForRawURL
} from './url-diagnostics-scope.js';

import {
	stickySearchFilterComponents
} from './sticky-search-filters.js';

import {
	createCardsDiffSelector,
	CardsDelta,
	sharedDiffCards,
	anyCardMatches,
	anyChangedCardDiffers,
	membershipChanged,
	isConceptCard,
	arraysEqual
} from './incremental-selectors.js';

import {
	lazyProcessCards
} from './card-processing.js';

import {
	CORPUS_STATUS_BLOCKS_INTERACTION
} from './corpus-readiness.js';

import {
	computeDefaultSet,
	makeEverythingSetFromCards,
	updateEverythingSet,
	existingCardsOnly
} from './set-projections.js';

import {
	createObjectSelector,
} from 'reselect-map';

/* 
 This is the collection of all getters and selectors for state. 

 Toberesilienttodatamodelstructurechanges,neveraccessstatedirectlyandinsteadus
 eoneofthese.

 functions that start with 'select' take a single argument, state, and are appropriate
 to use in compound selectors. Functions that start with 'get' take state and another argument.

*/

import {
	TODO_COMBINED_FILTER_NAME,
	cardTODOConfigKeys,
	queryFilter,
	CARD_FILTER_DESCRIPTIONS,
	similarFilter,
	similarToQueryFilter,
	limitFilter,
	excludeFilter,
	cardsFilter,
	cardTypeFilter,
	SELECTED_FILTER_NAME,
	INVERSE_FILTER_NAMES,
	CONFIGURABLE_FILTER_NAMES,
	SORTS,
	UNION_FILTER_DELIMITER as FILTER_UNION_DELIMITER
} from './filters.js';

import {
	SET_NAMES
} from '../shared/collection_description_base.js';

import {
	QueryOperatorVocabulary,
	parseQueryOperators,
	parseQueryAsLiteralText
} from './query-operators.js';

import {
	relativeDateCacheKey,
} from './relative-date.js';

import {
	Collection,
	CollectionDescription,
	countForDescription,
	descriptionRequiresFullCollectionCount,
	defaultCollectionConfiguration
} from './collection_description.js';

import {
	CollectionExpression,
	collectionExpressionForDescription
} from './collection-expression.js';

import {
	CollectionMembership,
	collectionMembershipForCard
} from './collection-membership.js';

import {
	corpusWorkerOwnsCardIngestion,
	corpusWorkerServesCollections
} from './corpus-mode.js';

import {
	tabConfiguration
} from './tabs.js';

import {
	BODY_CARD_TYPES,
	DEFAULT_CARD_TYPE,
	CARD_TYPE_CONFIGURATION,
	DEFAULT_SORT_ORDER_INCREMENT,
	MIN_SORT_ORDER_VALUE,
	MAX_SORT_ORDER_VALUE,
	editableFieldsForCardType
} from '../shared/card_fields.js';

import {
	references,
	unionReferences,
	intersectionReferences
} from './references.js';

import {
	Fingerprint,
	FingerprintGenerator,
	PENDING_IDF_MAP,
	emptyWordCloud,
	cardWithNormalizedTextProperties,
	enrichCardWithConcepts,
	suggestedConceptReferencesForCard,
	getConceptsFromConceptCards,
	conceptCardsFromCards,
	possibleMissingConcepts,
	synonymMap
} from './nlp.js';

import {
	infoPanelReferenceBlocksForCard,
	expandReferenceBlocks,
	getExpandedPrimaryReferenceBlocksForCard,
	ExpandedReferenceBlocks,
} from './reference_blocks.js';

import {
	COMPOSED_USER_TYPE_ALL_PERMISSIONS,
	COMPOSED_USER_TYPE_ANOYMOUS_PERMISSIONS,
	COMPOSED_USER_TYPE_SIGNED_IN_PERMISSIONS,
	COMPOSED_USER_TYPE_SIGNED_IN_DOMAIN_PERMISSIONS,
	PERMISSION_ADMIN,
	PERMISSION_EDIT,
	PERMISSION_VIEW_APP,
	PERMISSION_VIEW_UNPUBLISHED,
	PERMISSION_EDIT_SECTION,
	PERMISSION_EDIT_TAG,
	PERMISSION_CREATE_CARD,
	PERMISSION_COMMENT,
	PERMISSION_STAR,
	PERMISSION_MARK_READ,
	PERMISSION_MODIFY_READING_LIST,
	PERMISSION_EDIT_CARD,
	PERMISSION_REMOTE_AI
} from './permissions.js';

import {
	backportFallbackTextMapForCard,
	toTitleCase,
} from './util.js';

import {
	nextMaintenanceTaskName
} from './actions/maintenance.js';

import {
	cardDiffDescription,
	generateCardDiff,
	overshadowedDiffChanges,
	cardDiffHasChanges
} from './card_diff.js';

import {
	USER_DOMAIN,
	TAB_CONFIGURATION,
	TAB_OVERRIDES_CONFIGURATION,
	OPENAI_ENABLED,
	ANTHROPIC_ENABLED,
	QDRANT_ENABLED
} from './config.GENERATED.SECRET.js';

import {
	SetName,
	SortName,
	CollectionConfiguration,
	ComposedChats
} from '../shared/types.js';

import {
	State,
	Cards,
	CommentMessageID,
	CommentMessages,
	AuthorsMap,
	CommentThreadID,
	CommentThreads,
	ComposedCommentMessage,
	ComposedCommentThread,
	CommentThread,
	CommentMessage,
	Uid,
	Author,
	CardType,
	UserInfo,
	CardBooleanMap,
	CardID,
	SectionID,
	TagID,
	Card,
	UserPermissionsForCards,
	ProcessedCard,
	ProcessedCards,
	CardFieldType,
	Sections,
	CardIdentifier,
	Section,
	Slug,
	WordCloud,
	CollectionConstructorArguments,
	ExpandedTabConfig,
	AIDialogType,
	AIModelName,
	ReferenceType,
	SortExtra,
	CardDiff,
	Filters,
	TagInfos,
	CSSColorString
} from './types.js';

import {membershipSize} from '../shared/filter_membership.js';

import {
	exportContentForCards
} from './contenteditable.js';

import {
	TypedObject
} from '../shared/typed_object.js';

import {
	Timestamp
} from 'firebase/firestore';

import {
	FIELD_VALIDATORS
} from './card_methods.js';

import {
	PAGE_DEFAULT
} from './actions/app.js';

import {
	selectModalOpen
} from './modal.js';

const selectState = (state : State) : State => state;

export const selectPage = (state : State) => state.app.page;
export const selectPageExtra = (state : State) => state.app.pageExtra;
export const selectFetchedCard = (state : State) => state.app.fetchedCard;
export const selectCardBeingFetched = (state : State) => state.app.cardBeingFetched;
export const selectCardsDrawerInfoExpanded = (state : State) => state.app.cardsDrawerInfoExpanded;
export const selectConfigureCollectionDialogOpen = (state : State) => state.app ? state.app.configureCollectionDialogOpen : false;
export const selectConfigureCollectionDialogMode = (state : State) => state.app ? state.app.configureCollectionDialogMode : 'compose';
export const selectConfigureCollectionDialogFocusRequest = (state : State) => state.app ? state.app.configureCollectionDialogFocusRequest : 0;
//One frozen empty array, so a state with no app slice does not hand the dialog
//a fresh property value on every read.
const NO_DIALOG_SELECTION : readonly number[] = Object.freeze([]);
export const selectConfigureCollectionDialogSelection = (state : State) : readonly number[] => state.app ? state.app.configureCollectionDialogSelection : NO_DIALOG_SELECTION;
export const selectCollectionWordCloudVersion = (state : State) => state.collection ? state.collection.collectionWordCloudVersion : 0;
export const selectSuggestMissingConceptsEnabled = (state : State) => state.app.suggestMissingConceptsEnabled;

export const selectComposeOpen = (state : State) => state.prompt ? state.prompt.composeOpen : false;
export const selectPromptContent = (state : State) => state.prompt ? state.prompt.content : '';
export const selectPromptMessage = (state : State) => state.prompt ? state.prompt.message : '';
export const selectPromptAction = (state : State) => state.prompt ? state.prompt.action : 'CONSOLE_LOG';
export const selectPromptAssociatedId = (state : State) => state.prompt ? state.prompt.associatedId : '';

export const selectIsEditing = (state : State) => state.editor ? state.editor.editing : false;
export const selectFindDialogOpen = (state : State) => state.find ? state.find.open : false;
export const selectFindReferencing = (state : State) => state.find ? state.find.referencing : false;
export const selectFindLinking = (state : State) => state.find ? state.find.linking : false;
export const selectFindPermissions = (state : State) => state.find ? state.find.permissions : false;
export const selectFindConfiguring = (state : State) => state.find ? state.find.configuring : false;
export const selectFindConfigureRequestID = (state : State) => state.find ? state.find.configureRequestID : '';
export const selectFindConfiguredCardID = (state : State) => state.find ? state.find.configuredCardID : '';

export const selectMultiEditDialogOpen = (state : State) => state.multiedit ? state.multiedit.open : false;
export const selectMultiEditReferencesDiff = (state : State) => state.multiedit ? state.multiedit.referencesDiff : [];
export const selectMultiEditAddTags = (state : State) => state.multiedit ? state.multiedit.addTags : [];
export const selectMultiEditRemoveTags = (state : State) => state.multiedit ? state.multiedit.removeTags : [];
export const selectMultiEditAddTODOEnablements = (state : State) => state.multiedit ? state.multiedit.addTODOEnablements : [];
export const selectMultiEditAddTODODisablements = (state : State) => state.multiedit ? state.multiedit.addTODODisablements : [];
export const selectMultiEditPublished = (state : State) => state.multiedit ? state.multiedit.published : null;

export const selectBulkImportDialogOpen = (state : State) => state.bulkImport ? state.bulkImport.open : false;
export const selectBulKimportDialogMode = (state : State) => state.bulkImport ? state.bulkImport.mode : 'import';
export const selectBulkImportPending = (state : State) => state.bulkImport ? state.bulkImport.pending : false;
export const selectBulkImportDialogBodies = (state : State) => state.bulkImport ? state.bulkImport.bodies : [];
export const selectBulkImportDialogImporter = (state : State) => state.bulkImport ? state.bulkImport.importer : '';
export const selectBulkImportDialogImporterVersion = (state : State) => state.bulkImport ? state.bulkImport.importerVersion : 0;
export const selectBulkImportDialogOverrideCardOrder = (state : State) => state.bulkImport ? state.bulkImport.overrideCardOrder : null;

export const selectAIDialogOpen = (state : State) => state.ai ? state.ai.open : false;

//The shortcut sheet is a dialog like the others: while it is open, arrows and
//Space must not navigate cards behind its own scrim.
export const selectShortcutSheetOpen = (state : State) : boolean => state.app.shortcutSheetOpen;

export const selectAIActive = (state : State) => state.ai ? state.ai.active : false;
export const selectAIDialogKind = (state : State) : AIDialogType => state.ai ? state.ai.kind : 'summary';
export const selectAIResult = (state : State) => state.ai ? state.ai.result : [];
export const selectAIResultIndex = (state : State) => state.ai ? state.ai.selectedIndex : -1;
export const selectAIError = (state : State) => state.ai ? state.ai.error : '';
export const selectAIAllCards = (state : State) => state.ai ? state.ai.allCards : [];
export const selectAIFilteredCards = (state : State) => state.ai ? state.ai.filteredCards : [];
export const selectAIModel = (state : State) : AIModelName => state.ai ? state.ai.model : 'claude-4-sonnet';

export const selectCommentsAndInfoPanelOpen = (state : State) => state.app ? state.app.commentsAndInfoPanelOpen : false;

export const selectChats = (state : State) => state.chat ? state.chat.chats : {};
export const selectChatMessages = (state : State) => state.chat ? state.chat.messages : {};
export const selectChatsLoading = (state : State) => state.chat ? state.chat.chatsLoading : false;
export const selectChatMessagesLoading = (state : State) => state.chat ? state.chat.chatMessagesLoading : false;
export const selectCurrentChatID = (state : State) => state.chat ? state.chat.currentChat : '';
export const selectChatComposingMessage = (state : State) => state.chat ? state.chat.composingMessage : '';
export const selectChatSending = (state : State) => state.chat ? state.chat.sending : false;
export const selectChatSendFailure = (state : State) => state.chat ? state.chat.sendFailure : null;

export const selectImagePropertiesDialogOpen = (state : State) => state.editor ? state.editor.imagePropertiesDialogOpen : false;
export const selectImagePropertiesDialogIndex = (state : State) => state.editor ? state.editor.imagePropertiesDialogIndex : 0;
export const selectImageBrowserDialogOpen = (state : State) => state.editor ? state.editor.imageBrowserDialogOpen : false;
//undefined signals to add to end
export const selectImageBrowserDialogIndex = (state : State) => state.editor ? state.editor.imageBrowserDialogIndex : undefined;

export const selectActiveRenderOffset = (state : State) => state.collection ? state.collection.activeRenderOffset : 0;
const selectActiveCollectionConfiguration = (state : State) : CollectionConfiguration => state.collection ? state.collection.active : defaultCollectionConfiguration();
const selectSnapshotCollectionConfiguration = (state : State) : CollectionConfiguration | null => state.collection ? state.collection.snapshot : null;
export const selectRequestedCard = (state : State) => state.collection? state.collection.requestedCard : '';
export const selectActiveCardID = (state : State) => state.collection ? state.collection.activeCardID : '';
export const selectExplicitlySelectedCardIDs = (state : State) => state.collection ? state.collection.selectedCards : {};
export const selectRandomSalt = (state : State) => state.collection ? state.collection.randomSalt : '';
//Note that the editing card doesn't have nlp/normalized text properties set. If
//you want the one with that, look at selectEditingNormalizedCard.
export const selectEditingCard = (state : State) => state.editor ? state.editor.card : null;
//The committed-but-unconfirmed drafts of single-card saves in flight, by
//card id (see EditorState.pendingSaves). Raw; most callers want
//selectPendingSaveCardForDisplay.
export const selectPendingSaveCard = (state : State) => state.editor ? state.editor.pendingSaves : null;
export const selectEditingUnderlyingCardSnapshot = (state : State) => state.editor ? state.editor.underlyingCardSnapshot : null;
const selectEditingOriginalUnderlyingCardSnapshot = (state : State) => state.editor ? state.editor.originalUnderlyingCardSnapshot : null;
const selectEditingCardExtractionVersion = (state : State) => state.editor ? state.editor.cardExtractionVersion : 0;
export const selectEditorMinimized = (state : State) => state.editor ? state.editor.editorMinimized : false;
export const selectEditingUpdatedFromContentEditable = (state : State) => state.editor ? state.editor.updatedFromContentEditable : {};
export const selectEditingPendingReferenceType = (state : State) : ReferenceType => state.editor ? state.editor.pendingReferenceType : 'ack';
export const selectPendingSlug = (state : State) => state.editor ? state.editor.pendingSlug : '';
const selectBaseFilters = (state : State) => state.collection ? state.collection.filters : {};
const selectBaseFiltersSnapshot = (state : State) => state.collection ? state.collection.filtersSnapshot : {};
export const selectSections = (state : State) => state.data ? state.data.sections : {};
export const selectTags = (state : State) => state.data ? state.data.tags : {};
export const selectPendingDeletions = (state : State) => state.data ? state.data.pendingDeletions : {};
export const selectEnqueuedCards = (state : State) => state.data ? state.data.enqueuedCards : {};
export const selectPendingModificationCount = (state : State) => state.data ? state.data.pendingModificationCount : 0;
export const selectPendingModificationCardIDs = (state : State) => state.data ? state.data.pendingModificationCardIDs : {};
export const selectCardModificationPending = (state : State) => state.data ? state.data.pendingModifications : false;
//Per-card refinement of selectCardModificationPending: true only when the
//pending operation targets this specific card. Editing affordances use this
//so a save in flight on one card does not block editor sessions on others
//(#763). A pending operation with no recorded targets (legacy dispatch
//shapes) falls back to blocking, matching the old global behavior.
export const selectCardModificationPendingForCard = (state : State, cardID : CardID) : boolean => {
	if (!state.data || !state.data.pendingModifications) return false;
	const ids = state.data.pendingModificationCardIDs;
	if (ids && ids[cardID]) return true;
	//Empty-set fallback: block everything, matching the old global behavior
	//for legacy dispatch shapes. The emptiness test must be O(1): this
	//selector runs on every store dispatch via card-view.stateChanged, and
	//Object.keys() on a bulk operation's map materializes tens of thousands
	//of strings per call (measured ~5.6ms/call at 60k — a per-dispatch
	//main-thread stall for the life of the operation).
	if (ids) {
		for (const _ in ids) return false;
	}
	return true;
};
export const selectBulkTagOperationProgress = (state : State) => state.data ? state.data.bulkTagOperationProgress : null;
export const selectCardModificationError = (state : State) => state.data ? state.data.cardModificationError : null;
//All cards downloaded to client can be assumed to be OK to use in the rest of the pipeline.
//rawCards means they don't yet have their nlp data cached. See selectCards which returns that.
//This is only exposed so that updateCards can check for dupes directly.
//NOTE: this next one is duplicated in simple_selectors.js
export const selectRawCards = (state : State) => state.data ? state.data.cards : {};
const selectRawCardsSnapshot = (state : State) => state.data ? state.data.cardsSnapshot : {};
export const selectPendingNewCardIDToNavigateTo = (state : State) => state.data ? state.data.pendingNewCardIDToNavigateTo : '';
export const selectLoadingCardFetchTypes = (state : State) => state.data ? state.data.loadingCardFetchTypes : {};
export const selectCorpusStatus = (state : State) => state.data ? state.data.corpusStatus : 'off';
export const selectCorpusStatusMessage = (state : State) => state.data ? state.data.corpusStatusMessage : '';
export const selectCorpusSize = (state : State) => state.data ? state.data.corpusSize : 0;
export const selectCorpusSnapshotAgeMs = (state : State) => state.data ? state.data.corpusSnapshotAgeMs : null;
export const selectExpectedCorpusSize = (state : State) => state.data ? state.data.expectedCorpusSize : null;
export const selectCorpusComplete = (state : State) => state.data ? state.data.corpusComplete : false;
export const selectCorpusVerifyDone = (state : State) => state.data ? state.data.verifyDone : null;
export const selectCorpusVerifyTotal = (state : State) => state.data ? state.data.verifyTotal : null;
export const selectPendingAuxWriteCount = (state : State) => state.data ? state.data.pendingAuxWriteCount : 0;
export const selectSectionsLoaded = (state : State) => state.data ? state.data.sectionsLoaded : false;
export const selectTagsLoaded = (state : State) => state.data ? state.data.tagsLoaded : false;
export const selectMessagesLoaded = (state : State) => state.comments ? state.comments.messagesLoaded : false;
export const selectThreadsLoaded = (state : State) => state.comments ? state.comments.threadsLoaded : false;
export const selectAlreadyCommittedModificationsWhenFullyLoaded = (state : State) => state.data ? state.data.alreadyCommittedModificationsWhenFullyLoaded : false;
export const selectSlugIndex = (state : State) => state.data ? state.data.slugIndex : {};
export const selectMessages = (state : State) => state.comments ? state.comments.messages : null;
export const selectThreads = (state : State) => state.comments ? state.comments.threads : null;
//`state.data ?`, like every sibling on these lines. It was the one selector in
//the block that reached into `state.data` without checking the slice existed,
//and nothing had noticed because nothing on a partial-state path had ever
//depended on it — until selectQueryOperatorVocabulary pulled authors into the
//find dialog's own selector graph, and test/reducers/sticky-search.test.js,
//which constructs a state out of `find` and `collection` alone, threw on it.
export const selectAuthors = (state : State) => state.data && state.data.authors ? state.data.authors : {};
export const selectAllPermissions = (state : State) => state.permissions ? state.permissions.permissions : {};
export const selectPermissionsPendingUid = (state : State) => state.permissions ? state.permissions.pendingUid : '';
export const selectPermissionsPendingPermissionType = (state : State) => state.permissions ? state.permissions.pendingPermissionType : '';
const selectTweets = (state : State) => state.data ? state.data.tweets : {};
export const selectTweetsLoading = (state : State) => state.data ? state.data.tweetsLoading : false;
export const selectCardSimilarity = (state : State) => state.data ? state.data.cardSimilarity : {};
export const selectEditingCardSimilarity = (state : State) : SortExtra | undefined => state.editor ? state.editor.editingCardSimilarity : undefined;
//True while a similarity request for the current draft's content is
//outstanding (issued at the typing settle point, cleared by its own
//version-stamped result), meaning any rendered editing-card similarity is
//known to lag what the user typed. See EditorState.similarityPendingVersion.
export const selectEditingSimilarityPending = (state : State) : boolean => Boolean(state.editor && state.editor.editing && state.editor.similarityPendingVersion !== 0);
export const selectActivePreviewCardId = (state : State) => state.app ? state.app.hoverCardId : '';
export const selectPreviewCardX = (state : State) => state.app ? state.app.hoverX : 0;
export const selectPreviewCardY = (state : State) => state.app ? state.app.hoverY : 0;
export const selectUserReads = (state : State) => state.user ? state.user.reads : {};
export const selectUserStars = (state : State) => state.user ? state.user.stars : {};
export const selectUserReadingList = (state : State) => state.user ? state.user.readingList : [];
const selectUserReadingListSnapshot = (state : State) => state.user ? state.user.readingListSnapshot : [];

const selectCardsDrawerPanelOpen = (state : State) => state.app ? state.app.cardsDrawerPanelOpen : false;
export const selectCtrlKeyPressed = (state : State) => state.app ? state.app.ctrlKeyPressed : false;

export const selectExecutedMaintenanceTasks = (state : State) => state.maintenance ? state.maintenance.executedTasks : {};
export const selectMaintenanceTaskActive = (state : State) => state.maintenance ? state.maintenance.taskActive : false;

//selectQuery is what you should use to update the UI with the literal query
export const selectQuery = (state : State) => state.find ? state.find.query : '';
export const selectFindRenderOffset = (state : State) => state.find ? state.find.renderOffset : 0;
//activeQuery is the query that should be routed into the query pipeline.
const selectActiveQueryText = (state : State) => state.find ? state.find.activeQuery : '';
//Whether activeQuery is text the APP seeded (the editor's selection under
//Ctrl-L) rather than a query somebody typed. See FindState.queryIsLiteral.
const selectFindQueryIsLiteral = (state : State) => state.find ? state.find.queryIsLiteral : false;
export const selectFindSortByRecent = (state : State) => state.find ? state.find.sortByRecent : false;
export const selectFindSemanticSearch = (state : State) => state.find ? state.find.semanticSearch : false;
export const selectFindCardTypeFilter = (state : State) => state.find ? state.find.cardTypeFilter : '';
export const selectFindCardTypeFilterLocked = (state : State) => state.find ? state.find.cardTypeFilterLocked : false;

const selectSuggestionsRawOpen = (state : State) => state.suggestions ? state.suggestions.open : false;
export const selectSuggestionsForCards = (state : State) => state.suggestions ? state.suggestions.suggestionsForCard : {};
export const selectSuggestionsSelectedIndex = (state : State) => state.suggestions ? state.suggestions.selectedIndex : 0;
export const selectSuggestionsUseLLMs = (state : State) => state.suggestions ? state.suggestions.useLLMs : false;
export const selectSuggestionsAggressive = (state : State) => state.suggestions ? state.suggestions.aggressive : false;
export const selectSuggestionsLoadingForCard = (state : State) => state.suggestions ? state.suggestions.loadingForCard : {};
export const selectSuggestionsPending = (state : State) => state.suggestions ? state.suggestions.pending : false;

export const selectAuthPending = (state : State) => state.user ? state.user.pending : false;
//Note: this will return false unless stars have been loading, even if there is
//no user to load stars or reads for.
export const selectStarsLoaded = (state : State) => state.user ? state.user.starsLoaded : false;
export const selectReadsLoaded = (state : State) => state.user ? state.user.readsLoaded : false;
export const selectUserPermissionsLoaded = (state : State) => state.user ? state.user.userPermissionsLoaded : false;
export const selectReadingListLoaded = (state : State) => state.user ? state.user.readingListLoaded : false;

export const selectNextMaintenanceTaskName = createSelector(
	selectExecutedMaintenanceTasks,
	(executedTasks) => nextMaintenanceTaskName(executedTasks)
);

//selects a collection of outboundCardID -> fallbackMap, where fallbackMap is
//suitable to being passed to references.withFallbackText. The only items that
//will be created are for refrence types that opt into backporting via
//backportMissingText, and where the card has some text that needs to be filled.
//Both of these only depend on concept cards; the diff projection means a
//non-concept-card update neither recomputes them nor changes their identity
//(which previously re-ran downstream fingerprint/enrichment selectors on
//every card edit).
const selectRawConceptCards = createSelector(
	selectRawCards,
	createCardsDiffSelector({
		name: 'conceptCards',
		needsRecompute: delta => anyCardMatches(delta, isConceptCard),
		compute: (cards) => conceptCardsFromCards(cards)
	})
);

export const selectSynonymMap = createSelector(
	selectRawCards,
	createCardsDiffSelector({
		name: 'synonymMap',
		needsRecompute: delta => anyCardMatches(delta, isConceptCard),
		compute: (cards) => synonymMap(cards)
	})
);

//selectConcepts returns a map of all concepts based on visible concept cards.
export const selectConcepts = createSelector(
	selectRawConceptCards,
	(conceptCards) => getConceptsFromConceptCards(conceptCards)
);

// Per-card processing cache keyed on the Card object reference from Redux.
// When Redux updates a card, it creates a new Card object — the old one's
// cache entry becomes unreachable and is garbage-collected by WeakMap.
// When selectRawCards changes (any card update), we iterate all entries but
// only reprocess the cards whose object reference actually changed.
// This replaces the old reselect-map chain (selectBackportTextFallbackMapCollection
// → selectZippedCardAndFallbackMap → createZippedObjectSelector) which cleared
// ALL 40k per-key caches on every card change, causing 600ms+ of blocking work.
export const selectCards : (state : State) => ProcessedCards = createSelector(
	selectRawCards,
	lazyProcessCards
);

const selectCardsSnapshot : (state : State) => ProcessedCards = createSelector(
	selectRawCardsSnapshot,
	lazyProcessCards
);

export const selectAuthorAndCollaboratorUserIDs = createSelector(
	selectRawCards,
	createCardsDiffSelector({
		name: 'authorsAndCollaborators',
		needsRecompute: delta => anyChangedCardDiffers(delta, (prev, next) => prev.author !== next.author || !arraysEqual(prev.collaborators, next.collaborators)),
		compute: (rawCards : Cards) : Uid[] => {
			const ids : {[id : Uid] : true} = {};
			for (const card of Object.values(rawCards)) {
				ids[card.author] = true;
				for (const collaborator of card.collaborators) {
					ids[collaborator] = true;
				}
			}
			return Object.keys(ids);
		}
	})
);

export const selectActiveCard = createSelector(
	selectCards,
	selectActiveCardID,
	(cards : ProcessedCards, activeCard : CardID ) : ProcessedCard | null => cards[activeCard] || null
);

//selectActiveCardEnriched returns the active card enriched with real
//importantNgrams and synonymMap, so concept highlighting works correctly.
//This only enriches a single card (the active one), not all 40k.
export const selectActiveCardEnriched = createSelector(
	selectActiveCard,
	selectConcepts,
	selectSynonymMap,
	(card, concepts, synonyms) : ProcessedCard | null => card ? enrichCardWithConcepts(card, concepts, synonyms) : null
);

//True when the corpus is in a status the ownership gate blocks: its modal
//overlay is showing, except on /connect, where the overlay is skipped but
//this still holds (see CORPUS_STATUS_BLOCKS_INTERACTION). Keyboard shortcuts
//must be suppressed then: `inert` does not stop document-level keydown
//listeners, so the bare-key bindings (arrows, Space) and the modified ones
//(Cmd-E, Cmd-F, Cmd-Enter, Cmd-M) all still fired behind the overlay — worst
//in an 'inactive' tab, whose store has already been purged.
export const selectCorpusGateBlocking = createSelector(
	selectCorpusStatus,
	(corpusStatus) => CORPUS_STATUS_BLOCKS_INTERACTION.has(corpusStatus)
);

//Every modal main-view renders must suppress the keyboard shortcuts, not just
//the three modals that were originally listed. dialog-element's Escape handler
//does not stopPropagation, so a keystroke aimed at a multi-edit <select>
//(type-ahead) or the bulk-import textarea reached main-view's handler too.
//The sharpest instance of that was bare `e`, which both preventDefault()ed the
//key AND opened the card editor behind the still-open modal; `e` has since
//(2026-08-02, `8816340a`) been made modifier-gated at the binding itself, but
//the general hazard is unchanged for the bindings that are still bare —
//arrows and Space — so this gate stays the load-bearing one.
//
//The #708 modal seam is NOT another hand-written entry: selectModalOpen covers
//every parked confirm/prompt request at once, so a newly migrated call site
//suppresses navigation the day it migrates, with no edit here.
//
//The dialogs are grouped in their own selector rather than inlined: reselect
//caps a selector at twelve inputs, and the modal seam was the thirteenth gate.
//This group deliberately omits the collection composer's own dialog: the
//composer's Ctrl-K is the one shortcut whose spec says what it does when its
//own dialog is already open ("if already open, focus input"), so it must stay
//reachable then — while still being refused behind Find, bulk edit, a parked
//modal request and the corpus ownership overlay exactly like its siblings.
//`inert` does not stop a global keydown, so this gate remains the load-bearing
//one for every other modal.
//Exported because the composer registers an Escape binding one notch ABOVE
//dialog priority, to peel its own nested layers. That binding must DECLINE
//while any of these is stacked on top of it, or the composer would peel a
//layer instead of letting the dialog in front close (#498).
export const selectAnyDialogOpenExceptCollectionComposer = createSelector(
	selectFindDialogOpen,
	selectComposeOpen,
	selectMultiEditDialogOpen,
	selectBulkImportDialogOpen,
	selectAIDialogOpen,
	selectImagePropertiesDialogOpen,
	selectImageBrowserDialogOpen,
	selectShortcutSheetOpen,
	(find, compose, multiEdit, bulkImport, ai, imageProperties, imageBrowser, shortcutSheet) =>
		find || compose || multiEdit || bulkImport || ai || imageProperties || imageBrowser || shortcutSheet
);

export const selectKeyboardNavigatesIgnoringCollectionComposer = createSelector(
	selectIsEditing,
	selectAnyDialogOpenExceptCollectionComposer,
	selectModalOpen,
	selectPage,
	selectCorpusGateBlocking,
	(editing, dialogOpen, modalOpen, page, gateBlocking) =>
		!editing && !dialogOpen && !modalOpen && page == PAGE_DEFAULT &&
		!gateBlocking
);

export const selectKeyboardNavigates = createSelector(
	selectKeyboardNavigatesIgnoringCollectionComposer,
	selectConfigureCollectionDialogOpen,
	(navigates, configureCollection) => navigates && !configureCollection
);

export const selectFilters = createSelector(
	selectBaseFilters,
	selectExplicitlySelectedCardIDs,
	(baseFilters, selectedCards) : Filters => ({
		...baseFilters,
		[SELECTED_FILTER_NAME]: selectedCards
	})
);

export const selectFiltersSnapshot = createSelector(
	selectBaseFiltersSnapshot,
	selectExplicitlySelectedCardIDs,
	(baseFilters, selectedCards) : Filters => ({
		...baseFilters,
		[SELECTED_FILTER_NAME]: selectedCards
	})
);

//This is just the userPermissions fetched; for the actual permissions object in
//use, see selectCOmposedPermissions.
const selectUserPermissions = (state : State) => state.user ? state.user.userPermissions : {};

//For actions, like starring and marking read, that are OK to do when signed
//in anonymously.
const userObjectExists = (user : UserInfo) : boolean => user && user.uid != '';
const userSignedIn = (user : UserInfo) : boolean => userObjectExists(user) && !user.isAnonymous;

export const selectUser = (state : State) => {
	if (!state.user) return null;
	if (!state.user.user) return null;
	return state.user.user;
};

export const selectUserIsAnonymous = createSelector(
	selectUser,
	(user) => user && userObjectExists(user) && user.isAnonymous
);

//UserSignedIn means that there is a user object, and that user is not
//anonymous. Note that selectors like selectUserMayMarkRead and
//selectUserMayComment may return true even when this returns false if the
//user is signed in anonymously.
export const selectUserSignedIn = createSelector(
	selectUser,
	(user) => user !== null && userSignedIn(user)
);

const selectUserSignedInDomain = createSelector(
	selectUserSignedIn,
	selectUser,
	(signedIn, user) => signedIn && user && user.email && user.email.toLowerCase().split('@')[1] == USER_DOMAIN
);

export const selectUserObjectExists = createSelector(
	selectUser,
	(user) => user && userObjectExists(user)
);

const selectUserTypePermissions = createSelector(
	selectUserObjectExists,
	selectUserSignedIn,
	selectUserSignedInDomain,
	(userObjectExists, isSignedIn,signedInDomain) => {
		//If the last is true, then the two before must be true, and on down.
		//Composed permissions already expand and combine the various bits together.
		if (signedInDomain) return COMPOSED_USER_TYPE_SIGNED_IN_DOMAIN_PERMISSIONS;
		if (isSignedIn) return COMPOSED_USER_TYPE_SIGNED_IN_PERMISSIONS;
		if (userObjectExists) return COMPOSED_USER_TYPE_ANOYMOUS_PERMISSIONS;
		return COMPOSED_USER_TYPE_ALL_PERMISSIONS;
	}
);

//The final, exhaustive enumeration of permissions for this user.
const selectComposedPermissions = createSelector(
	selectUserTypePermissions,
	selectUserPermissions,
	(userTypePermissions, userPermissions) => ({...userTypePermissions, ...userPermissions})
);

const userMayResolveThread = (state : State, thread : CommentThread) => {
	if (selectUserIsAdmin(state)) return true;
	if (!selectUserMayComment(state)) return false;
	if (!thread || typeof thread !== 'object') return false;
	const uid = selectUid(state);
	return uid == thread.author;
};

const userMayEditMessage = (state : State, message : CommentMessage) => {
	if (selectUserIsAdmin(state)) return true;
	if (!selectUserMayComment(state)) return false;
	if (!message || !message.author) return false;
	const uid = selectUid(state);
	return uid == message.author;
};

export const selectUid = createSelector(
	selectUser,
	(user) => user ? user.uid : ''
);

export const selectUserIsAdmin = createSelector(
	selectComposedPermissions,
	(permissions) => permissions[PERMISSION_ADMIN] || false
);

//Effectively recreated in functions/openai.ts:mayUseAI
export const selectUserMayUseAI = createSelector(
	selectUserIsAdmin,
	selectComposedPermissions,
	//TODO: note this logic is technically wrong; some uses of this selector use it to see if they can rely on semantic embeddings, which is only OPENAI, not anthropic.
	(admin, permissions) => (OPENAI_ENABLED || ANTHROPIC_ENABLED) && (admin || permissions[PERMISSION_REMOTE_AI] || false)
);

//Search by meaning (#685) embeds the query with OpenAI and looks it up in
//Qdrant, so it needs both, and the AI permission the callable checks.
export const selectUserMaySearchByMeaning = createSelector(
	selectUserMayUseAI,
	(mayUseAI) => Boolean(QDRANT_ENABLED && OPENAI_ENABLED && mayUseAI)
);

export const selectUserMayEdit = createSelector(
	selectUserIsAdmin,
	selectComposedPermissions,
	(admin, permissions) => admin || permissions[PERMISSION_EDIT] || false
);

//if the user may edit ANY cards
const selectUserMayEditCards = createSelector(
	selectUserMayEdit,
	selectComposedPermissions,
	(userMayEdit, permissions) => userMayEdit || permissions[PERMISSION_EDIT_CARD] || false
);

export const selectCardIDsUserMayEdit : ((state: State) => CardBooleanMap) = createObjectSelector(
	//Permission checks use only raw card fields. Feeding the lazy processed-card
	//view here still forced processing every card because createObjectSelector
	//enumerates the entire map during each corpus install.
	selectRawCards,
	selectUserMayEditCards,
	selectUid,
	(card, userMayEditCards, uid) => {
		if (userMayEditCards) {
			return true;
		}
		if (!card) return false;
		if (card.author == uid) {
			return true;
		}
		if (!card.permissions || !card.permissions[PERMISSION_EDIT_CARD]) return false;
		if (!card.permissions[PERMISSION_EDIT_CARD].some((id : Uid) => id === uid)) return false;
		return true;
	}
);

export const userMayEditCard = (state : State, cardID : CardID) : boolean => selectCardIDsUserMayEdit(state)[cardID] || false;

export const selectUserMayEditActiveCard = createSelector(
	selectCardIDsUserMayEdit,
	selectActiveCardID,
	(editableCardIDs : CardBooleanMap, cardID : CardID) : boolean => editableCardIDs[cardID] || false
);

export const selectUserMayViewApp = createSelector(
	selectUserIsAdmin,
	selectComposedPermissions,
	(admin, permissions) => admin || permissions[PERMISSION_VIEW_APP] || false
);

export const selectUserMayViewUnpublished = createSelector(
	selectUserIsAdmin,
	selectUserMayViewApp,
	selectComposedPermissions,
	(admin, mayViewApp, permissions) => (mayViewApp || false) && (admin || permissions[PERMISSION_EDIT] || permissions[PERMISSION_EDIT_CARD] || permissions[PERMISSION_VIEW_UNPUBLISHED] || false)
);

export const selectUserMayEditPermissions = createSelector(
	selectUserIsAdmin,
	//For now, only admins may edit permissions.
	(admin) => admin || false
);

export const getUserMayEditSection = (state : State, sectionID : SectionID) => {
	if (selectUserMayEditSections(state)) return true;
	//orphaned 'section' is always editable
	if (!sectionID) return true;
	//TODO: check if the named section has an override;
	return false;
};

//This is a generic user-may-edit sections. A given section may explicitly allow
//a user to edit even if the user doesn't have generic editSection permission.
const selectUserMayEditSections = createSelector(
	selectUserMayEdit,
	selectComposedPermissions,
	(userMayEdit, permissions) => userMayEdit || permissions[PERMISSION_EDIT_SECTION]
);

export const selectUserMayChangeEditingCardSection = createSelector(
	selectState,
	selectEditingCard,
	(state, editingCard) => editingCard ? getUserMayEditSection(state, editingCard.section) : false
);

export const selectSectionsUserMayEdit = createSelector(
	selectState,
	selectSections,
	(state, sections) => Object.fromEntries(Object.entries(sections).filter(entry => getUserMayEditSection(state, entry[0])))
);

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const getUserMayEditTag = (state : State, _tagID : TagID) => {
	if (selectUserMayEditTags(state)) return true;
	//TODO: check if the named tagID has an override;
	return false;
};

//This is a generic user-may-edit sections. A given section may explicitly allow
//a user to edit even if the user doesn't have generic editSection permission.
const selectUserMayEditTags = createSelector(
	selectUserMayEdit,
	selectComposedPermissions,
	(userMayEdit, permissions) => userMayEdit || permissions[PERMISSION_EDIT_TAG]
);

//true if at least one of the tags returns true for getUserMayEditTag
export const selectUserMayEditSomeTags = createSelector(
	selectState,
	selectTags,
	(state, tags) => Object.keys(tags).some(id => getUserMayEditTag(state, id))
);

//returns the tag names that the user may not edit, useful for suppressItems for
//a editing tag-list.
export const tagsUserMayNotEdit = createSelector(
	selectState,
	selectTags,
	(state, tags) => Object.keys(tags).filter(id => !getUserMayEditTag(state, id))
);

export const selectUserMayCreateCard = createSelector(
	selectUserMayEdit,
	selectComposedPermissions,
	(userMayEdit, permissions) => userMayEdit || permissions[PERMISSION_CREATE_CARD] || false
);

export const selectUserMayForkActiveCard = createSelector(
	selectUserMayCreateCard,
	selectState,
	selectActiveCard,
	(mayCreateCard, state, activeCard) => Boolean(mayCreateCard && activeCard && getUserMayEditSection(state, activeCard.section))
);

//If it's the empty string, then user MAY delete the card
export const getReasonUserMayNotDeleteCard = (state : State, card : Card | null) => {
	//NOTE: this logic is recreatedin the firestore security rules for card deletion
	if (!card) return 'No card provided';

	if (!userMayEditCard(state, card.id)) return 'User may not edit card.';

	if (card.section) return 'Card must be orphaned to be deleted';

	if (card.tags.length) return 'Card must not have any tags to be deleted';

	if(references(card).inboundArray().length) return 'Card must not have any inbound references to be deleted';

	//User may delete the card
	return '';
};

//If non-empty string, it's the reason the user can't delete the card. If empty
//string, then user can delete it.
export const selectReasonsUserMayNotDeleteActiveCard = createSelector(
	selectState,
	selectActiveCard,
	(state, card) => getReasonUserMayNotDeleteCard(state, card)
);

export const selectUserMayComment = createSelector(
	selectUserIsAdmin,
	selectComposedPermissions,
	(admin, permissions) => admin || permissions[PERMISSION_COMMENT] || false
);

export const selectUserMayStar = createSelector(
	selectUserIsAdmin,
	selectComposedPermissions,
	(admin, permissions) => admin || permissions[PERMISSION_STAR] || false
);

export const selectUserMayMarkRead = createSelector(
	selectUserIsAdmin,
	selectComposedPermissions,
	(admin, permissions) => admin || permissions[PERMISSION_MARK_READ] || false
);

export const selectUserMayModifyReadingList = createSelector(
	selectUserIsAdmin,
	selectComposedPermissions,
	(admin, permissions) => admin || permissions[PERMISSION_MODIFY_READING_LIST] || false
);

export const selectAuthorsForTagList = createSelector(
	selectAuthors,
	(authors) => authors ? Object.fromEntries(Object.entries(authors).map(entry => [entry[0], {id:entry[0], title:entry[1].displayName || entry[0]}])) : {}
);

//EVERY VALUE CLAUSE THE CORPUS KNOWS, IN ONE tagInfos, KEYED BY ITS URL
//SPELLING.
//
//The spine's colour rule is a LOOKUP, not a taste call per filter family: a
//clause whose spelling names something the corpus has (a tag, a section, a
//person) is a value pill and wears that thing's own colour; everything else is
//the one neutral. The composer, the drawer sentence and the why-here panel were
//each handed `selectTags` alone, so a section pill and a contributor pill could
//never be value pills at all — there was nothing to look them up in — and the
//neutral was the only answer the renderer could give.
//
//Keyed by the spelling the clause actually carries: a tag and a section are bare
//tokens in the URL, and a contributor is `author/<uid>`, which is the string the
//pill is asked about. Sections come first so a tag and a section that share an
//id resolve to the tag, matching the filter machinery's own precedence.
export const selectCollectionClauseTagInfos = createSelector(
	selectSections,
	selectTags,
	selectAuthorsForTagList,
	(sections, tags, authors) : TagInfos => {
		const result : TagInfos = {};
		//`subtitle` is the authored prose a section or tag carries, and it is what
		//the completion index means by a tag's own description — the half of
		//description matching the filter registry cannot supply. Handed
		//`selectTags` alone the index was reading `.description`, which a Section
		//does not have, so that whole tier was inert for every tag in the corpus.
		for (const [id, section] of Object.entries(sections || {})) {
			result[id] = {id, title: section.title || id, description: section.subtitle, color: (section as {color? : CSSColorString}).color};
		}
		for (const [id, tag] of Object.entries(tags || {})) {
			result[id] = {id, title: tag.title || id, description: tag.subtitle, color: (tag as {color? : CSSColorString}).color};
		}
		for (const [uid, info] of Object.entries(authors || {})) {
			result[`author/${uid.toLowerCase()}`] = {id: `author/${uid.toLowerCase()}`, title: info.title};
		}
		return result;
	}
);

export const selectCollaboratorInfosForActiveCard = createSelector(
	selectActiveCard,
	selectAuthors,
	(card, authors) => card ? card.collaborators.map((uid : Uid) => (authors || {})[uid]) : []
);

//A map of uid -> permissionKey -> [cardID], for any uid that is listed in any card's permissions object.
export const selectUserPermissionsForCardsMap = createSelector(
	//This projection reads only card.permissions. Using selectCards caused a
	//40k-card processed-map enumeration during warm boot for no semantic gain.
	selectRawCards,
	(cards : Cards) : UserPermissionsForCards => {
		const result : UserPermissionsForCards = {};
		for (const card of Object.values(cards)) {
			if (!card.permissions) continue;
			for (const [permissionKey, uids] of TypedObject.entries(card.permissions)) {
				for (const uid of (uids || [])) {
					if (!result[uid]) result[uid] = {};
					if (!result[uid][permissionKey]) result[uid][permissionKey] = [];
					const arr = result[uid][permissionKey];
					if (!arr) throw new Error('We just set arr but it wasnt set');
					arr.push(card.id);
				}
			}
		}
		return result;
	}
);

export const selectUidsWithPermissions = createSelector(
	selectAllPermissions,
	selectUserPermissionsForCardsMap,
	(allPermissions, cardsMap) => Object.fromEntries(Object.entries(allPermissions || {}).map(entry => [entry[0], true]).concat(Object.entries(cardsMap).map(entry => [entry[0], true])))
);

export const selectWorkerIDF = (state : State) => state.data.workerIDF;

// Convert WorkerIDFData to IDFMap format if available. Its own selector so
// the wrapper object keeps IDENTITY across generator rebuilds — the
// generator's shared fingerprint cache is keyed on the IDF map object, so a
// fresh wrapper per rebuild would silently defeat it. (The worker map is
// frozen per epoch precisely so this identity — and with it the cache —
// lives for the whole session.)
//
// Before the worker's first epoch delivery, worker modes get the
// PENDING_IDF_MAP sentinel (TF-only ranking) rather than null: null would
// make FingerprintGenerator run a synchronous whole-corpus IDF build on the
// UI thread, the multi-second stall the worker index exists to remove. Off
// mode returns null and keeps the local small-corpus computation.
export const selectWorkerIDFMap = createSelector(
	selectWorkerIDF,
	(workerIDF) => workerIDF ? {
		idf: workerIDF.idf,
		maxIDF: workerIDF.maxIDF
	} : (corpusWorkerOwnsCardIngestion() ? PENDING_IDF_MAP : null)
);

export const selectFingerprintGenerator = createSelector(
	selectCards,
	selectWorkerIDFMap,
	selectConcepts,
	selectSynonymMap,
	(cards, idfMap, concepts, synonyms) => new FingerprintGenerator(cards, undefined, undefined, idfMap, concepts, synonyms)
);

//getSemanticFingerprintForCard operates on the actual cardObj passed, so it can
//work for cards that have been modified.
export const getSemanticFingerprintForCard = (state : State, cardObj : ProcessedCard, optFieldList? : CardFieldType[]) => {
	return selectFingerprintGenerator(state).fingerprintForCardObj(cardObj, optFieldList);
};

//A map of tagID to the semantic fingerprint for that card. A tag's semantic
//fingerprint is created by adding up all of its cards semantic fingerprint,
//resorting, and re-trimming down to fingerprint size. They can be compared
//directly to a given card's fingerprint.
const selectTagsSemanticFingerprint = createSelector(
	selectTags,
	selectFingerprintGenerator,
	(tags : Sections, fingerprintGenerator : FingerprintGenerator) : {[id : TagID]: Fingerprint} => {
		if (!tags) return {};
		const result : {[id : TagID]: Fingerprint} = {};
		for (const [tagID, tag] of Object.entries(tags)) {
			result[tagID] = fingerprintGenerator.fingerprintForCardIDList(tag.cards);
		}
		return result;
	}
);

let memoizedEditingNormalizedCard : ProcessedCard | undefined = undefined;
let memoizedEditingNormalizedCardExtractionVersion = -1;

//selectEditingNormalizedCard is like editing card, but with nlp properties set.
//It uses custom memoization because it should only update when the extraction
//version increases, since lots of expensive nlp stuff is downstream of it, and
//if it ran every single keystroke while editingCard was being edited it would
//be very slow. When extractionVersion increments, that's the system saying it's
//OK to run the expensive properties again.
export const selectEditingNormalizedCard = (state : State) : ProcessedCard | undefined => {
	const extractionVersion = selectEditingCardExtractionVersion(state);
	if (memoizedEditingNormalizedCardExtractionVersion != extractionVersion) {
		memoizedEditingNormalizedCard = undefined;
	}
	//null is a totally legal value to have, so we signal we need a recalculation via undefined.
	if (memoizedEditingNormalizedCard === undefined) {
		const start = performance.now();
		//Note: this processing logic should be the same as selectCards processing.
		const editingCard = selectEditingCard(state);
		if (editingCard) {
			const cards = selectRawCards(state);
			const fallbackMap = backportFallbackTextMapForCard(editingCard, cards);
			// Keep editing normalization cheap. Suggested concepts use the global
			// concept map as a lookup after tokenizing the card; attaching every
			// concept as importantNgrams here makes semantic word counting scan
			// the full concept set against the editing text.
			//Full enrichment (concepts + synonyms), exactly like master: this
			//only re-runs on the ~1s extraction-version debounce, never per
			//keystroke, and empty maps made similar-card ranking and semantic
			//word counts diverge from the saved card's (regression sweep).
			memoizedEditingNormalizedCard = cardWithNormalizedTextProperties(editingCard, fallbackMap || {}, selectConcepts(state), selectSynonymMap(state));
		} else {
			memoizedEditingNormalizedCard = undefined;
		}
		const duration = performance.now() - start;
		//Gated like everything else in src/perf.ts. This sits on the editing
		//path and logged unconditionally in production builds.
		if (duration > 50 && perfEnabled()) console.log(`[PERF] selectEditingNormalizedCard: ${duration.toFixed(1)}ms`);
		memoizedEditingNormalizedCardExtractionVersion = extractionVersion;
	}
	return memoizedEditingNormalizedCard;
};

//EditingCard updates immediately upon keystroke, but doesn't have nlp set.
//editingNormalizedCard has nlp set, but only updates after a delay. This
//returns a hybrid object that updates whenever editingCard does, but munges in
//the most recent nlp block.
export const selectEditingCardwithDelayedNormalizedProperties = createSelector(
	selectEditingCard,
	selectEditingNormalizedCard,
	(editing, normalized) => {
		if (!editing) return editing;
		if (!normalized) return editing;
		return {...editing, nlp:normalized.nlp};
	}
);

export const selectEditingCardForDisplay = createSelector(
	selectEditingCard,
	selectActiveCard,
	selectEditingNormalizedCard,
	(editing, active, normalized) => {
		if (!editing) return null;
		if (!active) return editing;
		//Prefer the freshly normalized editing card's NLP (updated on the ~1s
		//extraction debounce) so display-derived features track typing instead
		//of freezing at the last save; the active card is only the fallback
		//before the first normalization lands.
		return {
			...active,
			...editing,
			nlp: normalized?.nlp || active.nlp,
			importantNgrams: normalized?.importantNgrams || active.importantNgrams,
			synonymMap: normalized?.synonymMap || active.synonymMap
		};
	}
);

//The optimistic face for a committed-but-unconfirmed single-card save: the
//draft the user just saved, merged over the active card the same way
//selectEditingCardForDisplay merges before the first normalization lands (the
//active card's nlp/importantNgrams/synonymMap are the display fallback; the
//pending window is sub-second in the common case). Non-null only while the
//durable executor is between accepting the save and the server settling it,
//and only for the card the save belongs to — navigate away and the overlay
//simply doesn't apply.
export const selectPendingSaveCardForDisplay = createSelector(
	selectPendingSaveCard,
	selectActiveCardEnriched,
	(pendingSaves, active) : ProcessedCard | null => {
		if (!pendingSaves || !active) return null;
		const pending = pendingSaves[active.id];
		if (!pending) return null;
		return {
			...active,
			...pending,
			nlp: active.nlp,
			importantNgrams: active.importantNgrams,
			synonymMap: active.synonymMap
		};
	}
);

export const selectEditingUnderlyingCard = createSelector(
	selectCards,
	selectEditingCard,
	(cards : ProcessedCards, editingCard : Card) : ProcessedCard | null => editingCard ? cards[editingCard.id] : null
);

export const selectEditingCardHasUnsavedChanges = createSelector(
	selectEditingCard,
	selectEditingUnderlyingCardSnapshot,
	(editingCard, snapshot) => cardDiffHasChanges(generateCardDiff(snapshot, editingCard))
);

const selectEditingUnderlyingCardSnapshotDiff = createSelector(
	selectEditingUnderlyingCard,
	selectEditingUnderlyingCardSnapshot,
	(underlyingCard, underlyingCardSnapshot) => generateCardDiff(underlyingCardSnapshot, underlyingCard)
);

export const selectOvershadowedUnderlyingCardChangesDiff = createSelector(
	selectEditingOriginalUnderlyingCardSnapshot,
	selectEditingUnderlyingCard,
	selectEditingCard,
	(original, snapshot, current) => overshadowedDiffChanges(original, snapshot, current)
);

export const selectOvershadowedUnderlyingCardChangesDiffDescription = createSelector(
	selectOvershadowedUnderlyingCardChangesDiff,
	(diff) => cardDiffDescription(diff)
);

export const selectEditingUnderlyingCardSnapshotDiffDescription = createSelector(
	selectEditingUnderlyingCardSnapshotDiff,
	(diff) => cardDiffDescription(diff)
);

//Warning: this is EXTREMELY expensive. Like 10 seconds of processing expensive!
const selectWordCloudForPossibleMissingConcepts = createSelector(
	selectCards,
	(cards) => possibleMissingConcepts(cards).wordCloud()
);

const selectEditingCardSemanticFingerprint = createSelector(
	selectEditingNormalizedCard,
	selectFingerprintGenerator,
	(card, fingerprintGenerator) => card ? fingerprintGenerator.fingerprintForCardObj(card) : new Fingerprint()
);

export const selectEditingCardSuggestedConceptReferences = createSelector(
	selectEditingNormalizedCard,
	selectConcepts,
	(card, concepts) => card ? suggestedConceptReferencesForCard(card, concepts) : []
);

const NUM_SIMILAR_TAGS_TO_SHOW = 3;

//selectEditingCardSuggestedTags returns the tags for the editing card that are
//suggested--that is that are similar to the semantics of this card, but are not
//yet on the card.
export const selectEditingCardSuggestedTags = createSelector(
	selectEditingCardwithDelayedNormalizedProperties,
	selectEditingCardSemanticFingerprint,
	selectTagsSemanticFingerprint,
	selectFingerprintGenerator,
	(card, cardFingerprint, tagFingerprints, fingerprintGenerator) => {
		if (!card || Object.keys(card).length == 0) return [];
		if (!tagFingerprints || Object.keys(tagFingerprints).length == 0) return [];
		const closestTags = fingerprintGenerator.closestOverlappingItems('', cardFingerprint, tagFingerprints);
		if (closestTags.size == 0) return [];
		const excludeIDs = new Set(card.tags);
		const result = [];
		for (const tagID of closestTags.keys()) {
			if (excludeIDs.has(tagID)) continue;
			result.push(tagID);
			if (result.length >= NUM_SIMILAR_TAGS_TO_SHOW) break;
		}
		return result;
	}
);

//selectingEitingOrActiveCard returns either the editing card, or else the
//active card (enriched with concepts so fingerprinting and highlighting work).
const selectEditingOrActiveNormalizedCard = createSelector(
	selectEditingNormalizedCard,
	selectActiveCardEnriched,
	(editing, active) => editing && Object.keys(editing).length > 0 ? editing : active
);

export const selectWordCloudForActiveCard = createSelector(
	selectEditingOrActiveNormalizedCard,
	selectFingerprintGenerator,
	(card, fingerprintGenerator) => {
		if (!card) return emptyWordCloud();
		const fingerprint = fingerprintGenerator.fingerprintForCardObj(card);
		return fingerprint.wordCloud();
	}
);

//Selects the set of all cards the current user can see (which even includes
//ones not in default)
export const selectAllCardsFilter = createSelector(
	selectRawCards,
	createCardsDiffSelector({
		name: 'allCardsFilter',
		needsRecompute: membershipChanged,
		compute: (cards) => Object.fromEntries(Object.entries(cards).map(entry => [entry[0], true] as [CardID, true]))
	})
);

//selectTagInfosForCards selects a tagInfos map based on all cards. Used for
//example for showing missing link auto todos in card-editor.
//
//TagInfo.title is what tag-chip renders (tag-chip._displayName returns
//info.title || the raw tag). This set it to card.name — which is a
//CardIdentifier, i.e. the URL slug, or the raw Firestore id for a card with no
//slug. So every card chip in the app rendered `perf-card-42`, and the
//key-card control's careful branch between "a card by its title" and "a card
//you can't see" resolved to the first arm with an identifier in it. HS-1.4:
//a card id is an internal identifier and never reaches a user.
//
//card.title is the card's own display title, and it is what card-thumbnail-list
//shows for the same card. The slug remains the fallback rather than being
//dropped: a card genuinely without a title (a full-bleed card titled from its
//body) has nothing better, and falling back to what was shown before cannot be
//a regression. needsRecompute now watches title as well, or a rename would not
//reach the chips.
export const selectTagInfosForCards = createSelector(
	selectRawCards,
	createCardsDiffSelector({
		name: 'tagInfosForCards',
		needsRecompute: delta => anyChangedCardDiffers(delta, (prev, next) => prev.name !== next.name || prev.title !== next.title),
		//An untitled working-notes card keeps an EMPTY title here rather
		//than falling back to its name (an id), so a chip or label can show
		//its dated display title instead (HS-1.4: never an id as a name).
		compute: cards => Object.fromEntries(Object.entries(cards).map(entry => [entry[0], {id: entry[0], title: entry[1] ? (entry[1].title || (entry[1].card_type === 'working-notes' ? '' : entry[1].name)) : '', previewCard: entry[0]}]))
	})
);

//Own-key lookups: a card whose id is 'constructor' or 'toString' must not
//read as starred or read via Object.prototype (the reducers already use
//own-key semantics; these are the readers the star/read actions consult
//before dispatching).
export const getCardHasStar = (state : State, cardId : CardID) : boolean => {
	const stars = selectUserStars(state) || {};
	return Object.prototype.hasOwnProperty.call(stars, cardId) && Boolean(stars[cardId]);
};

export const getCardIsRead = (state : State, cardId : CardID) : boolean => {
	const reads = selectUserReads(state) || {};
	return Object.prototype.hasOwnProperty.call(reads, cardId) && Boolean(reads[cardId]);
};

export const getCardInReadingList = (state : State, cardId : CardID) : boolean => {
	return (selectUserReadingListMap(state) || {})[cardId] || false;
};

export const getUserMayResolveThread = userMayResolveThread;
export const getUserMayEditMessage = userMayEditMessage;

export const getMessageById = (state : State, messageId : CommentMessageID) : CommentMessage | null => {
	const messages = selectMessages(state);
	if (!messages) return null;
	return messages[messageId];
};

export const getThreadById = (state : State, threadId : CommentThreadID) : CommentThread | null => {
	const threads = selectThreads(state);
	if (!threads) return null;
	return threads[threadId];
};

export const getCardById = (state : State, cardId : CardID) : ProcessedCard | null => {
	const cards = selectCards(state);
	if (!cards) return null;
	return cards[cardId];
};

export const getIdForCard = (state : State, idOrSlug : CardIdentifier) : CardID => {
	const slugIndex = selectSlugIndex(state);
	return slugIndex[idOrSlug] || idOrSlug;
};

export const getAuthorForId = (state : State, authorId : Uid) : Author => {
	const authors = selectAuthors(state);
	return authorOrDefault(authorId, authors || {});
};

const authorOrDefault = (authorId : Uid, authors : AuthorsMap) : Author => {
	const author = authors[authorId];
	if (!author){
		return {
			id: '',
			photoURL: '',
			updated: new Timestamp(0, 0),
			displayName: 'Unknown user'
		};
	}
	return author;
};

export const getCard = (state : State, cardIdOrSlug : CardIdentifier) : ProcessedCard | null  => getCardById(state, getIdForCard(state, cardIdOrSlug));

export const getSection = (state : State, sectionId : SectionID) : Section | null => {
	if (!state.data) return null;
	return state.data.sections[sectionId] || null;
};

const selectCardTodosMapForCurrentUser = createSelector(
	selectUserIsAdmin,
	selectFilters,
	(isAdmin, filters) => isAdmin ? filters[TODO_COMBINED_FILTER_NAME] : {}
);

export const selectUserReadingListMap = createSelector(
	selectUserReadingList,
	list => Object.fromEntries((list || []).map(item => [item, true]))
);

//for use to pass into card-badges.cardBadges.badgeMap
export const selectBadgeMap = createSelector(
	selectUserStars,
	selectUserReads,
	selectCardTodosMapForCurrentUser,
	selectUserReadingListMap,
	selectExplicitlySelectedCardIDs,
	(stars, reads, todos, readingList, selected) => ({stars, reads, todos, readingList, selected})
);

//TODO: once factoring the composed threads selctors into this file, refactor
//this to just select the composed threads.
export const selectActiveCardThreadIds = createSelector(
	selectActiveCardID,
	selectThreads,
	(cardId, rawThreads) => {
		const threads = rawThreads || {};
		return Object.keys(threads).filter(threadId => threads[threadId].card == cardId);
	}
);

export const selectActiveCardComposedThreads = createSelector(
	selectState,
	selectActiveCardThreadIds,
	selectThreads,
	selectMessages,
	selectAuthors,
	(state, threadIds, threads, messages, authors) => threadIds.map(id => composedThread(state, id, threads || {}, messages || {}, authors || {})).filter(thread => !!thread) as ComposedCommentThread[]
);

const composedThread = (state : State, threadId : CommentThreadID, threads : CommentThreads, messages : CommentMessages , authors : AuthorsMap) : ComposedCommentThread | null => {
	const originalThread = threads[threadId];
	if (!originalThread) return null;
	const expandedMessages = [];
	for (const messageId of Object.values(originalThread.messages)) {
		const message = composedMessage(state, messageId, messages, authors);
		if (message) expandedMessages.push(message);
	}
	return {
		...originalThread,
		expandedMessages: expandedMessages,
		expandedAuthor: authorOrDefault(originalThread.author, authors),
		mayResolve: userMayResolveThread(state, originalThread),
	};
};

const composedMessage = (state : State, messageId : CommentMessageID, messages : CommentMessages, authors : AuthorsMap) : ComposedCommentMessage | null => {
	//TODO: return composed children for threads if there are parents
	const originalMessage = messages[messageId];
	if (!originalMessage) return null;
	return {
		...originalMessage,
		expandedAuthor: authorOrDefault(originalMessage.author, authors),
		mayEdit: userMayEditMessage(state, originalMessage)
	};
};

export const selectUserDataIsFullyLoaded = createSelector(
	selectAuthPending,
	selectUserObjectExists,
	selectStarsLoaded,
	selectReadsLoaded,
	selectReadingListLoaded,
	selectUserPermissionsLoaded,
	(pending, userExists, starsLoaded, readsLoaded, readingListLoaded, permissionsLoaded) => {
		if (pending) return false;
		if (!userExists) return true;
		return starsLoaded && readsLoaded && readingListLoaded && permissionsLoaded;
	}
);

export const selectCommentsAreFullyLoaded = createSelector(
	selectThreadsLoaded,
	selectMessagesLoaded,
	(threadsLoaded, messagesLoaded) => threadsLoaded && messagesLoaded
);

//This is different from selectUserPermissionsLoaded because it also takes into
//account whether we're even going to try to load them. Note that there is a
//brief period when the app boots up that this is false but may switch to true.
export const selectUserPermissionsFinal = createSelector(
	selectAuthPending,
	selectUserObjectExists,
	selectUserPermissionsLoaded,
	(pending, userObjectExists, permissionsLoaded) => {
		if (pending) return false;
		if (!userObjectExists) return true;
		return permissionsLoaded;
	}
);

export const selectCardsLoaded = createSelector(
	selectUserPermissionsFinal,
	selectLoadingCardFetchTypes,
	(permissionsFinal, fetchTypes) => permissionsFinal && Object.keys(fetchTypes).length == 0
);

export const selectSectionsAndTagsLoaded = createSelector(
	selectSectionsLoaded,
	selectTagsLoaded,
	(sectionsLoaded, tagsLoaded) => sectionsLoaded && tagsLoaded
);

//DataIsFullyLoaded returns true if we've loaded all of the card/section
//information we're going to load.
export const selectDataIsFullyLoaded = createSelector(
	selectCardsLoaded,
	selectSectionsLoaded,
	selectTagsLoaded,
	selectUserDataIsFullyLoaded,
	(cardsLoaded, sectionsLoaded, tagsLoaded, userDataLoaded) => cardsLoaded && sectionsLoaded && tagsLoaded && userDataLoaded
);

export const selectActivePreviewCard = createSelector(
	selectCards,
	selectActivePreviewCardId,
	(cards, activeCardId) => cards[activeCardId] || null
);

export const selectActiveCardTodosForCurrentUser = createSelector(
	selectUserMayEditActiveCard,
	selectActiveCard,
	(userMayEditCard, card) => userMayEditCard ? cardTODOConfigKeys(card, false) : []
);

export const selectActiveCardTweets = createSelector(
	selectActiveCard,
	selectTweets,
	(card, tweets) => Object.fromEntries(Object.entries(tweets).filter(entry => entry[1].card == (card ? card.id : '')))
);

//selectEditingCardAutoTodos will opeate on not the actual filter set, but one
//that has been updated with the current editingCard values.
export const selectEditingCardAutoTodos = createSelector(
	selectEditingCard,
	(card) => card ? cardTODOConfigKeys(card, true) : []
);

//Map of filterName -> filterDescription for all legal filter-names (normal and configurable)
export const selectFilterDescriptions = createSelector(
	selectSections,
	selectTags,
	(sections, tags) => {
		return {
			...CARD_FILTER_DESCRIPTIONS,
			...Object.fromEntries(Object.entries(sections).map(entry => [entry[0], 'Matches cards in the ' + entry[1].title + ' section'])),
			...Object.fromEntries(Object.entries(tags).map(entry => [entry[0], 'Matches cards in the ' + entry[1].title + ' tag'])),
		};
	}
);

//Every filter name this app can resolve RIGHT NOW, as a set: the static
//registry, its inverses, and the section/tag names that have loaded. Empty
//until sections and tags are in, which is the honest answer — before then
//"this name is unknown" cannot be distinguished from "this name has not
//arrived yet", and callers treat an empty set as "do not judge".
export const selectKnownCollectionFilterNames = createSelector(
	selectFilterDescriptions,
	selectSectionsAndTagsLoaded,
	(descriptions, loaded) : ReadonlySet<string> =>
		loaded ? new Set([...Object.keys(descriptions), ...Object.keys(INVERSE_FILTER_NAMES)]) : new Set<string>()
);

//THE LIVE CORPUS'S OWN NAMES FOR ITS FILTERS, memoized on the candidates the
//names are derived FROM. Every host that renders a clause needs this map, and
//rebuilding it per host per state change would both cost the whole candidate
//list each time and hand the sentence a new object identity on every unrelated
//update — which is precisely what its own label memo is keyed on.
export const selectCollectionFilterLabels = createSelector(
	(state : State) => selectCollectionComposerCandidates(state),
	(candidates) : Record<string, string> => collectionFilterLabels(candidates)
);

export const selectCollectionComposerCandidates = createSelector(
	selectSections,
	selectTags,
	selectAuthorAndCollaboratorUserIDs,
	selectAuthors,
	selectUid,
	(sections, tags, visibleContributorIDs, authors, uid) => {
		const reserved = new Set(Object.keys(CARD_FILTER_DESCRIPTIONS));
		const sectionIDs = new Set(Object.keys(sections));
		const tagIDs = new Set(Object.keys(tags));
		const visibleContributors = visibleContributorIDs
			.filter(contributorID => Boolean(contributorID && authors[contributorID]?.displayName))
			.sort();
		const contributorNameCounts : Record<string, number> = {};
		for (const contributorID of visibleContributors) {
			const name = authors[contributorID].displayName.toLowerCase();
			contributorNameCounts[name] = (contributorNameCounts[name] || 0) + 1;
		}
		const contributorNameOrdinals : Record<string, number> = {};
		const candidates : CollectionComposerCandidate[] = [
			...Object.entries(sections).filter(([id]) => !reserved.has(id) && !tagIDs.has(id)).map(([id, section]) => ({
				filter: id,
				category: 'section' as const,
				label: `In section “${section.title}”`,
				detail: `Keeps cards in the ${section.title} section`,
				aliases: [id, section.title, 'section'],
				valueLabel: section.title,
				clauseLabel: `Section ${section.title}`,
				//THE CORPUS-FIT TERM IN THE COMPLETION RANKING: how much of the
				//corpus this value actually covers. A section's own membership
				//list is the cheapest honest answer and it is already in the
				//store. Never displayed — a row's number comes from running the
				//collection, which is a fresher and different fact.
				corpusCount: (section.cards || []).length,
			})),
			...Object.entries(tags).filter(([id]) => !reserved.has(id) && !sectionIDs.has(id)).map(([id, tag]) => ({
				filter: id,
				category: 'tag' as const,
				label: `Tagged “${tag.title}”`,
				detail: `Keeps cards tagged ${tag.title}`,
				aliases: [id, tag.title, 'tag', 'tagged'],
				valueLabel: tag.title,
				clauseLabel: `Tagged ${tag.title}`,
				corpusCount: (tag.cards || []).length,
			})),
			...Object.entries(CARD_TYPE_CONFIGURATION).map(([id, configuration]) => ({
				filter: id,
				category: 'card type' as const,
				label: `Card type: ${toTitleCase(id.split('-').join(' '))}`,
				detail: configuration.description || `Keeps ${id} cards`,
				aliases: [id, 'type', 'card type'],
				valueLabel: toTitleCase(id.split('-').join(' ')),
				clauseLabel: `Card Type ${toTitleCase(id.split('-').join(' '))}`,
			})),
			{
				filter: TODO_COMBINED_FILTER_NAME,
				category: 'todo' as const,
				label: 'Has any TODO',
				detail: 'Keeps cards with at least one unfinished TODO',
				aliases: ['todo', 'todos', 'unfinished', 'needs work'],
			},
			...visibleContributors.map(contributorID => {
				const displayName = authors[contributorID].displayName;
				const isMe = contributorID === uid;
				const normalizedName = displayName.toLowerCase();
				const ordinal = (contributorNameOrdinals[normalizedName] || 0) + 1;
				contributorNameOrdinals[normalizedName] = ordinal;
				const disambiguatedName = contributorNameCounts[normalizedName] > 1 && !isMe ? `${displayName} (${ordinal})` : displayName;
				return {
					filter: `author/${contributorID.toLowerCase()}`,
					category: 'author' as const,
					label: isMe ? 'My cards' : `Cards ${disambiguatedName} authored or collaborated on`,
					detail: isMe ? 'Keeps cards I authored or collaborated on' : `Keeps cards ${disambiguatedName} authored or collaborated on`,
					aliases: isMe ? ['my cards', 'mine', 'author', 'collaborator', 'contributor'] : [displayName, 'author', 'collaborator', 'contributor'],
					searchValues: [displayName, isMe ? 'my cards' : '', isMe ? 'mine' : '', 'author', 'collaborator', 'contributor'].filter(Boolean).map(value => value.toLowerCase()),
					urlDetail: 'Adds a durable contributor clause; copied links keep the same person',
					valueLabel: displayName,
					//The clause label is the one name this filter carries — in the row,
					//the chip, and the receipt — so your own cards are "My Cards"
					//everywhere rather than "My cards" in one place and "Contributed
					//By Jordan" in another.
					clauseLabel: isMe ? 'My Cards' : `Contributed By ${disambiguatedName}`,
				};
			}),
			{
				filter: 'updated/after/today',
				category: 'date' as const,
				label: 'Updated today',
				detail: 'Keeps cards substantively updated after local midnight today',
				aliases: ['today', 'updated today', 'changed today', 'recent'],
			},
			{
				filter: 'updated/after/7-days-ago',
				category: 'date' as const,
				label: 'Updated since 7 days ago',
				detail: 'Keeps cards substantively updated after local midnight seven days ago',
				aliases: ['week', 'weekly', 'last 7 days', 'since 7 days ago', 'recent'],
			},
		];
		return candidates.map(candidate => ({
			...candidate,
			searchValues: candidate.searchValues || [candidate.label, candidate.filter, candidate.category, ...(candidate.aliases || [])].map(value => value.toLowerCase()),
		}));
	}
);

export const selectActiveCollectionDescription = createSelector(
	selectActiveCollectionConfiguration,
	(config) => CollectionDescription.withConfiguration(config)
);

export const selectSnapshotCollectionDescription = createSelector(
	selectSnapshotCollectionConfiguration,
	(config) => {
		if (!config) return new CollectionDescription();
		return CollectionDescription.withConfiguration(config);
	}
);

//This means htat the active section is the only one showing. See also
//selectActiveCardSelection, which just returns the section name of the
//current collection. selectActiveTagId is the analogue for tags.
export const selectActiveSectionId = createSelector(
	selectActiveCollectionDescription,
	selectSections,
	(collectionDescription, sections) => {
		//The activeSectionId is only true if it's the default set and there
		//is precisely one filter who is also a set.
		if(collectionDescription.set != 'main') return '';
		if (collectionDescription.filters.length != 1) return '';
		return sections[collectionDescription.filters[0]] ? collectionDescription.filters[0] : '';
	}
);

//Only true if there is actually an active section to edit--that is, a singluar section.
const selectUserMayEditActiveSection = createSelector(
	selectState,
	selectActiveSectionId,
	(state, sectionID) => sectionID != '' && getUserMayEditSection(state, sectionID)
);

export const selectActiveCollectionCardTypeToAdd = createSelector(
	selectActiveCollectionDescription,
	(collectionDescription) : CardType => {
		if (collectionDescription.set != 'everything') return DEFAULT_CARD_TYPE;
		if (collectionDescription.filters.length != 1) return DEFAULT_CARD_TYPE;
		//Note: we aren't sure that the first filter is a CardType, but it's
		//safe to try because we're just using it to index.
		const possibleCardType = collectionDescription.filters[0] as CardType;
		const cardTypeConfig = CARD_TYPE_CONFIGURATION[possibleCardType];
		if (!cardTypeConfig) return DEFAULT_CARD_TYPE;
		//Working notes already has its own button
		if (possibleCardType === cardTypeFilter('working-notes')) return DEFAULT_CARD_TYPE;
		if (!cardTypeConfig.orphanedByDefault) return DEFAULT_CARD_TYPE;
		return possibleCardType as CardType;
	}
);

//Whether or not, if the user chose to add a card to the current collection, it
//would work. This is true if the card type is content and the user may edit the
//active section, OR it's the everything set with a single filter, for a card
//type that is orphaned by default.
export const selectUserMayAddCardToActiveCollection = createSelector(
	selectUserMayEditActiveSection,
	selectActiveCollectionCardTypeToAdd,
	(userMayEditActiveSection, cardTypeToAdd) => {
		if (userMayEditActiveSection) return true;
		return cardTypeToAdd !== DEFAULT_CARD_TYPE;
	}
);

export const selectExpandedTabConfig = createSelector(
	selectSections,
	selectTags,
	(sections, tags) => tabConfiguration(TAB_CONFIGURATION, TAB_OVERRIDES_CONFIGURATION, sections, tags)
);

//The CollectionDescription to load up if not provided one
export const selectDefaultCollectionDescription = createSelector(
	selectExpandedTabConfig,
	selectSectionsAndTagsLoaded,
	(tabConfig, sectionsAndTagsLoaded) => {
		for (const tab of tabConfig) {
			if (tab.default) return tab.expandedCollection;
		}
		//If everything is laoded and we still don't have one, just navigate to
		//the first tab item with a set collection description
		if (sectionsAndTagsLoaded) {
			for (const tab of tabConfig) {
				if (tab.collection) return tab.expandedCollection;
			}
			//Well, just return the default collection description I guess?
			return new CollectionDescription();
		}
		//there might not be one marked default if sections hasn't loaded.
		return null;
	}
);

export const selectTabCollectionFallbacks = createSelector(
	selectExpandedTabConfig,
	selectSlugIndex,
	(config : ExpandedTabConfig, slugIndex : {[slug : Slug] : CardID}) : {[collectionDescription : string] : CardID[]} => {
		const result : {[collectionDescription : string] : CardID[]} = {};
		for (const item of config) {
			if (!item.fallback_cards) continue;
			result[item.expandedCollection.serialize()] = item.fallback_cards.map(idOrSlug => slugIndex[idOrSlug] || idOrSlug);
		}
		return result;
	}
);

export const selectTabCollectionStartCards = createSelector(
	selectExpandedTabConfig,
	selectSlugIndex,
	(config : ExpandedTabConfig, slugIndex :{[slug: Slug] : CardID} ) : {[collectionDescription : string] : CardID[]} => {
		const result : {[collectionDescription : string] : CardID[]} = {};
		for (const item of config) {
			if (!item.start_cards) continue;
			result[item.expandedCollection.serialize()] = item.start_cards.map(idOrSlug => slugIndex[idOrSlug] || idOrSlug);
		}
		return result;
	}
);

export const selectLastSectionID = createSelector(
	selectSections,
	(sections) => {
		const entries = Object.entries(sections);
		if (!entries.length) return '';
		const lastEntry = entries[entries.length - 1];
		return lastEntry[0];
	}
);

//selectActiveTagId returns a string IFF precisely one tag is being selected.
//Analogue of selectActiveSectionId.
export const selectActiveTagId = createSelector(
	selectActiveCollectionDescription,
	selectTags,
	(collectionDescription, tags) => {
		//The activeSectionId is only true if it's the default set and there
		//is precisely one filter who is also a set.
		if( collectionDescription.set != 'main') return '';
		if (collectionDescription.filters.length != 1) return '';
		return tags[collectionDescription.filters[0]] ? collectionDescription.filters[0] : '';
	}
);

//Whether the card named by pendingNewCardIDToNavigateTo has actually arrived:
//present in the cards map, and — when it belongs to a section — present in
//that section's cards list, so the navigation lands in a collection that
//already contains it. Keyed on the card's OWN arrival rather than on
//fetch-type loading flags, which anything could clear first (an unrelated
//batch of the same fetch type, the bridge's loadComplete sweep) — navigating
//on those raced the card's delivery and auto-opened the editor on a card the
//store did not have yet.
export const selectPendingNewCardArrived = createSelector(
	selectPendingNewCardIDToNavigateTo,
	selectRawCards,
	selectSections,
	(id, cards, sections) : boolean => {
		if (!id) return false;
		const card = cards[id];
		if (!card) return false;
		if (!card.section) return true;
		const section = sections[card.section];
		return Boolean(section && section.cards && section.cards.includes(id));
	}
);

const defaultSetCardsDiffer = (prev : Card, next : Card) : boolean =>
	prev.section !== next.section || prev.sort_order !== next.sort_order;

//Hand-rolled two-input memoizer: recomputes when sections change, but a cards
//change only recomputes if a card's section or sort_order changed.
let _defaultSetState : {sections : Sections, cards : Cards, result : CardID[]} | null = null;

export const selectDefaultSet = createSelector(
	selectSections,
	selectRawCards,
	(sections : Sections, cards : Cards) : CardID[] => {
		if (_defaultSetState && _defaultSetState.sections === sections) {
			const delta = sharedDiffCards(_defaultSetState.cards, cards);
			if (!anyChangedCardDiffers(delta, defaultSetCardsDiffer)) {
				perfCount('diffSelector:defaultSet:skipped');
				_defaultSetState = {sections, cards, result: _defaultSetState.result};
				return _defaultSetState.result;
			}
		}
		perfCount('diffSelector:defaultSet:recompute');
		const result = computeDefaultSet(sections, cards);
		_defaultSetState = {sections, cards, result};
		return result;
	}
);

const everythingSetCardsDiffer = (prev : Card, next : Card) : boolean =>
	prev.sort_order !== next.sort_order;

//Carry the ordering forward over the delta (see updateEverythingSet): a
//single-card save or creation used to re-sort all 40k ids here, twice.
const updateEverythingSetForDelta = (previous : CardID[], cards : Cards, delta : CardsDelta) : CardID[] => {
	const upserted : CardID[] = delta.added.map(card => card.id);
	for (const [prev, next] of delta.changed) {
		if (everythingSetCardsDiffer(prev, next)) upserted.push(next.id);
	}
	return updateEverythingSet(previous, cards, {upserted, removed: delta.removed.map(card => card.id)});
};

//Note; other selectors depend on this being sorted based on descending sort_order
export const selectEverythingSet = createSelector(
	selectRawCards,
	createCardsDiffSelector({
		name: 'everythingSet',
		needsRecompute: delta => anyChangedCardDiffers(delta, everythingSetCardsDiffer),
		compute: makeEverythingSetFromCards,
		update: updateEverythingSetForDelta,
	})
);

const selectEverythingSetSnapshot = createSelector(
	selectRawCardsSnapshot,
	createCardsDiffSelector({
		name: 'everythingSetSnapshot',
		needsRecompute: delta => anyChangedCardDiffers(delta, everythingSetCardsDiffer),
		compute: makeEverythingSetFromCards,
		update: updateEverythingSetForDelta,
	})
);

type SetCollection = {
	[set in SetName]: CardID[]
};

//Existence-gated reading-list set (#752), diff-gated like selectDefaultSet
//so a content-only card edit neither refilters nor changes the result's
//identity: existingCardsOnly returns the raw list identity when every entry
//has a card record (the overwhelmingly common case), and only card
//ADDITIONS/REMOVALS can change existence.
let _readingListSetState : {readingList : CardID[], cards : Cards, result : CardID[]} | null = null;

const selectReadingListSet = createSelector(
	selectUserReadingList,
	selectRawCards,
	(readingList, cards) : CardID[] => {
		if (_readingListSetState && _readingListSetState.readingList === readingList) {
			const delta = sharedDiffCards(_readingListSetState.cards, cards);
			if (!membershipChanged(delta)) {
				_readingListSetState = {readingList, cards, result: _readingListSetState.result};
				return _readingListSetState.result;
			}
		}
		const result = existingCardsOnly(readingList, cards);
		_readingListSetState = {readingList, cards, result};
		return result;
	}
);

let _readingListSetSnapshotState : {readingList : CardID[], cards : Cards, result : CardID[]} | null = null;

const selectReadingListSetSnapshot = createSelector(
	selectUserReadingListSnapshot,
	selectRawCards,
	(readingList, cards) : CardID[] => {
		if (_readingListSetSnapshotState && _readingListSetSnapshotState.readingList === readingList) {
			const delta = sharedDiffCards(_readingListSetSnapshotState.cards, cards);
			if (!membershipChanged(delta)) {
				_readingListSetSnapshotState = {readingList, cards, result: _readingListSetSnapshotState.result};
				return _readingListSetSnapshotState.result;
			}
		}
		const result = existingCardsOnly(readingList, cards);
		_readingListSetSnapshotState = {readingList, cards, result};
		return result;
	}
);

const selectAllSets = createSelector(
	selectDefaultSet,
	selectReadingListSet,
	selectEverythingSet,
	(defaultSet, readingListSet, everythingSet) => {
		const result : SetCollection = {
			'main': defaultSet,
			'reading-list': readingListSet,
			'everything': everythingSet,
		};
		return result;
	}
);

//The sets to use based on the snapshot. We don't override default, because
//default's order is set by the user, so the only time it changed is if the user
//wanted it to change.
const selectSetsSnapshot = createSelector(
	selectAllSets,
	selectEverythingSetSnapshot,
	selectReadingListSetSnapshot,
	(allSets, everythingSetSnapshot, readingListSet) => {
		const result : SetCollection = {
			...allSets, 
			'everything': everythingSetSnapshot,
			'reading-list': readingListSet,
		};
		return result;
	}
);


//Returns a map of cardID -> sorted order in the global order
export const selectSortOrderIndexByCard = createSelector(
	selectEverythingSet,
	(sortedCardIDs : CardID[]) : {[id : CardID] : number} => {
		const result : {[id : CardID] : number} = {};
		let index = 0;
		for (const id of sortedCardIDs) {
			result[id] = index;
			index++;
		}
		return result;
	}
);

//Returns a map of sortIndex --> cardID for the sorted order
export const selectCardIDBySortOrderIndex = createSelector(
	selectSortOrderIndexByCard,
	(index) => Object.fromEntries(Object.entries(index).map(entry => [entry[1], entry[0]]))
);

//Gets the sort_order to put another card adjacent to the given cardID in the
//full set. It finds the next card in the evertyhing set and puts it halfway
//between. By default it adds it after the given card, but if before is true it
//will add it before.
export const getSortOrderImmediatelyAdjacentToCard = (state : State, cardID : CardID, before : boolean) => {
	const sortIndexByCard = selectSortOrderIndexByCard(state);
	const cardIDbySortIndex = selectCardIDBySortOrderIndex(state);
	const cards = selectRawCards(state);
	const card = cards[cardID];
	const numCards = Object.keys(cards).length;
	let keyCardIndex = sortIndexByCard[cardID];
	keyCardIndex += (before ? -1.0 : 1.0);
	if (keyCardIndex < 0) return card.sort_order - DEFAULT_SORT_ORDER_INCREMENT;
	if (keyCardIndex >= numCards) return card.sort_order + DEFAULT_SORT_ORDER_INCREMENT;
	const nextCardID = cardIDbySortIndex[keyCardIndex];
	const nextCard = cards[nextCardID];
	//Return halfway between the two cards.
	return (card.sort_order + nextCard.sort_order) / 2;
};

//Returns the lowest sort order known to be currently in use by cards in this
//set. This may be incorrect if there are unloaded cards.
export const selectLowestSortOrder = createSelector(
	selectEverythingSet,
	selectRawCards,
	(sortedCardIDs, cards) => {
		if (!sortedCardIDs || sortedCardIDs.length == 0) return MIN_SORT_ORDER_VALUE;
		const lowestCardID = sortedCardIDs[sortedCardIDs.length - 1];
		const card = cards[lowestCardID];
		if (!card) return 0.0;
		return card.sort_order;
	}
);

//Returns the highgest sort order known to be currently in use by cards in this
//set. This may be incorrect if there are unloaded cards.
export const selectHighestSortOrder = createSelector(
	selectEverythingSet,
	selectRawCards,
	(sortedCardIDs, cards) => {
		if (!sortedCardIDs || sortedCardIDs.length == 0) return MAX_SORT_ORDER_VALUE;
		const highestCardID = sortedCardIDs[0];
		const card = cards[highestCardID];
		if (!card) return 0.0;
		return card.sort_order;
	}
);

//selects the next sort order to use if you don't care about having it sort in
//front of any cards, just appended after any other card that currently exists.
export const selectSortOrderForGlobalAppend = createSelector(
	selectLowestSortOrder,
	(lowestSortOrder) => lowestSortOrder - DEFAULT_SORT_ORDER_INCREMENT
);

//selects the next sort order to use if you want it to show up in front of any
//existing cards.
export const selectSortOrderForGlobalPrepend = createSelector(
	selectHighestSortOrder,
	(highestSortOrder) => highestSortOrder + DEFAULT_SORT_ORDER_INCREMENT
);

//selectCollectionConstructorArguments returns an array that can be unpacked and
//passed as the arguments to collectionDescription.collection(). It omits the
//optional editingCard, cardsSnapshot, and filtersSnapshot. See also
//selectCollectionConstructorArgumentsWithEditingCard and
//selectCollectionConstructorArgumentsForGhostingCollection.
const selectRelativeDateCacheKey = () => relativeDateCacheKey();

export const selectCollectionConstructorArguments = createSelector(
	selectCards,
	selectAllSets,
	selectFilters,
	selectSections,
	selectTabCollectionFallbacks,
	selectTabCollectionStartCards,
	selectUid,
	selectRandomSalt,
	selectCardSimilarity,
	selectEditingCardSimilarity,
	selectRelativeDateCacheKey,
	selectWorkerIDFMap,
	(cards, sets, filters, sections, fallbacks, startCards, userID, randomSalt, cardSimilarity, editingCardSimilarity, relativeDateKey, idfMap) => ({cards, sets, filters, sections, fallbacks, startCards, userID, randomSalt, cardSimilarity, editingCardSimilarity, relativeDateKey, idfMap: idfMap || undefined})
);

//Like selectCollectionConstructorArguments, but for the active collection. The
//active collection also needs selectCardsSnapshot and selectFiltersSnapshot,
//which change more often than most other collections want. If you want to call
//cardsThatWillBeRemoved, you likely want this. For example, actie collection is
//a ghosting one.
export const selectCollectionConstructorArgumentsForGhostingCollection = createSelector(
	selectCollectionConstructorArguments,
	selectCardsSnapshot,
	selectSetsSnapshot,
	selectFiltersSnapshot,
	(args, cardsSnapshot, setsSnapshot, filtersSnapshot) => ({...args, cardsSnapshot, sets: setsSnapshot, filtersSnapshot})
);

//selectCollectionConstructorArgumentsWithEditingCard is like
//selectCollectionConstructorArguments, but it also includes editingCard.
//editingCard can change often while editing (roughly once per keystroke), which
//can slow down the editing experience so it's best to only use this in cases
//where you know it needs to update, like
//selectExpandedInfoPanelReferenceBlocksForEditingOrActiveCard, since you want
//similar cards to update live for the card.
export const selectCollectionConstructorArgumentsWithEditingCard = createSelector(
	selectCollectionConstructorArguments,
	selectEditingNormalizedCard,
	(args, editingCard) => ({...args, editingCard})
);

export const selectFieldValidationErrorsForEditingCard = createSelector(
	selectEditingCard,
	(card) :{[field in CardFieldType]+?: string}  => {
		const result : {[field in CardFieldType]+?: string} = {};
		if (!card) return result;
		for (const [field, config] of TypedObject.entries(editableFieldsForCardType(card.card_type))) {
			const validator = FIELD_VALIDATORS[field];
			if (!validator) continue;
			result[field] = validator(card[field], card.card_type, config);
		}
		return result;
	}
);

//The previous active collection, so single-card update echoes can hand off
//the already-computed filter/sort work instead of rebuilding from scratch.
let _previousActiveCollection : Collection | null = null;

//#768: the continuity slot above strongly holds one full corpus generation
//(the Collection retains its cards). It cannot be weak-keyed — its whole
//purpose is handing the PREVIOUS generation's collection to the next build —
//so on an auth-scope change, where the old user's collection is wrong to
//reuse anyway, the sign-in/sign-out flow releases it eagerly instead of
//waiting for the next active-collection recompute to displace it.
export const releasePreviousActiveCollection = () => {
	_previousActiveCollection = null;
};

export const selectWorkerActiveCollectionResult = (state : State) => state.collection ? state.collection.workerActiveCollection : null;

const selectWorkerActiveCollectionError = (state : State) => state.collection ? state.collection.workerActiveCollectionError : null;

const selectURLDiagnosticsState = (state : State) => state.collection ? state.collection.urlDiagnostics : {main: [], worker: []};

//Re-exported from its own leaf module: collection history asks the same
//question and cannot import this file, which reaches firebase. See
//url-diagnostics-scope.ts for the matching rule and its limitations.
export { urlDiagnosticsForRawURL };

//URL parts of the ACTIVE collection that the parser did not understand
//(#757): the URL says one thing and the app is showing another, which is
//invisible without a signal — and actively dangerous ahead of Edit All
//Cards, since a typo'd filter is a no-op that widens the selection.
export const selectActiveCollectionURLDiagnostics = createSelector(
	selectPage,
	selectPageExtra,
	selectURLDiagnosticsState,
	(page, pageExtra, diagnostics) : URLDiagnostic[] => {
		//Only collection URLs can carry collection-parse diagnostics
		//(PAGE_DEFAULT in actions/app.ts; literal here to avoid an
		//actions→selectors import cycle).
		if (page !== 'c') return [];
		const merged = [...diagnostics.main];
		for (const diagnostic of diagnostics.worker) {
			if (!merged.some(existing => existing.part === diagnostic.part)) merged.push(diagnostic);
		}
		return urlDiagnosticsForRawURL(merged, pageExtra);
	}
);

//Non-empty (the failure message) when the ACTIVE collection's worker run
//threw — the collection is failed, not empty, and the drawer should say so
//(#739). Scoped to the current description so a stale failure never sticks
//to a different collection after navigation.
export const selectActiveCollectionFailureMessage = createSelector(
	selectActiveCollectionDescription,
	selectWorkerActiveCollectionError,
	(description, error) : string => description && error && error.description === description.serialize() ? error.message : ''
);

export const selectWorkerActiveCollectionReady = createSelector(
	selectActiveCollectionDescription,
	selectWorkerActiveCollectionResult,
	(description, result) => Boolean(description && result && result.description === description.serialize())
);

//Compact per-card metadata pushed by the corpus worker; empty unless the
//worker owns ingestion.
export const selectCardMetas = (state : State) => state.data ? state.data.cardMeta : {};

export const selectActiveCollection = createSelector(
	selectActiveCollectionDescription,
	selectCollectionConstructorArgumentsForGhostingCollection,
	selectWorkerActiveCollectionResult,
	(description, args, workerResult) => {
		if (!description) {
			_previousActiveCollection = null;
			return null;
		}
		//Cutover mode: when the corpus worker has pushed a result for exactly
		//this description, build the collection from it — no UI-thread
		//filtering or sorting. During transitions (boot, description just
		//changed) expose an empty placeholder until the matching authoritative
		//worker result arrives. Never compute the corpus collection on the UI
		//thread in cutover mode.
		if (corpusWorkerServesCollections()) {
			//The placeholder's transitional flag matters: its other fields
			//(ids: [], isFallback: false) are guesses, and consumers that
			//branch on them — the drawer's fallback-hiding rule in
			//particular — must hold their previous answer instead of acting
			//on a lie for a frame (#762).
			const result = workerResult && workerResult.description === description.serialize()
				? workerResult
				: {description: description.serialize(), ids: [], labels: [], numCards: 0, numStartCards: 0, isFallback: false, preview: false, partialMatches: {}, transitional: true};
			const collection = Collection.fromWorkerResult(description, args, result);
			_previousActiveCollection = collection;
			return collection;
		}
		const collection = description.collection(args, _previousActiveCollection);
		_previousActiveCollection = collection;
		return collection;
	}
);


//WHY THE ACTIVE CARD IS IN THE ACTIVE COLLECTION, clause by clause — the input
//to the card info panel's "In this collection" section.
//
//Null wherever there is no honest account to give, and the reasons are worth
//naming because each was a tempting place to guess:
//
//  - no active card, or a collection with no conditions: there is no question.
//  - the collection's own filtering inputs do not know this card. In cutover
//    mode the worker owns ingestion, and a card can be on screen before the main
//    thread's FILTERING snapshot has it; every clause would then come back
//    "does not match" and the panel would confidently say a card is not in the
//    collection it is being read in.
//  - the account and the artifact disagree (Collection.matchedCard). The
//    per-clause verdicts and the collection's own membership come from the same
//    function over the same extras and so cannot differ by construction — but in
//    cutover mode the artifact on screen was computed in the WORKER from its own
//    copy of the corpus, so the construction argument is CHECKED rather than
//    asserted, and a contradiction withdraws the explanation instead of
//    publishing it.
//
//Deliberately not cheap enough to run on every keystroke: a configurable clause
//materializes by scanning the corpus. The info panel calls this from inside its
//existing expensive-properties debounce, where the reference blocks and word
//cloud already live, and stamps the answer with the card it was computed for.
export const selectWhyHereForActiveCard = createSelector(
	selectActiveCollection,
	selectActiveCardID,
	(collection, cardID) : {expression : CollectionExpression, membership : CollectionMembership} | null => {
		if (!collection || !cardID) return null;
		const description = collection.description;
		if (!description.filters.length) return null;
		const extras = collection.filterExtras;
		if (!extras.cards[cardID]) return null;
		const expression = collectionExpressionForDescription(description);
		const membership = collectionMembershipForCard(expression, description.set, cardID, extras);
		const matched = collection.matchedCard(cardID);
		if (matched !== null && matched !== membership.passes) return null;
		return {expression, membership};
	}
);

//Whether they're ALLOWED to edit cards, and whether they're in a collection in
//which reordering is legal. Note: this means that even if it is legal in
//genearl to reorder a collection and the user can modify one card in
//partiuclar, they won't be able to reorder it.
export const selectUserMayReorderActiveCollection = createSelector(
	selectUserMayEditCards,
	selectActiveCollection,
	(userMayEditCards, collection) => Boolean(userMayEditCards && collection && collection.reorderable)
);

export const selectCardsSelected = createSelector(
	selectExplicitlySelectedCardIDs,
	(selected) => Object.keys(selected).length > 0
);

export const selectActiveCollectionNotFullySelected = createSelector(
	selectActiveCollection,
	selectExplicitlySelectedCardIDs,
	(collection, selected) => {
		//If no collection, bail.
		if (!collection) return false;
		//If there's no selection, then bail.
		if (Object.keys(selected).length == 0) return false;
		return !collection.finalSortedCardIDs.every(id => selected[id]);
	}
);

//This is effectively: "would it be useful to offer to only filter to selected cards?"
export const selectActiveCollectionNotFilteredToSelected = createSelector(
	selectActiveCollection,
	selectExplicitlySelectedCardIDs,
	(collection, selected) => {
		//If no collection, bail.
		if (!collection) return false;
		//If there's no selection, then bail.
		if (Object.keys(selected).length == 0) return false;
		const every = collection.finalSortedCardIDs.every(id => selected[id]);
		//It's effectively filtered to selected if every card is selected.
		if (every) return false;
		if (collection.description.filters.includes(SELECTED_FILTER_NAME)) return false;
		return true;
	}
);

//A selection is a set of card IDs, and an ID can name a card this tab does not
//hold: the corpus is still catching up (a bulk import selects its cards the
//moment they are written, before they have come back through the worker), or
//the card was deleted elsewhere. That is a normal, transient state — but it
//used to produce an array with `undefined` HOLES, and every consumer here
//dereferences its elements. One missing card therefore threw inside whatever
//dispatch caused the recompute, which took down the multi-edit dialog and, from
//there, the worker delivery that would have filled the hole.
//
//So the holes are dropped, and the count of them is published separately
//(selectSelectedCardsMissingCount) for the UI to act on. Dropping alone would
//be wrong on its own: a multi-edit that silently covers 53 of 100 selected
//cards is worse than one that refuses, which is why the dialog gates Save on
//that count rather than just narrowing the target set.
//
//The IDS are the cheap answer, and the one every per-state-change consumer
//takes: the multi-edit and bulk-import dialogs are always mounted, so a
//selector here runs on every store change with the dialogs closed, and with
//nothing selected its answer is the whole active collection. Reading the
//CARDS of that answer processes every one of them (selectCards is the lazy
//processing Proxy), which undid the lazy worker collection on every delivery
//(#777). So ids come from the collection's ids and `in` (the Proxy's has
//trap), and selectSelectedCards derives the cards only for the callers that
//want them.
const selectSelectedCardIDsWithMissing = createSelector(
	selectCards,
	selectExplicitlySelectedCardIDs,
	selectActiveCollection,
	(cards, selected, collection) : {ids : CardID[], missing : number} => {
		const selectedIDs = Object.keys(selected) as CardID[];
		if (selectedIDs.length) {
			const present = selectedIDs.filter(id => id in cards);
			return {ids: present, missing: selectedIDs.length - present.length};
		}
		//The collection's cards are materialized from the same corpus, so they
		//are present by construction.
		return {ids: collection ? collection.sortedCardIDs : [], missing: 0};
	}
);

//The ids of selectSelectedCards, in order, without processing a card.
export const selectSelectedCardIDs = createSelector(
	selectSelectedCardIDsWithMissing,
	(result) => result.ids
);

//This is the effective selected cards, which is either the explicitly selected
//cards, or just the active collection if there are no explicitly selected cards.
//Processes every card it names; take selectSelectedCardIDs where ids will do.
export const selectSelectedCards = createSelector(
	selectCards,
	selectSelectedCardIDs,
	(cards, ids) : ProcessedCard[] => ids.map(id => cards[id]).filter((card) : card is ProcessedCard => Boolean(card))
);

//How many explicitly-selected cards this tab does not (yet) hold. Non-zero
//means selectSelectedCards is a SUBSET of what the user selected.
export const selectSelectedCardsMissingCount = createSelector(
	selectSelectedCardIDsWithMissing,
	(result) => result.missing
);

//A dialog edits the IDs captured when it opened. Listener removals and
//collection changes must not silently narrow that intent or widen it to the
//whole collection when the last explicitly selected card disappears.
export const selectMultiEditTargetIDs = (state : State) => state.multiedit?.targetIDs ?? null;
const selectMultiEditCardIDsWithMissing = createSelector(
	selectCards,
	selectMultiEditTargetIDs,
	selectSelectedCardIDsWithMissing,
	(cards, targetIDs, selected) : {ids : CardID[], missing : number} => {
		if (targetIDs === null) return selected;
		const present = targetIDs.filter(id => id in cards);
		return {ids: present, missing: targetIDs.length - present.length};
	}
);
//The ids the multi-edit dialog shows and counts: cheap on every state change
//(the dialog is always mounted); selectMultiEditCards is for the save.
export const selectMultiEditCardIDs = createSelector(selectMultiEditCardIDsWithMissing, result => result.ids);
export const selectMultiEditCards = createSelector(
	selectCards,
	selectMultiEditCardIDs,
	(cards, ids) : ProcessedCard[] => ids.map(id => cards[id]).filter((card) : card is ProcessedCard => Boolean(card))
);
export const selectMultiEditCardsMissingCount = createSelector(selectMultiEditCardIDsWithMissing, result => result.missing);
export const selectMultiEditCardsReferencesUnion = createSelector(selectMultiEditCards, cards => unionReferences(cards));
export const selectMultiEditCardsReferencesIntersection = createSelector(selectMultiEditCards, cards => intersectionReferences(cards));

export const selectSelectedCardsReferencesUnion = createSelector(
	selectSelectedCards,
	(cards) => unionReferences(cards)
);

export const selectSelectedCardsReferencesIntersection = createSelector(
	selectSelectedCards,
	(cards) => intersectionReferences(cards)
);

export const selectSelectedCardsTagsUnion = createSelector(
	selectSelectedCards,
	(cards) => {
		const tags : {[tag : TagID] : true} = {};
		for (const card of cards) {
			for (const tag of card.tags) {
				tags[tag] = true;
			}
		}
		return Object.keys(tags);
	}
);

export const selectSelectedCardsTagsIntersection = createSelector(
	selectSelectedCards,
	(cards) => {
		if (!cards.length) return [];
		const tags : {[tag : TagID] : number} = {};
		for (const card of cards) {
			for (const tag of card.tags) {
				tags[tag] = (tags[tag] || 0) + 1;
			}
		}
		return Object.keys(tags).filter(tag => tags[tag] == cards.length);
	}
);

export const selectMultiEditCardsTagsUnion = createSelector(
	selectMultiEditCards,
	selectSelectedCardsTagsUnion.resultFunc
);
export const selectMultiEditCardsTagsIntersection = createSelector(
	selectMultiEditCards,
	selectSelectedCardsTagsIntersection.resultFunc
);

const selectActiveCollectionWordCloud = createSelector(
	selectActiveCollection,
	selectFingerprintGenerator,
	(collection, fingerprintGenerator) => {
		if (!collection) return null;
		const fingerprint = fingerprintGenerator.fingerprintForCardIDList(collection.sortedCardIDs);
		return fingerprint.wordCloud();
	}
);

//NOTE: this can be EXTREMELY expensive.
export const selectWordCloudForMainCardDrawer = (state : State) : WordCloud | null => {
	return selectSuggestMissingConceptsEnabled(state) ? selectWordCloudForPossibleMissingConcepts(state) : selectActiveCollectionWordCloud(state);
};

//Counts for tabs whose descriptions only use precomputed filter maps: cheap
//set intersections keyed on identity-stable inputs, so they don't recompute
//on unrelated card updates (previously every tab count instantiated a full
//Collection — several filtering the entire everything set — on every args
//identity change, i.e. every card update).
const selectNonConfigurableCountsForTabs = createSelector(
	selectExpandedTabConfig,
	selectAllSets,
	selectFilters,
	selectAllCardsFilter,
	(tabs : ExpandedTabConfig, sets, filters, allCardIDs) : {[tabDescription : string] : number} => {
		const result : {[tabDescription : string] : number} = {};
		for (const tab of tabs) {
			//hideIfEmpty also requires calculating count
			if (!tab.count && !tab.hideIfEmpty) continue;
			if (descriptionRequiresFullCollectionCount(tab.expandedCollection)) continue;
			result[tab.expandedCollection.serialize()] = countForDescription(tab.expandedCollection, sets, filters, allCardIDs);
		}
		return result;
	}
);

const EMPTY_COUNTS : {[tabDescription : string] : number} = Object.freeze({});

//Counts for tabs that genuinely need the full Collection machinery
//(configurable filters). Returns a stable empty object when there are none,
//so the merged selector doesn't churn.
const selectConfigurableCountsForTabs = createSelector(
	selectExpandedTabConfig,
	selectCollectionConstructorArguments,
	(tabs : ExpandedTabConfig, args : CollectionConstructorArguments) : {[tabDescription : string] : number} => {
		let result : {[tabDescription : string] : number} | null = null;
		for (const tab of tabs) {
			if (!tab.count && !tab.hideIfEmpty) continue;
			if (!descriptionRequiresFullCollectionCount(tab.expandedCollection)) continue;
			if (!result) result = {};
			result[tab.expandedCollection.serialize()] = tab.expandedCollection.collection(args).numCards;
		}
		return result || EMPTY_COUNTS;
	}
);

export const selectCountsForTabs = createSelector(
	selectNonConfigurableCountsForTabs,
	selectConfigurableCountsForTabs,
	(nonConfigurable, configurable) : {[tabDescription : string] : number} => ({...nonConfigurable, ...configurable})
);

//The last collection-state verdict of selectCardsDrawerPanelShowing — the
//part of the answer that depends on the collection itself rather than on
//panel/editor state. Held while the active collection is the transitional
//cutover placeholder, whose isFallback: false is a guess: acting on it made
//the drawer flash in for the frames between a navigation (e.g. creating a
//working-notes card from another orphaned card) and the worker's real
//result arriving (#762). null means no authoritative verdict yet this
//session; the boot default is "show", matching the deliberate boot behavior
//recorded below.
let _previousDrawerCollectionVerdict : boolean | null = null;

//The full drawer-showing decision, pure so tests can drive it. Returns the
//answer plus the new collection-state verdict to carry forward. Exported for
//tests only; the app reads selectCardsDrawerPanelShowing.
export const computeCardsDrawerPanelShowing = (
	activeCollection : Collection | null,
	panelOpen : boolean,
	isEditing : boolean,
	editorMinimized : boolean,
	dataFullyLoaded : boolean,
	previousCollectionVerdict : boolean | null
) : [showing : boolean, collectionVerdict : boolean | null] => {
	if (isEditing && editorMinimized) return [false, previousCollectionVerdict];
	if (!panelOpen) return [false, previousCollectionVerdict];
	if (!activeCollection) return [false, previousCollectionVerdict];
	//A transitional placeholder knows nothing about the real collection;
	//hold the previous collection-state verdict rather than flipping on
	//placeholder values. Same reasoning as the boot case below — a
	//transitional state must not be treated as authoritative. While data is
	//NOT fully loaded (boot, and re-boot windows like sign-out/account
	//switch, which rebuild state without a page reload) the boot rule wins
	//over any held verdict: a verdict recorded under a previous auth scope
	//must not hide the drawer during the next boot's loading window.
	if (activeCollection.isTransitional) return [dataFullyLoaded ? (previousCollectionVerdict ?? true) : true, previousCollectionVerdict];
	//During boot the collection is necessarily a fallback, and hiding the
	//drawer for it made the panel pop into existence — a layout jump that
	//reads as a bug. Hold the drawer's normal width while data is still
	//arriving; a fallback collection AFTER load is a real empty state and
	//still hides.
	const verdict = !(activeCollection.isFallback && dataFullyLoaded);
	return [verdict, verdict];
};

//The cardsDrawerPanel hides itself when there are no cards to show (that is,
//for orphaned cards). This is the logic that decides if it's open based on state.
export const selectCardsDrawerPanelShowing = createSelector(
	selectActiveCollection,
	selectCardsDrawerPanelOpen,
	selectIsEditing,
	selectEditorMinimized,
	selectDataIsFullyLoaded,
	(activeCollection, panelOpen, isEditing, editorMinimized, dataFullyLoaded) => {
		const [showing, verdict] = computeCardsDrawerPanelShowing(activeCollection, panelOpen, isEditing, editorMinimized, dataFullyLoaded, _previousDrawerCollectionVerdict);
		_previousDrawerCollectionVerdict = verdict;
		return showing;
	}
);

//This is the final expanded, sorted collection, including start cards. It
//processes every card of a worker-served collection on the main thread, so
//it is for actions that need the cards (the AI prompts); navigation and
//membership questions take selectActiveCollectionCardIDs.
export const selectActiveCollectionCards = createSelector(
	selectActiveCollection,
	(collection) => collection ? collection.finalSortedCards : []
);

//The ids of selectActiveCollectionCards, in order, without expanding a card.
export const selectActiveCollectionCardIDs = createSelector(
	selectActiveCollection,
	(collection) : CardID[] => collection ? collection.finalSortedCardIDs : []
);

const selectActiveCollectionCardIndex = createSelector(
	selectActiveCollectionCardIDs,
	(ids) : Map<CardID, number> => new Map(ids.map((id, index) => [id, index]))
);

export const selectActiveCardIndex = createSelector(
	selectActiveCardID,
	selectActiveCollectionCardIndex,
	(cardId, index) => index.get(cardId) ?? -1
);

export const getCardIndexForActiveCollection = (state : State, cardId: CardID) : number => {
	return selectActiveCollectionCardIndex(state).get(cardId) ?? -1;
};

//returns an array of card-types that are in the BODY_CARD_TYPES that this user has access to
const selectBodyCardTypes = createSelector(
	selectFilters,
	//we can just take advantage of the fact that cards are already set, and there's a filter per card type
	(filters) : CardType[] => (Object.keys(BODY_CARD_TYPES) as CardType[]).filter(cardType => membershipSize(filters[cardType] || {}) > 0)
);

export const selectFindLegalCardTypeFilters = createSelector(
	selectBodyCardTypes,
	selectFindCardTypeFilter,
	//'' stands for 'no filter' and will show up as 'Default'
	//findCardTypeFilter, whatever it is, needs to show up, since it's 'selected'
	//The set thing makes sure we don't have duplicates
	(bodyCardTypes, findCardTypeFilter) : CardType[] => [... new Set(['', ...bodyCardTypes, findCardTypeFilter])] as CardType[]
);

//Whether the find dialog is open generically
const selectFindGeneric = createSelector(
	selectFindReferencing,
	selectFindLinking,
	selectFindPermissions,
	(referencing, linking, permissions) => !referencing && !linking && !permissions
);

export const selectFindStickyFiltersEnabled = (state : State) => state.find ? state.find.stickyFiltersEnabled : false;
export const selectFindStickyFiltersExpression = (state : State) => state.find ? state.find.stickyFiltersExpression : '';

//Validates a sticky search expression: the URL round trip for GRAMMAR (the
//trailing '/' is load-bearing — without it the parser reads the last part
//as a card identifier, the quirk #731 documented) plus a VOCABULARY check
//against the live filter memberships. The round trip alone is grammar-only
//(the parser has no dictionary), so a renamed or misspelled filter parsed
//as "valid" and then silently no-op'd — and a misspelled union MEMBER
//silently narrowed the union — exactly the #731-style silent failure this
//validation exists to prevent (#745 review, verified by execution).
//Returns the component list, or null when anything does not resolve.
export const validateStickySearchExpression = (expression : string, knownFilters : Filters) : string[] | null => {
	try {
		const description = CollectionDescription.deserialize(expression + '/');
		if (!description || !description.filters.length) return null;
		for (const component of description.filters) {
			if (component.includes('/')) {
				//Configurable: the head must be a registered configurable
				//filter (its arguments were already grammar-checked by the
				//round trip, which throws on malformed ones).
				if (!CONFIGURABLE_FILTER_NAMES[component.split('/')[0]]) return null;
				continue;
			}
			for (const member of component.split(FILTER_UNION_DELIMITER)) {
				if (knownFilters[member]) continue;
				if (INVERSE_FILTER_NAMES[member]) continue;
				return null;
			}
		}
		return [...description.filters];
	} catch {
		return null;
	}
};

//THE VOCABULARY A TYPED OPERATOR IS CHECKED AGAINST (owner, F4).
//
//The find dialog's parser never had one: `tag:intrnal` became a filter named
//`intrnal`, which matches no card and says nothing about why. With the live
//corpus in hand the same string resolves to `internal`, because the operator
//already told the resolver which drawer to look in — that scoping is the entire
//benefit of typing `tag:` instead of `intrnal`.
//
//Each list is the family's own namespace and no wider. `filters` is the union of
//the live filter memberships and the inverse names, which is the same pair
//validateStickySearchExpression checks a sticky component against, so `filter:`
//and a sticky expression cannot disagree about what a filter name is.
export const selectQueryOperatorVocabulary = createSelector(
	selectTags,
	selectSections,
	selectFilters,
	selectAuthorsForTagList,
	(tags, sections, knownFilters, authors) : QueryOperatorVocabulary => ({
		tags: Object.keys(tags || {}),
		sections: Object.keys(sections || {}),
		cardTypes: Object.keys(CARD_TYPE_CONFIGURATION),
		filters: [...Object.keys(knownFilters || {}), ...Object.keys(INVERSE_FILTER_NAMES)],
		sorts: Object.keys(SORTS),
		sets: [...SET_NAMES],
		authors: Object.keys(authors || {}).map(uid => uid.toLowerCase()),
	})
);

//The find dialog's TEXT clause: a word search, or — in search by meaning, which
//the caller has already checked the user may use — the cards similar to the
//text as a faux card of the chosen type (#685). A card type filter that is a
//union (or none) embeds the text as the default type.
export const findTextClause = (text : string, byMeaning : boolean, cardTypeFilter : string) : string => {
	if (!byMeaning || !text) return queryFilter(text);
	const cardType = cardTypeFilter && CARD_TYPE_CONFIGURATION[cardTypeFilter as CardType] ? cardTypeFilter as CardType : '';
	return similarToQueryFilter(text, cardType);
};

export const selectCollectionDescriptionForQuery = createSelector(
	selectActiveQueryText,
	selectFindCardTypeFilter,
	selectFindSortByRecent,
	selectActiveCardID,
	selectFindGeneric,
	selectFindStickyFiltersEnabled,
	selectFindStickyFiltersExpression,
	selectFilters,
	selectQueryOperatorVocabulary,
	selectFindQueryIsLiteral,
	selectFindSemanticSearch,
	selectUserMaySearchByMeaning,
	(queryText, cardTypeFilter, sortByRecent, cardID, generic, stickyEnabled, stickyExpression, knownFilters, vocabulary, queryIsLiteral, semanticSearch, maySearchByMeaning) => {
		//ONE PARSER, AND THIS SURFACE READS ALL OF IT (owner, F4). It used to
		//call extractFiltersFromQuery, which returns only [text, filters]
		//because that is all the old grammar could produce. The shared parser
		//also reports a `sort:` and a `set:`, so a typed `sort:stars` now orders
		//the results instead of being searched for as the literal word.
		//...UNLESS NOBODY TYPED IT. Ctrl-L seeds this box with the editor's text
		//SELECTION, and prose read through the operator table loses words to
		//heads it never meant — measured: 'Type: safety' searches for 'safety'
		//and the word 'Type' is gone, 'the set: of all things' drops 'set:', and
		//'type:content' becomes a card-type filter. So provenance decides: text
		//the app put in the box is searched for literally, and the first edit
		//makes it a typed query with the whole table (and the vocabulary's
		//prefix/typo resolution) back in force. The flag describes activeQuery,
		//so the two can never disagree about which reading is in effect.
		const parsed = queryIsLiteral ?
			parseQueryAsLiteralText(queryText) :
			parseQueryOperators(queryText, vocabulary);
		//An operator whose value did not resolve is still applied as a filter —
		//the find dialog has always trusted a typed filter name — but a SORT or a
		//SET is a slot with exactly one legal vocabulary, so an unresolved one is
		//dropped rather than handed to CollectionDescription to reject. Checked
		//against the registries themselves, not against the vocabulary that was
		//passed in, so a corpus that had not loaded yet cannot smuggle one past.
		const typedSort : SortName | '' = parsed.sort && SORTS[parsed.sort as SortName] ? parsed.sort as SortName : '';
		const typedSet : SetName | '' = parsed.set && SET_NAMES.includes(parsed.set as SetName) ? parsed.set as SetName : '';
		const baseFilters = ['has-body'];
		let sort : SortName = 'default';
		if (cardID && !generic) baseFilters.push(excludeFilter(cardsFilter(cardID)));
		if (cardTypeFilter) baseFilters.push(cardTypeFilter);
		//The sticky expression applies in GENERIC search only (#745): in the
		//pick-a-card modes it would silently hide cards the user is trying
		//to link to, from a constraint set during an unrelated search days
		//earlier. A spread, since a general expression parses to a LIST of
		//components, which AND with the rest — including in the empty-query
		//branch below, which is correct: that branch is "recent cards", and
		//a default set should constrain it too.
		if (generic) baseFilters.push(...stickySearchFilterComponents(stickyEnabled, stickyExpression, expression => validateStickySearchExpression(expression, knownFilters)));
		//A TYPED sort: OR set: IS A QUERY. The empty branch below means "the user
		//has asked for nothing", and it answers with similar-cards-and-a-limit —
		//which would be the wrong answer to `sort:stars`, a string that asks for
		//the whole corpus in a stated order.
		if (!parsed.text && !parsed.filters.length && !typedSort && !typedSet) {
			if (generic) {
				//If it's a generic search, we don't want similar cards to
				//current card (which might be a boring section title card), we
				//just want recent cards.
				sort = 'recent';
			} else {
				//If it's a search to find a card to link etc we do want it to
				//be related to the card we're on.
				baseFilters.push(similarFilter(cardID));
			}
			baseFilters.push(limitFilter(10));
			//If there's no query, return the similar cards to the current card
			return new CollectionDescription('everything', baseFilters, sort);
		}
		//SEARCH BY MEANING swaps only the TEXT clause (#685): typed operators,
		//the card type radio and the sticky expression still AND on, so the
		//neighbours are narrowed exactly as a word search would be. The text is
		//embedded as a card of the chosen type when one single type is chosen
		//(the issue's faux card); a union or no choice embeds it as the default
		//type. Without permission the toggle is not drawn, and a stale true is
		//ignored here, so the query stays a word search — the issue's no-op.
		const query = findTextClause(parsed.text, semanticSearch && maySearchByMeaning, cardTypeFilter);
		//A TYPED ORDER OUTRANKS THE 'sort by recent' CHECKBOX, and a typed set
		//outranks the everything default: both are the user saying it in words,
		//in this query, rather than a setting left over from an earlier one.
		return new CollectionDescription(
			typedSet || 'everything',
			[...baseFilters, query, ...parsed.filters],
			typedSort || (sortByRecent ? 'recent' : 'default'),
			typedSort ? parsed.sortReversed : false
		);
	}
);

const selectWorkerQueryCollectionResult = (state : State) => state.collection ? state.collection.workerQueryCollection : null;

const selectFindSearchRecall = (state : State) => state.find ? state.find.searchRecall : null;

//Non-null while the find dialog is waiting on a worker query result AND the
//worker's background search-recall index is still building — the only window
//where "the search is slow because indexing is incomplete" is the honest
//explanation. Self-retires once the build reports ready.
//True when the worker's pushed query result matches the CURRENT find
//description (or the worker doesn't serve collections at all) — i.e. the
//find results on screen are current rather than the stale-while-revalidate
//holdover.
export const selectWorkerQueryCollectionReady = createSelector(
	selectCollectionDescriptionForQuery,
	selectWorkerQueryCollectionResult,
	(description, result) => Boolean(description && result && result.description === description.serialize())
);

//Reactive twin of the durable executor's save-eligibility gate: card saves
//need a base the executor can trust — the server-verified 'live' corpus in
//worker mode, or data-fully-loaded in the main-thread listener modes. UI
//affordances use this to make saves UN-ATTEMPTABLE (disabled with a reason)
//during the window instead of letting the user try and fail.
export const selectCardSavesEligible = createSelector(
	selectCorpusStatus,
	selectDataIsFullyLoaded,
	(corpusStatus, dataFullyLoaded) => {
		if (corpusStatus === 'live') return true;
		if (!corpusWorkerOwnsCardIngestion()) return dataFullyLoaded;
		return false;
	}
);

export const selectFindSearchPreparing = createSelector(
	selectFindDialogOpen,
	selectActiveQueryText,
	selectCollectionDescriptionForQuery,
	selectWorkerQueryCollectionResult,
	selectFindSearchRecall,
	(open, queryText, description, workerResult, recall) : {built : number, total : number} | null => {
		if (!open || !queryText) return null;
		if (!corpusWorkerServesCollections()) return null;
		//If the worker has already answered THIS query, we are not preparing.
		if (workerResult && workerResult.description === description.serialize()) return null;
		//Otherwise we are: either the recall index is still building, or the
		//worker simply has not answered yet. The second case was missing, so
		//pressing Cmd-F before loadComplete showed a confident "0 cards" — the
		//query slot is not subscribed, the stale-while-revalidate guard has no
		//previous collection to hold, and recall is still null — and the user
		//reasonably concluded the card did not exist.
		if (!recall) return {built: 0, total: 0};
		if (recall.ready) return {built: recall.total, total: recall.total};
		return {built: recall.built, total: recall.total};
	}
);

export const selectCollectionForQuery = createSelector(
	selectCollectionDescriptionForQuery,
	selectCollectionConstructorArgumentsWithEditingCard,
	selectWorkerQueryCollectionResult,
	(description, args, workerResult) : Collection => {
		//Cutover mode: the find dialog's collection is served from worker
		//pushes when available, while editing too — the bridge mirrors the
		//editing card into the worker, so the engine's run reads the same
		//unsaved content the local variant would. A result that has not
		//arrived is the transitional placeholder; the local computation
		//below is for the modes in which the worker does not serve.
		if (corpusWorkerServesCollections()) {
			const result = workerResult && workerResult.description === description.serialize()
				? workerResult
				: {description: description.serialize(), ids: [], labels: [], numCards: 0, numStartCards: 0, isFallback: false, preview: false, partialMatches: {}, transitional: true};
			return Collection.fromWorkerResult(description, args, result);
		}
		return description.collection(args);
	}
);

export const selectExpandedPrimaryReferenceBlocksForEditingOrActiveCard = createSelector(
	selectEditingOrActiveNormalizedCard,
	selectCollectionConstructorArgumentsWithEditingCard,
	selectCardIDsUserMayEdit,
	(card, args, cardIDsUserMayEdit) : ExpandedReferenceBlocks => getExpandedPrimaryReferenceBlocksForCard(args, card, cardIDsUserMayEdit)
);

export const selectExpandedPrimaryReferenceBlocksForPreviewCard = createSelector(
	selectActivePreviewCard,
	selectCollectionConstructorArguments,
	selectCardIDsUserMayEdit,
	(card, args, cardIDsUserMayEdit) : ExpandedReferenceBlocks => getExpandedPrimaryReferenceBlocksForCard(args, card, cardIDsUserMayEdit)
);

export const selectExpandedInfoPanelReferenceBlocksForEditingOrActiveCard = createSelector(
	selectEditingOrActiveNormalizedCard,
	selectCollectionConstructorArgumentsWithEditingCard,
	selectCardIDsUserMayEdit,
	(card, args, cardIDsUserMayEdit) : ExpandedReferenceBlocks => {
		const blocks = infoPanelReferenceBlocksForCard(card);
		if (blocks.length == 0) return [];
		//reference-block will hide any ones that shouldn't render because of an empty collection so we don't need to filter
		return expandReferenceBlocks(card, blocks, args, cardIDsUserMayEdit);
	}
);

//Like selectExpandedInfoPanelReferenceBlocksForEditingOrActiveCard, but keyed
//only on the ACTIVE card — deliberately NOT the editing card. The editing
//card changes with every keystroke, and these blocks run ~10 key-card
//collections over the whole corpus (1-2s at 40k cards), so live-updating
//them while typing froze the editor at every pause. While editing, the info
//panel shows the blocks for the card as it was opened; live-updating
//similarity while typing should eventually come from the corpus worker.
export const selectExpandedInfoPanelReferenceBlocksForActiveCard = createSelector(
	selectActiveCardEnriched,
	selectCollectionConstructorArguments,
	selectCardIDsUserMayEdit,
	(card, args, cardIDsUserMayEdit) : ExpandedReferenceBlocks => {
		if (!card) return [];
		const blocks = infoPanelReferenceBlocksForCard(card);
		if (blocks.length == 0) return [];
		return expandReferenceBlocks(card, blocks, args, cardIDsUserMayEdit);
	}
);

export const selectSuggestionsOpen = createSelector(
	selectIsEditing,
	selectSuggestionsRawOpen,
	(editing, suggestionsOpen) => !editing && suggestionsOpen
);

export const selectSuggestionsForActiveCard = createSelector(
	selectActiveCard,
	selectSuggestionsForCards,
	(card, suggestionsForCard) => suggestionsForCard[card?.id || ''] || []
);

//This is useful because the selectedIndex might be larger than the number of
//suggestions, and this clips it.
export const selectSuggestionsEffectiveSelectedIndex = createSelector(
	selectSuggestionsForActiveCard,
	selectSuggestionsSelectedIndex,
	(suggestions, rawIndex) => rawIndex < suggestions.length ? rawIndex : suggestions.length - 1
);

export const selectMultiEditCardDiff = createSelector(
	selectMultiEditReferencesDiff,
	selectMultiEditAddTags,
	selectMultiEditRemoveTags,
	selectMultiEditAddTODOEnablements,
	selectMultiEditAddTODODisablements,
	selectMultiEditPublished,
	(referencesDiff, addTags, removeTags, todoEnablements, todoDisablements, published) => {
		const result : CardDiff = {};
		if (referencesDiff.length) result.references_diff = referencesDiff;
		if (addTags.length) result.add_tags = addTags;
		if (removeTags.length) result.remove_tags = removeTags;
		if (todoEnablements.length) result.auto_todo_overrides_enablements = todoEnablements;
		if (todoDisablements.length) result.auto_todo_overrides_disablements = todoDisablements;
		if (published !== null) result.published = published;
		return result;
	}
);

const selectBulkImportDialogOpenExportContent = createSelector(
	selectBulkImportDialogOverrideCardOrder,
	selectSelectedCards,
	(cardOrder, cards) => {
		let finalCards = cards;
		if (cardOrder) {
			const allCards = Object.fromEntries(cards.map(card => [card.id, card]));
			finalCards = cardOrder.map(id => allCards[id]);
		}
		return exportContentForCards(finalCards);
	}
);

//The open/mode check sits OUTSIDE the memoized selector: reselect evaluates
//every input before the result function, so a check inside it still read
//selectSelectedCards — the whole active collection, processed — on every
//state change of the always-mounted, closed dialog.
export const selectBulkImportDialogExportContent = (state : State) : string => {
	if (!selectBulkImportDialogOpen(state) || selectBulKimportDialogMode(state) != 'export') return '';
	return selectBulkImportDialogOpenExportContent(state);
};

export const selectComposedChats = createSelector(
	selectChats,
	selectChatMessages,
	(chats, messages) : ComposedChats => {
		if (!chats || !messages) return {};
		const result : ComposedChats = {};
		for (const [chatID, chat] of Object.entries(chats)) {
			const messageArray = Object.values(messages).filter(message => message.chat == chatID);
			messageArray.sort((a, b) => a.message_index - b.message_index);
			result[chatID] = {
				...chat,
				messages: messageArray
			};
		}
		return result;
	}
);

export const selectCurrentComposedChat = createSelector(
	selectCurrentChatID,
	selectComposedChats,
	(id , chats) => id ? chats[id] : null
);

export const selectChatsInOrder = createSelector(
	selectChats,
	(chats) => {
		if (!chats) return [];
		const chatArray = Object.values(chats);
		chatArray.sort((a, b) => b.updated.seconds - a.updated.seconds);
		return chatArray;
	}
);

export const selectUserMayChatInCurrentChat = createSelector(
	selectCurrentComposedChat,
	selectUserMayUseAI,
	selectUid,
	(chat, mayUseAI, uid) => {
		if (!chat) return false;
		if (!mayUseAI) return false;
		if (chat.owner != uid) return false;
		return true;
	}
);
