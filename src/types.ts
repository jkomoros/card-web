import {
	ModalValidatorName
} from './modal-validators.js';

//Type-only: nlp.ts imports from here, and a value import would be a cycle.
import type {
	Fingerprint
} from './nlp.js';

import {
	z
} from 'zod';

import {
	FieldValue
} from 'firebase/firestore';

import {
	URLDiagnostic
} from '../shared/url-diagnostics.js';

import {
	FIND_CARD_TO_LINK,
	FIND_CARD_TO_PERMISSION,
	FIND_CARD_TO_REFERENCE,
	FIND_CARD_TO_CONFIGURE,
	FIND_CARD_OPEN
} from '../shared/card_fields.js';

import {
	CollectionDescription
} from './collection_description.js';

import {
	TemplateResult
} from 'lit';

import {
	TabConfigItemInput,
	TabConfigName
} from './types_simple.js';

import {
	CollectionConfiguration,
	SortName,
	SetName,
	ConcreteFilterName,
	Uid,
	CardID,
	Slug,
	CardIdentifier,
	CardType,
	cardTypeSchema,
	ReferenceType,
	referenceTypeSchema,
	ReferencesInfoMap,
	ReferencesInfoMapByType,
	ReferencesArrayByType,
	CardBooleanMap,
	FilterMap,
	FilterMaps,
	FilterMembership,
	Filters,
	CardFilterBits,
	SectionID,
	TagID,
	SectionCore,
	Sections as SharedSections,
	UserPermissionsCore,
	PermissionType,
	CardPermissions,
	CSSColorString,
	ImagePositionType,
	ImageInfo,
	ImageInfoStringProperty,
	ImageInfoNumberProperty,
	ImageInfoImagePositionTypeProperty,
	ImageInfoProperty,
	ImageInfoPropertyValue,
	ImageBlock,
	ImporterType,
	SuggestionType,
	CardFlags,
	CardFlagsRemovals,
	ExpandedReferenceKey,
	ExpandedReferenceObject,
	ExpandedReferenceDelete,
	ReferencesEntriesDiffItem,
	ReferencesEntriesDiff,
	ReferencesDiff,
	ReferencesCardsDiff,
	cardFieldTypeEditableSchema,
	cardFieldTypeNonEditableSchema,
	CardFieldTypeEditable,
	CardFieldTypeNonEditable,
	cardFieldTypeSchema,
	CardFieldType,
	FontSizeBoostMap,
	autoTODOType,
	freeformTODOKey,
	todoType,
	AutoTODOType,
	FreeformTODOKey,
	TODOType,
	autoTODOTypeArray,
	TODOOverrides,
	NonAutoMergeableCardDiff,
	CardDiff,
	Card,
	OpenAIModelName,
	AnthropicModelName,
	AIModelName,
	ChatMessage,
	Chat,
	ChatID,
	ChatMessageID,
	ProcessedCard,
	StringCardMap,
	SynonymMap,
	isProcessedCard,
	IconName,
	CardTypeConfigurationMap,
	AutoSlugConfig,
	CardFieldTypeConfiguration
} from '../shared/types.js';

import {
	Timestamp
} from '../shared/timestamp.js';

//Reexport
export {
	Uid,
	CardID,
	Slug,
	CardIdentifier,
	CardType,
	cardTypeSchema,
	ReferenceType,
	referenceTypeSchema,
	ReferencesInfoMap,
	ReferencesInfoMapByType,
	ReferencesArrayByType,
	CardBooleanMap,
	FilterMap,
	FilterMaps,
	FilterMembership,
	Filters,
	CardFilterBits,
	SectionID,
	TagID,
	SectionCore,
	SharedSections,
	ConcreteFilterName,
	SetName,
	SortName,
	CollectionConfiguration,
	UserPermissionsCore,
	PermissionType,
	CardPermissions,
	CSSColorString,
	ImagePositionType,
	ImageInfo,
	ImageInfoStringProperty,
	ImageInfoNumberProperty,
	ImageInfoImagePositionTypeProperty,
	ImageInfoProperty,
	ImageInfoPropertyValue,
	ImageBlock,
	ImporterType,
	SuggestionType,
	CardFlags,
	CardFlagsRemovals,
	ExpandedReferenceKey,
	ExpandedReferenceObject,
	ExpandedReferenceDelete,
	ReferencesEntriesDiffItem,
	ReferencesEntriesDiff,
	ReferencesDiff,
	ReferencesCardsDiff,
	cardFieldTypeEditableSchema,
	cardFieldTypeNonEditableSchema,
	CardFieldTypeEditable,
	CardFieldTypeNonEditable,
	cardFieldTypeSchema,
	CardFieldType,
	FontSizeBoostMap,
	autoTODOType,
	freeformTODOKey,
	todoType,
	AutoTODOType,
	FreeformTODOKey,
	TODOType,
	autoTODOTypeArray,
	TODOOverrides,
	NonAutoMergeableCardDiff,
	CardDiff,
	Card,
	OpenAIModelName,
	AnthropicModelName,
	AIModelName,
	ProcessedCard,
	StringCardMap,
	SynonymMap,
	isProcessedCard,
	IconName,
	CardTypeConfigurationMap,
	CardFieldTypeConfiguration
};

// PermissionType and CardPermissions now imported from shared/types.js

// CardFieldType and related types now imported from shared/types.js

export const dateRangeType = z.enum([
	'before',
	'after',
	'between'
]);

export type DateRangeType = z.infer<typeof dateRangeType>;

// FontSizeBoostMap now imported from shared/types.js

export type CreateCardOpts = {
	cardType? : CardType;
	section? : SectionID;
	id? : CardID;
	noNavigate? : boolean;
	//If provided, this will be used instead of CardTypeConfig.autoSlug.
	autoSlug?: AutoSlugConfig;
	title? : string,
	body? : string;
}

// CardType now imported from shared/types.js

type CSSPartString = string;

export type WordCloudItemInfo = {
	title : string,
	suppressLink : boolean,
	filter : CSSPartString,
	color? : CSSColorString,
	previewCard? : CardID
}

export type WordCloudItemInfos = {
	[id : string]: WordCloudItemInfo
};

export type WordCloud = [
	string[],
	WordCloudItemInfos
];

// ImagePositionType, ImageInfo, and related types now imported from shared/types.js
// ExpandedReferenceKey, ExpandedReferenceObject, ExpandedReferenceDelete, ReferencesEntriesDiffItem,
// ReferencesEntriesDiff, ReferencesDiff, and ReferencesCardsDiff now imported from shared/types.js

// ImageBlock now imported from shared/types.js

// AutoTODOType, FreeformTODOKey, TODOType, autoTODOTypeArray, and TODOOverrides now imported from shared/types.js

// ReferenceType, ReferencesInfoMap, ReferencesInfoMapByType, and ReferencesArrayByType now imported from shared/types.js

export interface TweetInfo {
	id : string
	user_screen_name : string
	user_id : string
	posted_text : string
	supplied_text : string
	truncated : boolean
	auto_tweet_version : number
	media_expanded_url : string
	media_id : string
	media_url_https : string
	fake : boolean
	created : Timestamp
	card : CardID
	archived : boolean
	archive_date : Timestamp
	retweet_count : number;
	favorite_count : number;
	//Last time we fetched and updated the retweet and favorite counts
	engagement_last_fetched : Timestamp
	//Last time the retweet or favorite counts CHANGED from what we already had
	//stored.
	engagement_last_changed : Timestamp
}

// backportTitleExtractor: if defined, a function taking (rawCard, referenceType,
//  allRawCards) that should return the string to be used for backporting text. If
// not defined, will just use card.title.
export type CardTypeBackportTitleExtractor = ( card : Card, referenceType : ReferenceType, allRawCards : Cards) => string;

export type SortExtra = {
	[cardID : CardID] : number
};

export type SortExtras = {
	[filterName : string]: SortExtra
};

interface WebInfoNode {
	id: CardID,
	name: string
}

export interface WebInfoNodeWithLayout extends WebInfoNode {
	x : number,
	y : number,
}

interface WebInfoEdge {
	source : CardID,
	target : CardID,
	value : number
}

export interface WebInfoEdgeWithLayout {
	source: WebInfoNodeWithLayout,
	target: WebInfoNodeWithLayout,
	value : number
}

export type WebInfo = {
	nodes: WebInfoNode[],
	edges: WebInfoEdge[]
};

export type WebInfoWithLayout = {
	nodes: WebInfoNodeWithLayout[]
	edges: WebInfoEdgeWithLayout[]
}

export type CardIDMap = {
	[id : CardID] : true | Card | ProcessedCard
};

export type SortExtractorResult = [sortValue : number, label : string];

export type SortConfigurationMap = {
	//TODO: make it so no field is optional, which will help detect places where
	//you forgot to add a configuration block for a type. And then do this for
	//others, too.
	[sortName in SortName]: {
		extractor : (card : ProcessedCard, sections : Sections, cards : ProcessedCards, sortExtras : SortExtras, filterExtras: FilterExtras) => SortExtractorResult ,
		description : string,
		labelName? : string | ((sortExtras : SortExtras) => string),
		reorderable? : (sortExtras : SortExtras) => boolean,
	}
}

export type ConfigurableFilterControlPiece = {
	controlType : ConfigurableFilterFuncURLPart,
	description : string,
	//Carried through from the argument definition so the editor can explain the
	//control it is rendering, rather than only labelling it.
	help? : string,
	value : string
}

export type FilterFuncResult = {
	matches: boolean,
	sortExtra? : number,
	partialMatch? : boolean,
	//Whether this result should be considered a preview--e.g the final result
	//relies on a value from the server that has not been downloaded yet.
	preview? : boolean
}

//preview is true if any item returned preview:true in the whole set
export type ConfigurableFilterResult = [result : FilterMembership, reverse : boolean, sortValues : SortExtra | null, partialMatches: CardBooleanMap | null, preview : boolean];

export type ConfigurableFilterFunc = (card : ProcessedCard, extras? : FilterExtras) => FilterFuncResult;

//An optional capability of a configurable filter: directly enumerate the
//matching set (and sort values) instead of having the machinery test every
//card in the corpus against func. Only legal for filters whose func is
//equivalent to membership in an enumerable set (e.g. reference-graph
//filters, whose BFS map already IS the answer); semantics must be identical
//to running func over every card.
export type ConfigurableFilterEnumerator = (extras : FilterExtras) => {matches : FilterMap, sortValues : SortExtra | null};

export type ConfigurableFilterFuncFactoryResult = [func : ConfigurableFilterFunc, reverse : boolean, enumerate? : ConfigurableFilterEnumerator];

type ConfigurableFilterFuncFactory = (filterType : ConfigurableFilterType, ...parts : URLPart[]) => ConfigurableFilterFuncFactoryResult;

const _configurableFilterFuncURLPart = z.enum([
	'date',
	'text',
	'key-card',
	'int',
	'float',
	'reference-type',
	'user-id',
	'sub-filter',
	'multiple-cards',
	'concept-str-or-id',
	//A sub-filter that expand knows how to pass multiple cards to
	'expand-filter'
]);

type ConfigurableFilterFuncURLPart = z.infer<typeof _configurableFilterFuncURLPart>;

type ConfigurableFilterFuncArgument = {
	type : ConfigurableFilterFuncURLPart,
	//The argument's visible label, and the control's accessible name.
	description : string,
	//An optional sentence explaining what the argument MEANS, shown through the
	//app's help badge beside the control. A label can name an argument; it
	//cannot teach one, and 'Degrees of separation' next to a bare number
	//spinner still leaves a first-time reader guessing what a step is.
	help? : string,
	default : number | string | boolean,
};

export type ConfigurableFilterConfigurationMap = {
	[filterName : ConfigurableFilterType] : {
		factory : ConfigurableFilterFuncFactory,
		labelName? : string,
		flipOrder? : boolean,
		description : string,
		suppressLabels? : boolean,
		arguments : ConfigurableFilterFuncArgument[],
	}
};

//TODO: this name is confusing, in the state this is just called tab

const _editorTabSchema = z.enum([
	'content',
	'config'
]);

export type EditorTab = z.infer<typeof _editorTabSchema>;

const _editorContentTabSchema = z.enum([
	'content',
	'notes',
	'todo'
]);

//TODO: this name is confusing, in the state this is called editorTab
export type EditorContentTab = z.infer<typeof _editorContentTabSchema>;

export type UserInfo = {
	uid: Uid,
	isAnonymous: boolean,
	photoURL: string,
	displayName: string,
	email: string,
};

export type Author = {
	id: Uid,
	displayName : string,
	photoURL : string,
	updated: Timestamp
};

export type CommentThreadID = string;
export type CommentMessageID = string;

export interface CommentMessage {
	id: CommentMessageID
	author: Uid,
	card: CardID,
	created: Timestamp,
	deleted: boolean,
	message: string,
	thread: CommentThreadID,
	updated: Timestamp
}

export interface ComposedCommentMessage extends CommentMessage {
	expandedAuthor: Author,
	mayEdit: boolean,
}

export interface CommentThread {
	id: CommentThreadID,
	author: Uid,
	card: CardID,
	created: Timestamp,
	deleted: boolean,
	messages: CommentMessageID[],
	parent_message: CommentMessageID,
	resolved: boolean,
	updated: Timestamp,
}

export interface ComposedCommentThread extends CommentThread {
	expandedMessages: ComposedCommentMessage[],
	expandedAuthor: Author,
	mayResolve: boolean,
}

export type CommentMessages = {
	[id : CommentMessageID]: CommentMessage
}

export type CommentThreads = {
	[id : CommentThreadID]: CommentThread
}

// htmlFormatter: if provided, is a function that takes the raw value and returns
// html to set, or '' to use the raw value. For the common case of just a prefix,
// use displayPrefix. Should be combined with noContentEditable otherwise the
// formated HTML will get mixed into the underlying value.
export type CardFieldHTMLFormatter = (input : string) => string;

//Validator takes the proposed stirng and returns an error string or '' if
//no problem. If it is provided and returns a non-empty string, then edits
//to that field will not be allowed to be saved. This is conceptually
//similar to a cardFinisher, which can throw an error if a card doesn't
//validate... but it's on the field level.
export type CardFieldValidator = (input : string | undefined, cardType : CardType, config : CardFieldTypeConfiguration) => string;

// CSSColorString now imported from shared/types.js

export type CardTestFunc = (card : Card) => boolean;

// ImporterType, SuggestionType, CardFlags, and CardFlagsRemovals now imported from shared/types.js

// Card interface now imported from shared/types.js

//Redefining KeysMatching locally as it's used here but now defined in shared/types.ts
type KeysMatching<T, V> = {[K in keyof T]-?: T[K] extends V ? K : never}[keyof T];

export type CardTimestampPropertyName = KeysMatching<Card,Timestamp>;

type OptionalFields<Type> = {
	[Property in keyof Type]+?: Type[Property]
};

export type OptionalFieldsCard = OptionalFields<Card>;

type TimestampToFieldValue<Type> = {
	[Property in keyof Type]: Type[Property] extends Timestamp ? FieldValue | Type[Property] : Type[Property]
};

//Firebase updates allow arrayUnion and arrayRemove sentinels
//TODO: arent' there at least some fields that are deletable (e.g. FieldValue:deleteSentinel)
type ArrayToFieldValueUnion<Type> = {
	[Property in keyof Type]: Type[Property] extends unknown[] ? Type[Property] | FieldValue : Type[Property]
}

type CardUpdateIntermediate = OptionalFields<ArrayToFieldValueUnion<TimestampToFieldValue<Card>>>;

export type FirestoreLeafValue = boolean | string | number | object | FieldValue;

//A partial udpate using possible dottedFieldPath property names that is
//appropriate for being updateDoc(ref, DottedCardUpdate)
export type DottedCardUpdate = {
	//The only actual type the string keys can be are ones that start with
	//'references(_info)?(_inbound)?.' or 'permissions.' and then are either a
	//FieldValue or a boolean or a string. But index types must be the union of
	//all of the possible keys so they're very permissive here
	[dottedPropertyName : string] : FirestoreLeafValue
}

//CardUpdate is a thing htat might be sent to updateDoc(cardRef, update :
//CardUpdate). Note that while there are explicit knonw keeys there are often additional fields, like the
//ones added by applyReferencesDiff, like [references_info.abc123.link] =
//deleteSentinel. This is because updateDoc() expects dottedFieldPath names for sub-objects to partially modify.
export type CardUpdate = CardUpdateIntermediate & DottedCardUpdate;

export type CardLike = Card | CardUpdate;

export interface CardWithOptionalFallbackText extends Card {
	fallbackText?: ReferencesInfoMap,
}

export type Cards = {
	[id : CardID]: Card
}

export type ProcessedCards = {
	[id: CardID]: ProcessedCard
}

// PermissionType now imported from shared/types.js

export interface PermissionInfo {
	displayName : string,
	description : string,
	locked? : boolean,
	legalOnCard? : boolean,
}

export interface UserPermissionsForCards {
	[uid : Uid]: {
		[permissionType in PermissionType]+?: CardID[]
	}
}

export type PermissionInfoCollection = {
	[permissionType in PermissionType]+?: PermissionInfo
}

export interface UserPermissions extends UserPermissionsCore {
	id? : Uid,
	notes? : string,
}

export type UserPermissionsMap = {
	[person: Uid]: UserPermissions
};

const _commitActionType = z.enum([
	'CONSOLE_LOG',
	'EDIT_MESSAGE',
	'ADD_MESSAGE',
	'CREATE_THREAD',
	'CREATE_CHAT'
]);

export type CommitActionType = z.infer<typeof _commitActionType>;



//A part of a URL in a collection description. These pieces are delimited by '/' in the URL.
export type URLPart = string;

//The first part of a ConfigurableFilterName, that determines what type of filter factory to use.
export type ConfigurableFilterType = string;

//The rest of the arguments to a given ConfigurableFilter as URLPart, delimited
//by '/'. The lenght and contents are specific to the ConfigurableFilterType.
export type ConfigurableFilterRest = string;


// SectionID and TagID now imported from shared/types.js

//See also SectionUpdate
export interface Section extends SectionCore {
	start_cards : CardID[],
	order : number,
	title : string,
	subtitle? : string,
	updated : Timestamp,
	id : SectionID | TagID,
	default? : boolean,
}

export type SectionUpdate = OptionalFields<TimestampToFieldValue<Section>>;

export type Tags = {
	[tagName : TagID] : Section
}

type CSSFilterString = string;

export type TagInfo = {
	title : string,
	id : string,
	description? : string,
	previewCard? : CardID,
	suppressLink? : boolean,
	subtle? : boolean,
	iconName? : IconName,
	color? : CSSColorString,
	filter? : CSSFilterString,
	disabled? : boolean,
}

export type TagInfos = {
	[name : string]: TagInfo
}

// Based on the shared Sections type but using our specific Section interface
export type Sections = {
	[sectionName: SectionID]: Section
}

export type Sets = {
	[setName in SetName]+?: CardID[]
}

export type FilterExtras = {
	filterSetMemberships : Filters,
	cards : ProcessedCards,
	//An identity that changes whenever the CONTENT of `cards` changes. On
	//immutable-update paths (main thread) this is simply the cards map
	//itself; the worker's QueryEngine mutates its cards map IN PLACE and
	//serves one stable proxy for its whole life, so it passes its mutation
	//version counter instead. Content-sensitive memos (the union-expansion
	//memo, #769) must key on THIS, never on the cards identity — keying on
	//the frozen worker proxy served stale results for newly-synced cards.
	cardsContentToken : unknown,
	keyCardID : CardID,
	editingCard : ProcessedCard | null,
	userID : Uid,
	randomSalt: string,
	cardSimilarity: CardSimilarityMap,
	editingCardSimilarity: SortExtra | null,
	//The frozen worker-epoch IDF map when one exists (worker modes); null in
	//off mode, where the similar-fallback computes a local map for small
	//corpora instead.
	idfMap: IDFMap | null,
	//Worker only: the engine's incrementally maintained per-card fingerprint
	//map for the similar-cards fallback, so a run does not re-enumerate the
	//corpus. A thunk, so collections that never reach a similar filter never
	//pay for it. Absent on the main thread.
	fingerprints? : (() => {[id : string] : Fingerprint}) | null
};

// CardBooleanMap, FilterMap, and Filters now imported from shared/types.js

export type SerializedDescriptionToCardList = {
	[serializedDescription: string] : CardID[],
}

export interface CollectionConstructorArguments {
	//See FilterExtras.cardsContentToken. Optional: defaults to the cards
	//map identity, which is correct wherever cards are updated immutably.
	cardsContentToken? : unknown;
	cards : ProcessedCards,
	sets : Sets,
	filters : Filters,
	sections : Sections,
	fallbacks? : SerializedDescriptionToCardList,
	startCards? : SerializedDescriptionToCardList,
	userID? : Uid,
	randomSalt? : string,
	keyCardID? : CardID,
	cardsSnapshot? : ProcessedCards,
	filtersSnapshot? : Filters,
	editingCard? : ProcessedCard,
	cardSimilarity? : CardSimilarityMap,
	editingCardSimilarity? : SortExtra,
	//See FilterExtras.idfMap. Threaded through so the similar-cards
	//fingerprint fallback scores with the same frozen map fingerprints use.
	idfMap? : IDFMap,
	//See FilterExtras.fingerprints. Worker only.
	fingerprintsProvider? : (() => {[id : string] : Fingerprint}) | null
}

export type Logger = {
	info(...msg: unknown[]): void;
	error(...msg: unknown[]): void;
	log(...msg: unknown[]): void;
	warn(...msg: unknown[]): void;
}

export interface BadgeMap {
	stars: FilterMap,
	reads: FilterMap,
	todos: FilterMembership,
	readingList: CardBooleanMap,
	selected: FilterMap
}

//TODO: tighten this
export type MaintenanceTaskID = string;
export type MaintenanceTask = {
	id: MaintenanceTaskID,
	timestamp: Timestamp,
	version: number,
};

export interface HTMLElementWithStashedSelectionOffset extends HTMLElement {
	stashedSelectionOffset?: [number, number]
}

export type FindDialogType = typeof FIND_CARD_OPEN | typeof FIND_CARD_TO_LINK | typeof FIND_CARD_TO_PERMISSION | typeof FIND_CARD_TO_REFERENCE | typeof FIND_CARD_TO_CONFIGURE;

export type AppState = {
	location: string,
	page: string,
	pageExtra: string,
	offline: boolean,
	//A QUEUE, not a slot. The old single message plus a single shared module
	//timer meant a second outcome silently destroyed the first AND reset its
	//clock, so two things happening close together showed one of them.
	shortcutSheetOpen: boolean,
	snackbars: SnackbarMessage[],
	//Empty renders the legacy offline/online notice (#758).
	headerPanelOpen: boolean,
	commentsAndInfoPanelOpen: boolean,
	cardsDrawerPanelOpen: boolean,
	cardsDrawerInfoExpanded: boolean,
	configureCollectionDialogOpen: boolean,
	configureCollectionDialogMode: 'compose' | 'source',
	//Bumped every time the composer is asked to open, including while it is
	//already open, so "focus the input again" is observable by the dialog.
	configureCollectionDialogFocusRequest: number,
	//WHICH CLAUSE THE OPENER WANTED, in the sentence's own address: [] for "no
	//opinion", [index] for a condition or a whole group. The card info panel's
	//tap-through sets it so the composer opens on the clause the user just
	//pointed at, rather than opening on nothing and making them find it again.
	//A REQUEST, not a selection: the dialog owns its own selection and honours
	//this only when it addresses a real clause of the draft it is about to show.
	configureCollectionDialogSelection: readonly number[],
	presentationMode: boolean,
	mobileMode: boolean,
	hoverX: number,
	hoverY: number,
	hoverCardId: CardID,
	//the card that was fetched as a singleton, for example in basic-card-view.
	fetchedCard: Card,
	cardBeingFetched: boolean,
	ctrlKeyPressed: boolean,
	//if this is true, then the word cloud in card-drawer will be replaced with
	//the suggest missing concepts, which is EXTREMELY expensive.
	suggestMissingConceptsEnabled: boolean,
}

export type CollectionState = {
	active : CollectionConfiguration,
	//If the dialog to configure the collection is open, this will be set to a
	//thing to configure. This is popped out because changing parts of the
	//active collection can be very expensive, and would make the configure
	//collection dialog feel very unresponsive.
	snapshot : CollectionConfiguration | null,
	//These are the actual values of the filters in current use, reflecting all
	//of the changes. If you want the filter set that goes along with the
	//cardSnapshot (and doesn't update until
	//COMMIT_PENDING_COLLECTION_PODIFICATIONS) then use filtersSnapshot instead.
	filters: Filters,
	//This is a snapshot of filters from the last time
	//COMMIT_PENDING_COLLECTION_MODFICIATIONS was called.
	filtersSnapshot: Filters,
	//requestCard is the identifier specifically requested in the URL. This
	//could be the card's ID, a slug for that card, or a special placeholder
	//like `_`. The fully resolved activeCard is stored in activeCardId.
	requestedCard: CardID,
	//the fully resolved literal ID of the active card (not slug, not special
	//placeholder).
	activeCardID: CardID,
	//The sale for the random sort, which should stay the same within a session (so
	//the sort order doesn't change randomly) but be different across sessions.
	randomSalt: string,
	activeRenderOffset: number,
	//This is the set of cards that are currently selected. Selection state is
	//ephemeral and not persisted.
	selectedCards: FilterMap,
	//It's very expensive to update the collectionWordCloud, so we only update it when this is incremented.
	collectionWordCloudVersion: number,
	//When the corpus worker serves collections ('on' mode), the most recent
	//pushed result for the active collection. Null when the worker isn't
	//serving collections or no result has arrived yet.
	workerActiveCollection: WorkerCollectionResult | null,
	//Same, for the find dialog's query collection.
	workerQueryCollection: WorkerCollectionResult | null,
	//Set when the worker reports the slot's collection run THREW — the
	//collection is failed, not empty, and the drawer says so instead of
	//rendering a confident "0 cards" (#739). Cleared by recovery, by any
	//fresh result for the slot, and by resubscription.
	workerActiveCollectionError: WorkerCollectionError | null,
	workerQueryCollectionError: WorkerCollectionError | null,
	//URL parts the collection parser could not understand, per reporting
	//side (#757). Rendered scoped to the ACTIVE description at read time, so
	//navigation away hides a notice and re-visiting the same bad URL shows
	//it again with no clear/re-report cycle.
	urlDiagnostics: {main : URLDiagnostic[], worker : URLDiagnostic[]},
}

//A worker-reported failure of a served collection's run (#739).
export type WorkerCollectionError = {
	//The serialized description the failure belongs to, so a stale error
	//never sticks to a different collection.
	description : string,
	message : string,
}

//Which worker-served collection slot a pushed result belongs to.
export type WorkerCollectionSlot = 'active' | 'query';

//Compact per-card metadata maintained by the corpus worker and delta-pushed
//to the main thread. Serves synchronous whole-corpus consumers (link titles,
//slug resolution, sort-order adjacency, list skeletons) without holding full
//card objects in UI-thread Redux.
export type CardMeta = {
	id: CardID,
	name: string,
	title: string,
	card_type: CardType,
	section: SectionID,
	tags: TagID[],
	slugs: Slug[],
	published: boolean,
	sort_order: number,
	author: Uid,
	collaborators: Uid[],
	//The worker-computed working-notes display title (title-kernel), frozen
	//to the card's substantive-update time and persisted with the worker's
	//snapshot, for a working-notes card with no authored title. Absent until
	//the worker has computed it; the main thread then computes a fallback.
	displayTitle?: string,
};

export type CardMetas = {[id : CardID]: CardMeta};

//An ordered collection result computed in the corpus worker and pushed to the
//main thread.
export type WorkerCollectionResult = {
	//The serialized description this result answers.
	description: string,
	ids: CardID[],
	labels: string[],
	numCards: number,
	numStartCards: number,
	isFallback: boolean,
	preview: boolean,
	partialMatches: CardBooleanMap,
	//Set ONLY by the main thread's transitional placeholder (the description
	//changed and no matching worker result has arrived yet). The worker never
	//sends it. Placeholder values like isFallback are not authoritative while
	//this is set; see Collection.isTransitional (#762).
	transitional?: boolean,
};

export type CommentsState = {
	messages: CommentMessages,
	threads: CommentThreads,
	messagesLoaded: boolean,
	threadsLoaded: boolean,
}

export type Chats = {
	[id: ChatID]: Chat
};

export type ChatMessages = {
	[id: ChatMessageID]: ChatMessage
};

export type ChatState = {
	currentChat: ChatID,
	messages: ChatMessages,
	chats: Chats,
	chatsLoading : boolean,
	chatMessagesLoading: boolean,
	sending: boolean,
	sendFailure: Error | null,
	composingMessage: string
}

export type TweetMap = {
	[tweetID : string]: TweetInfo
}

export type AuthorsMap = {
	[id : Uid] : Author
}

export type CardFieldMap = {
	[field in CardFieldType]+?: true
}

export type TabConfig = (TabConfigName | TabConfigItem)[];

//We add the live versions that aren't allowed in inputs.
export type TabConfigItem = Omit<TabConfigItemInput, 'icon' | 'collection'> & {
	//collection can be either a string that can be deserialized into a CollectionDescription, or an actual 
	//CollectionDescription. It will be expanded to be a CollectionDescription either way. Each item should have a collection
	//or an href. If it's a string, remember it should start with a setname, e/g. 'everything/working-notes'
	collection?: string | CollectionDescription,
	//Can be either a string naming an ICON constant in src/../shared/icons.js, or an actual Icon template.
	//If provided, will render that instead of the display_name text.
	icon?: IconName | TemplateResult,
}

export interface ExpandedTabConfigItem extends TabConfigItem {
	expandedCollection: CollectionDescription,
	expandedIcon: TemplateResult
}

export type ExpandedTabConfig = ExpandedTabConfigItem[];

//A map of card_id to similarity to that ID.
//Note the map will likely only have a subset of the other cards.
export type CardSimilarityMap = Record<CardID, SortExtra>;

//An IDF map in the shape FingerprintGenerator consumes: idf per term, plus
//the maximum observed idf (the score every unknown term falls back to).
export type IDFMap = {
	idf: {
		[word: string]: number
	},
	maxIDF: number
};

//Worker-computed IDF over the visible corpus, delivered once per epoch (see
//src/worker/idf-index.ts and the `idfMap` protocol message). cardCount is the
//body-card count the map was materialized over; termCount the (df==1-trimmed)
//published vocabulary size.
export type WorkerIDFData = {
	epoch: number,
	cardCount: number,
	termCount: number,
	idf: {
		[word: string]: number
	},
	maxIDF: number
};

export type SuggestionDiffCreateCard = {
	card_type? : CardType,
	title? : string,
	body? : string,
	autoSlug? : AutoSlugConfig
};

//At least one part of diff is required.
export type SuggestionDiff = {
	createCard : SuggestionDiffCreateCard | SuggestionDiffCreateCard[],
	keyCards?: CardDiff,
	supportingCards?: CardDiff
} | {
	createCard? : SuggestionDiffCreateCard | SuggestionDiffCreateCard[],
	keyCards: CardDiff,
	//The diff to apply to each supportingCard.
	supportingCards?: CardDiff
} | {
	createCard? : SuggestionDiffCreateCard | SuggestionDiffCreateCard[],
	keyCards? : CardDiff,
	supportingCards: CardDiff
};

// SuggestionType now imported from shared/types.js

export type Suggestion = {
	type: SuggestionType,
	keyCards: CardID[],
	supportingCards: CardID[],
	//TODO: add contextCards

	//The diff to apply if the action is accepted
	action: SuggestionDiff,
	//An alternate action. Often the mirror of the primary.
	alternateAction?: SuggestionDiff
	//The diff to apply if the action is rejected. Typically an `ack` reference.
	rejection?: SuggestionDiff
};

const _cardFetchTypeSchema = z.enum([
	'published',
	'unpublished',
	'unpublished-editor',
	'unpublished-author',
]);

export type CardFetchType = z.infer<typeof _cardFetchTypeSchema>;

export type CardFetchTypeMap = {[type in CardFetchType]+?: true};

export type CorpusStatus = 'off' | 'loading' | 'live' | 'stale' | 'degraded' | 'fallback' | 'checking' | 'contended' | 'inactive' | 'takeover' | 'unsupported' | 'ownership-error';

export type BulkTagOperationProgress = {
	total: number,
	completed: number,
	tag: TagID,
	adding: boolean,
	description: string,
	serverConfirmed: boolean,
};

export type DataState = {
	cards: Cards,
	authors: AuthorsMap,
	sections: Sections,
	tags: Tags,
	slugIndex: {[slug : Slug] : CardID},
	//A snapshot of cards from last time UPDATE_COLLECTION_SHAPSHOT was called.
	//Keeping a snapshot helps make sure that filtering logic in the current
	//collection doesn't change constantly
	cardsSnapshot: Cards,
	//true while we're loading tweets for the current card
	tweetsLoading: boolean,
	//We only fetch tweets for cards that we have already viewed.
	tweets: TweetMap,
	//The types of card fetch updates that are in flight. These flags are raised
	//when the fetch starts, and lowered when the first result of that fetchtyep
	//is provided (although there might be subsequent of htat type too and that's OK)
	loadingCardFetchTypes: CardFetchTypeMap,
	corpusStatus: CorpusStatus,
	corpusStatusMessage: string,
	//How many cards the corpus worker holds, and the age of the snapshot this
	//session primed from (null when primed from the server). Both were
	//maintained but never rendered; criterion 8 asks for an information-dense
	//status, not a mute dot.
	corpusSize: number,
	corpusSnapshotAgeMs: number | null,
	//Roughly how many cards the finished corpus will hold, when the worker
	//knows (during a cold sweep, from the trust gate's server counts); null
	//otherwise. Lets the status indicator show "12.4k of ~40.2k".
	expectedCorpusSize: number | null,
	//True once the worker announced loadComplete for this connection: the
	//corpus is fully fetched and any non-live time remaining is verification.
	corpusComplete : boolean,
	//Verification-checkpoint progress for the loadComplete→live window: how
	//many of the connection's fixed set of verification checks (trust-gate
	//partition counts, tombstone catch-up, plane health, delta catch-up and
	//re-gate) have completed. The total is fixed per connection and done is
	//monotonic. null when the current connection reports none.
	verifyDone : number | null,
	verifyTotal : number | null,
	//Durable aux-write intents (stars/reads/comments/card creations) queued
	//locally and not yet server-confirmed. Pushed into Redux by the queue's
	//enqueue/dequeue notifications so no selector ever reads localStorage.
	pendingAuxWriteCount: number,
	//These three are flipped to true on the first UPDATE_type entry, primarily
	//as a flag to  selectDataisFullyLoaded.
	//TODO: consider flipping these to be loading (vs loadED) to align with loadingCardFetchTypes.
	sectionsLoaded: boolean,
	tagsLoaded: boolean,
	//Compact per-card metadata delta-pushed by the corpus worker (empty when
	//the worker isn't running). See CardMeta.
	cardMeta: CardMetas,
	//keeps track of whether we committed any pending collections on being fully
	//loaded already. If so, then even if refreshCardSelector gets called again,
	//we won't update the collection again.
	alreadyCommittedModificationsWhenFullyLoaded: boolean,
	cardModificationError: Error | null,
	//This is split into two because modifyCardSuccess might trigger before we
	//receive all of the cards, but need to remember how many we're expecting.
	pendingModifications: boolean,
	pendingModificationCount: number,
	//The IDs the pending modification targets, as a set. Per-card editing
	//affordances (editingStart, the Edit button, the editor scrim) consult
	//this rather than the global boolean, so a save in flight on one card
	//does not block opening an editor on a different card. Empty when no
	//modification is pending.
	pendingModificationCardIDs: {[id : CardID] : true},
	bulkTagOperationProgress: BulkTagOperationProgress | null,
	//A card that we created, but is not yet in the cards collection. This will
	//be cleared as soon as that card is received and added.
	pendingNewCardID: CardID,
	//The card_type of the card denoted by pendingNewCardID
	pendingNewCardType: CardType,
	//Similar to pendingNewCardID, but specifically for a new card that was
	//created that--when it is loaded--we should navigate to. This is either the
	//value of pendingNewCardID, or blank. Note that there's a brief moment
	//where the new card has been received, so pendingNewCardID is cleared, but
	//pendingNewCardIDToNavigateTo is not yet cleared, because the navigation
	//hasn't yet happened.
	pendingNewCardIDToNavigateTo: CardID,
	//a map of cardID -> true for cards that we expect to be deleted imminently,
	//since we just issued a deletion command to the datastore.
	pendingDeletions: CardBooleanMap,
	pendingReorder: boolean,
	//These are cards that we've received but don't want to dispatch yet until
	//updateEnqueuedCards is called. We do this if we expect many cards in
	//multiple batches to all land, so we don't do expensive recalculations once
	//for each batch. See #701.
	enqueuedCards: {
		[field in CardFetchType]+?: Cards
	}
	//When we're doing card similarity based on embedings, we have to reach out
	//to a cloud function. This is where we store that information.
	cardSimilarity: CardSimilarityMap
	//The worker-computed IDF map for the visible corpus, delivered once per
	//epoch (frozen per session; see docs/visible-corpus-idf-design.md). Null
	//until the worker's initial build publishes, and in off mode (where the
	//local small-corpus computation runs instead).
	workerIDF: WorkerIDFData | null
}

export type EditorState = {
	editing: boolean,
	//If true, then the editor shows up as a single collapsed line, saving
	//vertical space for small screens.
	editorMinimized: boolean,
	//this is a map of field name to true if it was updated last from content
	//editable, or false or missing if it wasn't.
	updatedFromContentEditable: CardFieldMap,
	card: Card | null,
	//A direct reference to the card, as it was when editing started, in the
	//cards array. Useful for detecting when the underlying card has changed.
	underlyingCardSnapshot: Card | null,
	//The very original card snapshot from when editing started. This allows us
	//to figure out what edits have been merged in from other users while we're
	//open for editing.
	originalUnderlyingCardSnapshot: Card | null,
	//This number should increment every time EDITING_EXTRACT_LINKS fires. The
	//selector for selectEditingNormalizedCard will return the same result until this changes.
	cardExtractionVersion: number,
	substantive: boolean,
	selectedTab: EditorTab,
	selectedEditorTab: EditorContentTab,
	pendingSlug: Slug,
	pendingReferenceType: ReferenceType,
	imagePropertiesDialogOpen: boolean,
	imagePropertiesDialogIndex: number,
	imageBrowserDialogOpen: boolean,
	//Undefined communicates 'add to end'
	imageBrowserDialogIndex?: number,
	//The same as data.cardSimilarity, but for the editing card. If undefined,
	//then it's not up ot date for the current card.
	editingCardSimilarity?: SortExtra,
	//The content version of the outstanding editing-card similarity request
	//(see editingCardVersion in actions/similarity.ts), or 0 when no request
	//is outstanding. Non-zero means editingCardSimilarity is known to lag the
	//draft the user typed, so similarity-derived UI should render with the
	//stale dim until the matching EDITING_UPDATE_SIMILAR_CARDS lands. Versions
	//follow the retry coordinator's last-request-wins discipline: a result
	//stamped with any other version belongs to a cancelled chain and must be
	//dropped, never un-dimming a newer pending request.
	similarityPendingVersion: number,
	//The committed draft of a single-card save that the durable executor has
	//accepted but the server has not yet confirmed. Set by EDITING_FINISH with
	//pendingSave, cleared by MODIFY_CARD_SUCCESS / MODIFY_CARD_FAILURE (and by
	//any other editor start/finish). While set, the card face renders this
	//optimistically instead of the stale state.data.cards copy, with a small
	//unconfirmed indicator; on failure the existing save-indicator surfaces
	//(Retry/Stop, alerts) take over and the face reverts to server truth.
	//The committed-but-unconfirmed draft of each single-card save in flight,
	//by card id: the optimistic face the card view shows until the save
	//settles. Per card, not one slot (see reducers/editor.ts EDITING_FINISH).
	pendingSaves: {[id : CardID] : Card}
}

export type FindState = {
	open: boolean,
	//Progress of the worker's background search-recall index build. null until
	//the first progress report of a session; ready flips true when complete.
	searchRecall: {built : number, total : number, ready : boolean} | null,
	//query is the query as input by the user, as quick as we can update state.
	query: string,
	//activeQuery is the query that goes into the processing pipeline. We only
	//update this every so often as query is updated, because it is expensive
	//and drives expensive template updating, introducing lag.
	activeQuery: string,
	//WHETHER activeQuery IS TEXT THE APP SEEDED rather than a query somebody
	//typed. True only while the dialog is still showing the text Ctrl-L took
	//from the editor's selection; typed operators (`tag:internal`, `sort:stars`)
	//are read out of that text only when this is false. It describes activeQuery
	//specifically, so it is cleared in the same action that promotes an edited
	//query — never earlier, or the seeded text would spend a debounce interval
	//being read as grammar it is not.
	queryIsLiteral: boolean,
	renderOffset: number,
	//For when the user is looking to link specific highlighted text to that card
	linking: boolean,
	//For when the user is looking to add permissions to a given card
	permissions: boolean,
	//For when the user wants to add a specific type of reference from the
	//editing card to this one
	referencing: boolean,
	//If true, sort by recent. Otherwise, sort by query match.
	sortByRecent: boolean,
	//If true (and the user may use AI), the query's text selects cards similar
	//in MEANING (similar-to-query, #685) instead of cards containing its words.
	//Resets with the dialog, like sortByRecent.
	semanticSearch: boolean,
	//The sticky extra filter expression (#745): ANDed onto every GENERIC
	//search. Deliberately the ONLY find state that survives dialog
	//open/close — the resets in FIND_DIALOG_OPEN/CLOSE are intentional for
	//everything else. Mirrored from localStorage (sticky-search-filters.ts)
	//so it reacts in the same render when toggled.
	stickyFiltersEnabled: boolean,
	stickyFiltersExpression: string,
	//Can be a single cardType, or a union filter.
	cardTypeFilter: string,
	//if true, the filter shouldn't be able to be changed
	cardTypeFilterLocked: boolean,
	//For when the collection composer wants the card a card-valued filter names.
	configuring: boolean,
	//WHICH key-card control asked. Several can be on screen at once, so the
	//answer is addressed rather than broadcast. Deliberately NOT cleared by
	//FIND_DIALOG_CLOSE: find-dialog closes itself BEFORE it reports the pick,
	//exactly as the linking and permission modes do.
	configureRequestID: string,
	//The card that mode picked, '' until it does. Read once by the control
	//whose requestID matches, which then forgets its own id so a later render
	//cannot apply the same answer twice.
	configuredCardID: CardID,
}

export type MaintenanceTaskMap = {
	[id : MaintenanceTaskID]: MaintenanceTask
}

export type MaintenanceState = {
	executedTasks: MaintenanceTaskMap,
	taskActive: boolean,
}

//Null signals 'no change'.
export type BooleanDiffValue = boolean | null;

export type MultiEditState = {
	open: boolean,
	targetIDs: CardID[] | null,
	accountUid: Uid | null,
	referencesDiff: ReferencesEntriesDiff,
	addTags: TagID[],
	removeTags: TagID[],
	addTODOEnablements: AutoTODOType[]
	addTODODisablements: AutoTODOType[],
	published: BooleanDiffValue
};


const _aiDialogType = z.enum([
	'summary',
	'title',
	'concepts'
]);

export type AIDialogType = z.infer<typeof _aiDialogType>;

export type AIState = {
	open: boolean;
	active: boolean;
	kind : AIDialogType;
	selectedIndex: number;
	result: string[];
	error: string;
	model: AIModelName;
	//All cards that it was told to operate on
	allCards: CardID[];
	//The actual cards the prompt includes
	filteredCards: CardID[];
};

export type BulkImportDialogMode = 'import' | 'export';

export type BulkImportState = {
	//Invalidates async UI work when the dialog, draft, operation or account changes.
	session: number,
	accountUid: string | null,
	open: boolean,
	mode: BulkImportDialogMode,
	//Whether or not the import is running
	pending: boolean,
	//The last failure, rendered IN the dialog (#758): the reducer used to
	//alert() it — a blocking OS modal fired from inside a reducer, which
	//could name no cards and could not be styled or dismissed gracefully.
	//Empty when the last operation did not fail.
	error: string,
	//Live progress of a running import (#758): the two phases the code has
	//always had but never named. committed counts write acknowledgements
	//from the durable queue; arrived counts cards echoed back into THIS
	//tab (the one-per-second trickle, which is arrival and not
	//misbehavior). Null when no import is running.
	progress: BulkImportProgress | null,
	//The report of an import that finished with something to say: queued
	//and discarded counts with the affected bodies. The dialog STAYS OPEN
	//to show it (clean success closes as before); cleared when the dialog
	//closes or the next attempt starts. Null otherwise.
	outcome: BulkImportOutcome | null,
	bodies: string[],
	//If provided, will use this order, not the implicit order of the collection.
	overrideCardOrder: CardID[] | null,
	importer: ImporterType | '',
	importerVersion: number
};

export type BulkImportProgress = {
	total : number,
	committed : number,
	arrived : number,
};

//The three-valued truth of AuxWriteOutcome, aggregated for the user (#758).
//Only discarded is bad news; queued is calm ("saved, will finish when the
//connection recovers — nothing is lost"), and unarrived is committed-but-
//late ("safe on the server, just not in this tab yet").
export type BulkImportOutcome = {
	createdCount : number,
	queuedCount : number,
	discardedCount : number,
	unarrivedCount : number,
	//Body snippets for the affected cards (imports have no titles).
	queuedBodies : string[],
	discardedBodies : string[],
};

export type PermissionsState = {
	permissions: UserPermissionsMap,
	pendingUid : Uid,
	pendingPermissionType: PermissionType
}

//A request parked in the store while an in-app dialog satisfies it. The
//RESOLVER lives in src/modal.ts, not here. Everything in a request must survive
//a JSON round trip: a function in the store cannot be inspected by a devtool and
//would throw DataCloneError if MODAL_OPEN ever joined FORWARDED_ACTION_TYPES and
//got structured-cloned to the corpus worker. (No test enforces this today. An
//earlier draft cited test/reactive-state as if it did; that test asserts
//@state() decorators via the TypeScript AST and is unrelated.)
//The three-valued truth of AuxWriteOutcome (#758), plus the two states that are
//not writes at all. Selects tone and aria routing; deliberately NOT free-form.
//A failure that is NOT transient: the durability promise broke, and the user
//needs to know it is still broken. Distinct from a snackbar, which is for things
//that are true and then over.
export type PersistentErrorID = string;

export type PersistentError = {
	id : PersistentErrorID,
	//§2.4 parts 1+2, in the user's vocabulary. NEVER String(err).
	what : string,
	//§2.4 part 3, when anything is true to say.
	reassurance? : string,
	//A serializable id, resolved to a thunk by the component. Never a function.
	action? : {label : string, actionID : string},
	//Collapses repeats of the same failure instead of stacking them.
	dedupeKey? : string,
};

export type ErrorsState = {
	errors : PersistentError[],
};

export type SnackbarKind = 'committed' | 'queued' | 'discarded' | 'refused' | 'info';

export type SnackbarID = string;

export type SnackbarMessage = {
	id : SnackbarID,
	message : string,
	kind : SnackbarKind,
	//0 means "until dismissed". #758 asks directly where an outcome lives once
	//the dialog that produced it has closed; a sticky message is the answer for
	//the one kind that means data did not survive.
	durationMs : number,
	//At most one. A SERIALIZABLE id, never a function — same rule as the modal
	//seam's request, for the same reasons.
	action? : {label : string, actionID : string},
	//Progressive disclosure of which cards, per #758's "how much card identity
	//to show". Same <details> idiom progress-panel already uses.
	detailSummary? : string,
	detailLines? : string[],
	//A repeat of the same outcome refreshes the existing message in place
	//instead of stacking a second copy. 'connectivity', `tag-op-${tag}`, ...
	dedupeKey? : string,
};

export type SnackbarOutcome = 'dismissed' | 'action';

export type ShowSnackbarOptions = {
	kind? : SnackbarKind,
	durationMs? : number,
	action? : {label : string, actionID : string},
	detailSummary? : string,
	detailLines? : string[],
	dedupeKey? : string,
};

export type ModalRequestID = string;

export type ModalInputField = {
	//Title Case, per HOUSE-STYLE §2.1 — it names a field.
	label : string,
	value? : string,
	hint? : string,
	multiline? : boolean,
	//A NAME, not a function: the request is parked in the store and everything
	//in it must survive a JSON round trip. Resolved through modal-validators.ts
	//by both the fallback and the dialog, so they cannot drift.
	validator? : ModalValidatorName,
	//Index of an earlier field whose answer seeds this one. This is how the
	//chained tag base-name/display-name pair is expressed without a closure.
	defaultFromField? : number,
};

export type DestructiveConfirmRequest = {
	//Title Case: it names the dialog.
	title : string,
	//§2.4 parts 1+2: what is lost, in the user's vocabulary.
	what : string,
	//§2.4 part 3: what survives, when anything does.
	survives? : string,
	//Sentence case. Repeated on the action button, so it reads 'Delete card'
	//rather than 'OK'.
	verb : string,
	//Optional specifics — the tags a fork would drop, the cards an operation
	//would leave unchanged.
	detail? : string[],
};

export type InputRequest = {
	title : string,
	fields : ModalInputField[],
	verb : string,
};

export type ModalRequest =
	(DestructiveConfirmRequest & {kind : 'destructive-confirm', id : ModalRequestID})
	| (InputRequest & {kind : 'input', id : ModalRequestID});

export type ModalResult = {
	confirmed? : boolean,
	values? : string[],
};

export type ModalState = {
	//A STACK, not a slot. #708: in-app dialogs do not block, so more than one
	//request can legitimately be outstanding. The last entry is the live one.
	requests : ModalRequest[],
};

export type PromptState = {
	composeOpen: boolean,
	content: string,
	message: string,
	action: CommitActionType,
	//Depends on what the action is. For EDIT_MESSAGE, for example, is a message ID.
	associatedId: CommentMessageID | CommentThreadID,
}

export type SuggestionsState = {
	open: boolean,
	//Note: this does not say LLMs will be used, just that if OPEN_AI_ENABLED
	//and the user has permission suggestors will be told to use them.
	useLLMs: boolean,
	//Whether the thresholds for suggesting something should be lowered to suggest more thigs.
	aggressive: boolean,
	selectedIndex: number,
	//Whether a suggestion is being applied.
	pending: boolean,
	loadingForCard: {
		[card: CardID] : true
	},
	suggestionsForCard : {
		[card : CardID] : Suggestion[]
	}
}

export type UserState = {
	user : UserInfo | null,
	//pending is true whenever we are expecting either a SIGNIN_SUCCESS or
	//SIGNOUT_SUCCESS. That's true both when the page loads before we get the
	//initial auth state (which is why it defaults to true), and also when the
	//user has proactively hit the signIn or signOut buttons.
	pending: boolean,
	error: Error | null,
	//userPermissions is the object that tells us what we're allowed to do. The
	//security rules will actually enforce this; this is mainly just to not have
	//affordances in the client UI if they won't work. See BASE_PERMISSIONS
	//documentation for what the legal values are.
	userPermissions: UserPermissions,
	stars : FilterMap,
	reads: FilterMap,
	readingList: CardID[],
	//This is the reading list that we use for the purposes of the live set. We
	//only update it when UPDATE_COLLECTION_SHAPSHOT is called, for
	//similar reasons that we use filters/pendingFiltesr for sets. That is,
	//reading-list is liable to change while the user is viewing that set, due
	//to their own actions, and it would be weird if the cards would disappear
	//when they hit that button.
	readingListSnapshot: CardID[],
	//These two are analoges to cardsLoaded et al in data. They're set to true
	//after UPDATE_STARS or _READS has been called at least once.  Primarily for
	//selectDataIsFullyLoaded purposes.
	starsLoaded: boolean,
	readsLoaded: boolean,
	readingListLoaded: boolean,
	userPermissionsLoaded: boolean,
	autoMarkReadPending: boolean,
}

export type State = {
	ai?: AIState,
	app: AppState,
	bulkImport? : BulkImportState,
	data: DataState,
	find? : FindState,
	editor? : EditorState,
	collection? : CollectionState,
	prompt? : PromptState,
	comments? : CommentsState,
	chat? : ChatState,
	maintenance? : MaintenanceState,
	//Eagerly registered in store.ts, not lazily by a component: the async seam
	//in modal.ts is called from ACTIONS, which can run long before any dialog
	//component has been imported.
	modal : ModalState,
	//Eager, like modal: reportPersistentError is reachable from actions long
	//before any component that renders it has been imported.
	errors : ErrorsState,
	multiedit? : MultiEditState,
	permissions? : PermissionsState,
	suggestions? :SuggestionsState,
	user? : UserState
}

//The following are convenience functions for when you have a given enum that
//will be used in a generic string context and want type-checking to verify it
//is part of the enum.
export const cardType = (input : CardType) => cardTypeSchema.parse(input);
export const referenceType = (input : ReferenceType) => referenceTypeSchema.parse(input);
export const cardFieldType = (input : CardFieldType) => cardFieldTypeSchema.parse(input);
export const editorTab = (input : EditorTab) => _editorTabSchema.parse(input);
export const editorContentTab = (input : EditorContentTab) => _editorContentTabSchema.parse(input);
