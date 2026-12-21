import {
	slugLegal
} from './database.js';

import {
	confirmDestructive
} from '../modal.js';

import {bulkImportSessionIsCurrent} from '../bulk-import-session.js';
import {EDIT_DRAFT_CHANGED_EVENT} from '../edit-draft-confirmation.js';

import {
	blockedError,
	SAVE_VERB,
	CREATE_VERB,
	DELETE_VERB,
	IMPORT_VERB,
	REORDER_VERB,
	LABEL_VERB
} from '../sync-copy.js';

import {
	TypedObject
} from '../../shared/typed_object.js';

import {
	db,
	deepEqualIgnoringTimestamps,
	serverTimestampSentinel,
	isServerTimestampSentinel,
	arrayUnionSentinel,
	arrayRemoveSentinel
} from '../firebase.js';

import {
	AuxWriteIntent,
	AuxWriteOutcome,
	makeAuxWriteIntent,
	onAuxWriteDiscarded,
	persistDurableAuxWrite,
	readPendingAuxWrites,
	registerAuxWriteExecutor,
	runDurableAuxWrite,
	runDurableAuxWrites
} from '../aux-write-queue.js';

import {
	doc,
	getDoc,
	getDocFromServer,
	getDocs,
	query,
	where,
	orderBy,
	collection,
	arrayUnion,
	arrayRemove,
	deleteField,
	serverTimestamp,
	Timestamp,
	DocumentReference
} from 'firebase/firestore';

import {
	navigateToCardInCurrentCollection,
	navigateToCollection,
	navigateToNextCard,
	showSnackbar,
	reportPersistentError
} from './app.js';

import {
	closeMultiEditDialog,
	openMultiEditDialog,
} from './multiedit.js';

import {
	editingFinish,
	slugAdded,
	tagAdded
} from './editor.js';

import {
	newID,
	idWasVended,
	normalizeSlug,
	createSlugFromArbitraryString,
	stripEphemeralCardFields,
} from '../util.js';

import {
	admitCardImages,
	cardImageMayAdvance
} from '../../shared/card-revision.js';

import {
	corpusWorkerOwnsCardIngestion,
	corpusWorkerServesCollections,
} from '../corpus-mode.js';

import { corpusWorkerRefreshActiveCollection } from '../corpus-bridge.js';

import {
	perfEnabled
} from '../perf.js';

import {
	ensureAuthor
} from './comments.js';

import {
	clearSelectedCards,
	doSelectCards,
	refreshCardSelector,
	updateCollectionSnapshot,
} from './collection.js';

import {
	selectActiveSectionId,
	selectUid,
	selectUser,
	selectUserIsAdmin,
	selectSections,
	selectFilters,
	selectCards,
	selectDataIsFullyLoaded,
	selectCardIDsUserMayEdit,
	selectLastSectionID,
	getUserMayEditSection,
	selectUserMayCreateCard,
	selectPendingNewCardIDToNavigateTo,
	selectIsEditing,
	selectActiveCardID,
	getReasonUserMayNotDeleteCard,
	selectPendingDeletions,
	selectCardModificationPending,
	getCardById,
	selectMultiEditDialogOpen,
	selectSortOrderForGlobalAppend,
	getSortOrderImmediatelyAdjacentToCard,
	selectUserMayReorderActiveCollection,
	selectActiveCollectionDescription,
	selectRawCards,
	getUserMayEditTag,
	selectEditingCard,
	selectEnqueuedCards,
	selectPendingModificationCount,
	selectPendingModificationCardIDs,
	selectPageExtra,
	selectUserMayViewUnpublished,
	selectCorpusStatus,
} from '../selectors.js';

import {
	inspectSavedOperation
} from '../durable-operation-recovery.js';

import {
	INVERSE_FILTER_NAMES,
	SET_NAMES,
	SORT_URL_KEYWORD,
	CONFIGURABLE_FILTER_URL_PARTS,
	collectionDescription,
	SELECTED_FILTER_NAME,
} from '../filters.js';

import {
	PERMISSION_EDIT_CARD
} from '../permissions.js';

import {
	CARD_TYPE_CONFIGURATION,
	DEFAULT_CARD_TYPE,
	KEY_CARD_ID_PLACEHOLDER,
	editableFieldsForCardType,
	sortOrderIsDangerous,
	isNewCardIDPlaceholder,
	DEFAULT_SORT_ORDER_INCREMENT,
	COLORS
} from '../../shared/card_fields.js';

import {
	CARDS_COLLECTION,
	CARD_UPDATES_COLLECTION,
	SECTION_UPDATES_COLLECTION,
	SECTIONS_COLLECTION,
	TAGS_COLLECTION,
	TAG_UPDATES_COLLECTION,
	TOMBSTONES_COLLECTION,
	TWEETS_COLLECTION,
	USERS_COLLECTION,
	CARD_CREATION_RECEIPTS_COLLECTION,
} from '../../shared/collection-constants.js';

import {
	EMPTY_CARD_ID
} from '../card_fields.js';

import {
	nlpStorageFieldsForCard,
	nlpSourceFingerprintForCard
} from '../../shared/nlp.js';

import {
	cardDiffHasChanges,
	validateCardDiff,
	applyCardDiff,
	applyCardFirebaseUpdate,
	inboundLinksUpdates,
	generateFinalCardDiff,
	generateCardDiff,
	cardFromDiff,
} from '../card_diff.js';

import {
	DEFAULT_IMAGE
} from '../images.js';

import {
	overwrittenCardFields,
	overwriteConflictMessage,
	replacedFieldsOf,
	OVERWRITE_CONFLICT_PREFIX
} from '../durable-overwrite-guard.js';

import {
	CARD_TYPE_EDITING_FINISHERS
} from '../card_finishers.js';

import {
	references,
} from '../references.js';

import {
	AppThunkDispatch,
	ThunkSomeAction,
	store
} from '../store.js';

import {
	MultiBatch,
	MultiBatchCommitError
} from '../multi_batch.js';

import {
	toWire,
	fromWire
} from '../worker/wire-format.js';

import {
	recoveryIDsForGroupOutcomes,
	rollbackCardsStillOptimistic
} from '../edit-recovery.js';

import {
	commitFanoutThenMarker
} from '../durable-fanout.js';

import {
	State,
	CardDiff,
	Card,
	Cards,
	CardID,
	CardUpdate,
	CardType,
	UserInfo,
	SectionID,
	Slug,
	TagID,
	Sections,
	AuthorsMap,
	Tags,
	CreateCardOpts,
	TweetMap,
	CardFetchType,
	CardFlags,
	CardFilterBits,
	FilterMaps,
	FirestoreLeafValue,
} from '../types.js';

import {cardFilterDomainMatches} from '../card-filter-domain.js';

import {
	COMMITTED_PENDING_FILTERS_WHEN_FULLY_LOADED,
	EXPECTED_NEW_CARD_FAILED,
	EDITING_FINISH,
	EXPECT_CARD_DELETIONS,
	EXPECT_NEW_CARD,
	EXPECT_FETCHED_CARDS,
	MODIFY_CARD,
	MODIFY_CARD_FAILURE,
	MODIFY_CARD_SUCCESS,
	BULK_TAG_OPERATION_PROGRESS,
	NAVIGATED_TO_NEW_CARD,
	REMOVE_CARDS,
	REORDER_STATUS,
	SET_PENDING_SLUG,
	SomeAction,
	TWEETS_LOADING,
	UPDATE_AUTHORS,
	UPDATE_CARDS,
	UPDATE_SECTIONS,
	UPDATE_TAGS,
	UPDATE_TWEETS,
	ENQUEUE_CARD_UPDATES,
	BULK_IMPORT_PENDING,
	BULK_IMPORT_FAILURE,
	BULK_IMPORT_PROGRESS,
	BULK_IMPORT_OUTCOME,
	BULK_IMPORT_SUCCESS,
	CLEAR_ENQUEUED_CARD_UPDATES,
	ECHO_LOCAL_CARD_MODIFICATIONS,
	RECONCILE_CARDS_AFTER_FAILED_COMMIT
} from '../actions.js';

//map of cardID => promiseResolver that's waiting
const waitingForCards : {[id : CardID]: ((card : Card) => void)[]} = {};

const waitingForCardToExistStoreUpdated = () => {
	let itemDeleted = false;
	for (const cardID of Object.keys(waitingForCards)) {
		const card = getCardById(store.getState() as State, cardID);
		if (!card) continue;
		for (const promiseResolver of waitingForCards[cardID]) {
			promiseResolver(card);
		}
		delete waitingForCards[cardID];
		itemDeleted = true;
	}
	if (itemDeleted && Object.keys(waitingForCards).length == 0) {
		if (unsubscribeFromStore) unsubscribeFromStore();
		unsubscribeFromStore = null;
	}
};


let unsubscribeFromStore : (() => void) | null = null;

//A card that commits but never arrives — a listener that dropped it, a corpus
//that never reaches live — used to leave every caller awaiting forever: the
//bulk-import dialog stayed scrimmed on the HAPPY path, and the auto-slug step
//silently never ran. Bounded, and it rejects rather than resolving with
//nothing, so callers take their existing failure paths.
const WAIT_FOR_CARD_TIMEOUT_MS = 60 * 1000;

//How long a bulk import will hold its (scrimmed, inert, cancel-less) dialog
//waiting for the cards it just created to sync back. Deliberately far below
//WAIT_FOR_CARD_TIMEOUT_MS: this is a budget for how long the user stares at a
//frozen modal, not for how long a card may legitimately take to arrive. See
//the call site in bulkCreateWorkingNotes.
const BULK_IMPORT_ARRIVAL_TIMEOUT_MS = 15 * 1000;

//Drops one waiter and releases the shared store subscription once nothing is
//waiting on anything. Symmetric with waitingForCardToExistStoreUpdated, which
//does the same when a card actually arrives.
const retireWaiter = (cardID : CardID, resolver : (card : Card) => void) => {
	const waiters = waitingForCards[cardID];
	if (!waiters) return;
	const index = waiters.indexOf(resolver);
	if (index >= 0) waiters.splice(index, 1);
	if (waiters.length === 0) delete waitingForCards[cardID];
	if (Object.keys(waitingForCards).length === 0 && unsubscribeFromStore) {
		unsubscribeFromStore();
		unsubscribeFromStore = null;
	}
};

//returns a promise that will be resolved when a card with that ID exists, returning the card.
export const waitForCardToExist = (cardID : CardID, timeoutMs = WAIT_FOR_CARD_TIMEOUT_MS) => {
	const card = getCardById(store.getState() as State, cardID);
	if (card) return Promise.resolve(card);
	if (!waitingForCards[cardID]) waitingForCards[cardID] = [];
	if (!unsubscribeFromStore) unsubscribeFromStore = store.subscribe(waitingForCardToExistStoreUpdated);
	return new Promise<Card>((resolve, reject) => {
		const resolver = (resolvedCard : Card) => {
			clearTimeout(timer);
			resolve(resolvedCard);
		};
		const timer = setTimeout(() => {
			//RETIRE the resolver rather than leaving it parked. An earlier
			//revision left it in place ("if the card does show up later the list
			//is cleaned up as usual"), which was cheap when at most one id could
			//be stranded per import. A bulk import now starts one waiter per
			//card, so a sync problem could strand a hundred — and
			//waitingForCards is scanned by a store subscription that then runs on
			//EVERY dispatch for the life of the tab. Nobody is waiting on this
			//promise any more; keeping its resolver only buys a subscriber that
			//never goes away.
			retireWaiter(cardID, resolver);
			reject(new Error(`Card ${cardID} was written but has not arrived after ${Math.round(timeoutMs / 1000)}s. It may still appear once card sync catches up.`));
		}, timeoutMs);
		waitingForCards[cardID].push(resolver);
	});
};

//When a new tag is created, it is randomly assigned one of these values.
const TAG_COLORS = Object.values(COLORS);

export const modifyCard = (card : Card, update : CardDiff, substantive = false) => {
	return modifyCardsWithDurableMultiEdit([card], update, substantive, 'single');
};

export const modifyCards = (cards : Card[], update : CardDiff, substantive = false, failOnError = false) => {
	const updates = Object.fromEntries(cards.map(card => [card.id, update]));
	return modifyCardsIndividually(cards, updates, substantive, failOnError);
};

// Large label sweeps are the common multi-edit case and need stronger
// guarantees than a best-effort collection of independent Firestore batches.
// Persist the immutable intent locally before the first write, then commit
// small, idempotent chunks. A reload or ownership transfer on this browser can
// safely retry any chunk whose acknowledgement was lost.
const BULK_TAG_OPERATION_STORAGE_KEY = 'card-web-pending-bulk-tag-operation-v1';
const DURABLE_MULTI_EDIT_STORAGE_KEY = 'card-web-pending-multi-edit-v1';

//An in-memory request may have paused while its durable intent remains. UI
//entry points use this in addition to Redux's active-request flag so a user
//cannot begin a second edit that the serialized mutation runner cannot yet
//accept. Treat unreadable storage as pending: the recovery UI must resolve it
//explicitly rather than risking an overlapping edit.
export const durableCardMutationPending = () : boolean => {
	//The `typeof localStorage` probe itself THROWS when storage is blocked by
	//policy (not merely absent), so it must live inside the try — otherwise it
	//propagated out of here into card-view.stateChanged on every render.
	try {
		if (typeof localStorage === 'undefined') return false;
		return Boolean(
			localStorage.getItem(BULK_TAG_OPERATION_STORAGE_KEY) ||
			localStorage.getItem(DURABLE_MULTI_EDIT_STORAGE_KEY)
		);
	} catch {
		//Storage is BLOCKED (enterprise policy, "block all cookies", some
		//private modes) — not "an operation is pending". Returning true here
		//fails closed in the worst possible way: editingStart refuses, every
		//Edit button is disabled with a tooltip pointing at a save indicator
		//that never renders (card-web-app catches the same throw and leaves the
		//pill idle), and reload cannot help, so the app is permanently
		//read-only with no explanation. There is also nothing to protect: if we
		//cannot READ the durable record we never wrote one either, because
		//persisting it uses the same storage. Fail open and let the save path's
		//own eligibility checks do their job.
		return false;
	}
};

//--- Creations the server has not answered yet ------------------------------
//createCard echoes the new card and opens its editor as soon as the create
//intent is persisted (intent first), so a save on that card can start before
//its creation has committed. The save's authoritative reread would then find
//no document and classify the card as DELETED — skipping the edit and telling
//the user the card no longer exists, for a card created two seconds ago.
//Each in-flight creation is recorded here until its commit is answered (the
//executor settles it right after the commit, before its own reread, so the
//executor cannot wait on itself); any outcome settles it as a fallback.
//authoritativeCardsAfterFailedCommit waits on these before reading.
type PendingCardCreate = {settled : Promise<void>, settle : () => void};
const pendingCardCreates : Map<CardID, PendingCardCreate> = new Map();

const trackPendingCardCreate = (cardID : CardID) : (() => void) => {
	let resolve = () => { /* replaced below */ };
	const settled = new Promise<void>(r => { resolve = r; });
	const entry : PendingCardCreate = {
		settled,
		settle: () => {
			if (pendingCardCreates.get(cardID) === entry) pendingCardCreates.delete(cardID);
			resolve();
		},
	};
	pendingCardCreates.set(cardID, entry);
	return entry.settle;
};

const settlePendingCardCreate = (cardID : CardID) : void => {
	pendingCardCreates.get(cardID)?.settle();
};

//For tests and the readiness UI: whether a creation is still unanswered.
export const cardCreatePendingForCard = (cardID : CardID) : boolean => pendingCardCreates.has(cardID);

//A card the server does not hold but whose creation is still queued for
//replay (offline, or a commit that outlived its attempt window) is not
//deleted: it is not there YET. Consulted only for absent cards, so the
//storage read is off every ordinary path.
const queuedCardCreateIDs = () : Set<CardID> => {
	try {
		return new Set(readPendingAuxWrites().filter(intent => intent.kind === 'card-create').map(intent => intent.cardID));
	} catch {
		return new Set();
	}
};

//Copy for a save that reached a card whose creation is still queued: not a
//load failure and not a deletion. The record pauses and resumes when the
//creation commits (the card-create executor resumes it).
const CARD_STILL_BEING_CREATED = 'That card is still being created. The edit will be saved once it exists.';

//Parsed-targetIDs cache for durableCardMutationPendingForCard, keyed by the
//raw stored string. card-view consults the per-card check on every
//stateChanged, and a multi-edit record can carry tens of thousands of IDs —
//reparsing it per dispatch would be real work, while a string compare is not.
//ids === null records "unreadable", which fails closed below.
//
//Operations are immutable per id (targetIDs never change after the
//write-ahead record is persisted; only progress fields like nextIndex do),
//so a record whose head still carries the same operation id and whose
//length is unchanged-or-similar can reuse the parsed target set without a
//full JSON.parse. Without that, every per-chunk progress persist (4,000
//chunks for a 60k-card run) forced a ~7ms reparse on the next dispatch.
const durableTargetsCache : {[storageKey : string] : {raw : string, opID : string | null, ids : Set<CardID> | null}} = {};

const OP_ID_HEAD_PROBE = /"id":"([^"]{1,128})"/;

const durableTargetIDsFor = (storageKey : string, read : () => {id : string, targetIDs : CardID[]} | null) : Set<CardID> | null | undefined => {
	const raw = localStorage.getItem(storageKey);
	if (!raw) {
		//Do not retain a completed operation's (potentially ~MB) raw string
		//and target set forever.
		delete durableTargetsCache[storageKey];
		return undefined;
	}
	const cached = durableTargetsCache[storageKey];
	if (cached && cached.raw === raw) return cached.ids;
	if (cached && cached.ids && cached.opID) {
		//Same operation id in the head → same immutable targetIDs. Only
		//reuse a VALID cached parse: a previously-unreadable record must be
		//re-examined, and a same-id-but-corrupted rewrite is not a real
		//shape (records are written atomically via JSON.stringify).
		const headMatch = OP_ID_HEAD_PROBE.exec(raw.slice(0, 256));
		if (headMatch && headMatch[1] === cached.opID) {
			durableTargetsCache[storageKey] = {raw, opID: cached.opID, ids: cached.ids};
			return cached.ids;
		}
	}
	let ids : Set<CardID> | null = null;
	let opID : string | null = null;
	try {
		const operation = read();
		ids = operation ? new Set(operation.targetIDs) : null;
		opID = operation ? operation.id : null;
	} catch {
		//Corrupt record: remember that it is unreadable so we don't reparse
		//it every call, and fail closed at the caller.
		ids = null;
	}
	durableTargetsCache[storageKey] = {raw, opID, ids};
	return ids;
};

//Per-card refinement of durableCardMutationPending (#763): a durable
//operation blocks editing only for the cards it actually targets, so a
//single-card save's server round trip does not freeze editor sessions on
//every other card. Failure semantics deliberately match the global check:
//BLOCKED storage fails open (nothing durable could have been written through
//the same storage), while an UNREADABLE record fails closed for every card
//(the recovery UI must resolve it explicitly before any edit overlaps it).
//The cards of a single save that has released its editor and is waiting
//for the running save to settle. No durable record exists for it yet (the
//record is one slot, held by the running save), so without this the card
//read as not pending during the wait: the editor could be reopened on it
//(and the resumed save then closed that editor and dropped the new
//keystrokes), and the orphaned-draft banner offered its stamped draft.
const parkedCardIDs = new Set<CardID>();

export const durableCardMutationPendingForCard = (cardID : CardID) : boolean => {
	if (parkedCardIDs.has(cardID)) return true;
	try {
		if (typeof localStorage === 'undefined') return false;
		const bulkIDs = durableTargetIDsFor(BULK_TAG_OPERATION_STORAGE_KEY, readBulkTagOperation);
		if (bulkIDs === null) return true;
		if (bulkIDs && bulkIDs.has(cardID)) return true;
		const multiIDs = durableTargetIDsFor(DURABLE_MULTI_EDIT_STORAGE_KEY, readDurableMultiEdit);
		if (multiIDs === null) return true;
		return Boolean(multiIDs && multiIDs.has(cardID));
	} catch {
		//See durableCardMutationPending: blocked storage means read-only
		//forever if we fail closed, and there is nothing to protect.
		return false;
	}
};
// 30 cards cost ~184 effective operations. This remains atomic even when the
// SDK sentinel detector fails closed to MultiBatch's supported 249-op limit.
// Non-admin rules can spend one access call/card, so use an even smaller chunk.
//Rules evaluate card-scoped permission helpers for both the card and audit
//document. Even admins can therefore spend one distinct access call/card;
//stay under Firestore's 20-call atomic-operation ceiling for every role.
const BULK_TAG_ADMIN_CHUNK_SIZE = 15;
const BULK_TAG_EDITOR_CHUNK_SIZE = 15;

type BulkTagOperation = {
	version: 1,
	id: string,
	uid: string,
	tag: TagID,
	adding: boolean,
	targetIDs: CardID[],
	nextIndex: number,
	skippedCount?: number,
	lastError?: string,
};

let bulkTagOperationRunning = false;
let bulkTagResumeAttemptedThisPage = false;

const readBulkTagOperation = () : BulkTagOperation | null => {
	if (typeof localStorage === 'undefined') return null;
	const raw = localStorage.getItem(BULK_TAG_OPERATION_STORAGE_KEY);
	if (!raw) return null;
	try {
		const value = JSON.parse(raw) as BulkTagOperation;
		if (value.version !== 1 || !value.id || !value.uid || !value.tag ||
			typeof value.adding !== 'boolean' || !Array.isArray(value.targetIDs) ||
			!Number.isInteger(value.nextIndex) || value.nextIndex < 0 || value.nextIndex > value.targetIDs.length ||
			(value.skippedCount !== undefined && (!Number.isInteger(value.skippedCount) || value.skippedCount < 0 || value.skippedCount > value.nextIndex)) ||
			(value.lastError !== undefined && typeof value.lastError !== 'string') ||
			value.targetIDs.some(id => typeof id !== 'string' || !id) ||
			new Set(value.targetIDs).size !== value.targetIDs.length) throw new Error('invalid shape');
		return value;
	} catch (err) {
		throw new Error(`The saved bulk-label operation is corrupt and was not discarded: ${err}`);
	}
};

const assertSavedOperationCurrent = <T extends {id: string, nextIndex: number}>(operation : T, current : T | null, creating = false) => {
	if (creating ? Boolean(current) : (!current || current.id !== operation.id || current.nextIndex > operation.nextIndex)) {
		throw new Error('This saved operation changed in another tab. Its newer progress has been kept.');
	}
};

const persistBulkTagOperation = (operation : BulkTagOperation, creating = false) => {
	if (typeof localStorage === 'undefined') throw new Error('Bulk label edits require durable browser storage');
	assertSavedOperationCurrent(operation, readBulkTagOperation(), creating);
	localStorage.setItem(BULK_TAG_OPERATION_STORAGE_KEY, JSON.stringify(operation));
};

const clearBulkTagOperation = (operation? : BulkTagOperation) => {
	if (operation) assertSavedOperationCurrent(operation, readBulkTagOperation());
	if (typeof localStorage !== 'undefined') localStorage.removeItem(BULK_TAG_OPERATION_STORAGE_KEY);
};

const bulkTagProgressAction = (operation : BulkTagOperation) : SomeAction => ({
	type: BULK_TAG_OPERATION_PROGRESS,
	total: operation.targetIDs.length,
	completed: operation.nextIndex,
	tag: operation.tag,
	adding: operation.adding,
	description: `${operation.adding ? 'Adding' : 'Removing'} “${operation.tag}”`,
	serverConfirmed: true,
});

//Durable commits require a base the executor can trust. In worker mode that
//is exactly the server-verified 'live' state. In the main-thread listener
//modes ('off' diagnostic mode, worker-failure 'fallback', shadow/spike) the
//status never reports 'live' by design; there, data-fully-loaded is the same
//gate every pre-worker save used.
const durableSaveEligible = (state : State) : boolean => {
	if (selectCorpusStatus(state) === 'live') return true;
	if (!corpusWorkerOwnsCardIngestion()) return selectDataIsFullyLoaded(state);
	return false;
};

export const modifyCardsWithDurableTagOperation = (cards : Card[], tag : TagID, adding : boolean, resumeTargetIDs? : CardID[]) : ThunkSomeAction => async (dispatch, getState) => {
	if (!durableSaveEligible(getState())) {
		dispatch(modifyCardFailure(new Error(blockedError(selectCorpusStatus(getState()), LABEL_VERB)), undefined, []));
		return;
	}
	if (bulkTagOperationRunning || durableMultiEditRunning) {
		dispatch(modifyCardFailure(new Error('Another saved card operation is already running. Wait for it to finish or stop it before starting another.'), undefined, []));
		return;
	}
	bulkTagOperationRunning = true;
	//NOT set here. This flag exists to stop the automatic boot resume from
	//retrying forever, but setting it on every ordinary bulk-tag save meant one
	//successful label edit permanently disabled automatic single-save recovery
	//for the rest of the page (the same flag guards resumePendingDurableMultiEdit).
	//The resume paths set it themselves, which is where it belongs.
	let operation : BulkTagOperation | null = null;
	try {
		const state = getState();
		const uid = selectUid(state);
		if (!uid) throw new Error('You must be signed in to modify labels');
		operation = readBulkTagOperation();
		let checkingServerMarker = Boolean(operation);
		if (!operation && readDurableMultiEdit()) throw new Error('Finish the pending multi-edit before starting another operation');
		if (operation && operation.uid !== uid) {
			throw new Error('A bulk-label operation from another account is pending in this browser. Sign back into that account to finish it.');
		}
		if (!operation) {
			//Capture the complete intent. A local copy that already matches can
			//be stale: another device may have changed that tag. Classify no-ops
			//only after reading authoritative copies inside each chunk.
			operation = {
				version: 1,
				id: `bulk-tag-${Date.now()}-${newID()}`,
				uid,
				tag,
				adding,
				targetIDs: resumeTargetIDs || cards.map(card => card.id),
				nextIndex: 0,
			};
			// This is the write-ahead record: no server mutation may happen first.
			persistBulkTagOperation(operation, true);
		} else if (operation.tag !== tag || operation.adding !== adding ||
			JSON.stringify(operation.targetIDs) !== JSON.stringify(resumeTargetIDs || cards.map(card => card.id))) {
			throw new Error('A different tag edit is already pending. Retry or stop that saved operation before saving this selection.');
		}
		if (operation.lastError) {
			delete operation.lastError;
			try { persistBulkTagOperation(operation); } catch { /* status metadata is best-effort */ }
		}
		if (!operation.targetIDs.length) {
			clearBulkTagOperation(operation);
			dispatch(modifyCardAction(0, []));
			dispatch(modifyCardSuccess(0));
			return;
		}

		dispatch(modifyCardAction(operation.targetIDs.length, operation.targetIDs));
		dispatch(bulkTagProgressAction(operation));
		const remaining = operation.targetIDs.slice(operation.nextIndex);
		const chunkSize = selectUserIsAdmin(getState()) ? BULK_TAG_ADMIN_CHUNK_SIZE : BULK_TAG_EDITOR_CHUNK_SIZE;
		let tagPreflightComplete = false;
		for (let offset = 0; offset < remaining.length; offset += chunkSize) {
			const chunkIDs = remaining.slice(offset, offset + chunkSize);
			const chunkStart = operation.nextIndex;
			//Capture before any reads or writes can yield to an account or
			//permission change. Old private cards must never enter the new scope.
			const chunkScope = {
				uid: operation.uid,
				mayViewUnpublished: selectUserMayViewUnpublished(getState()),
			};
			const markerRef = doc(db, 'users', operation.uid, 'multi_edit_chunks', `${operation.id}-${chunkStart}`);
			if (checkingServerMarker) {
				const marker = await getDocFromServer(markerRef);
				//Do NOT stop probing here. Clearing the flag after the FIRST
				//probe meant that once a marker advanced us past one chunk, the
				//NEXT chunk's marker was never read — so a chunk another tab
				//had already committed got re-planned and re-committed. Because
				//audit doc ids derive from the batch id and chunk boundaries are
				//not stable across replanning, that writes a SECOND card_updates
				//doc per card and overwrites the marker with a wrong next_index,
				//permanently corrupting audit history. Keep skipping forward
				//while markers are found; stop at the first chunk that is not
				//already done (the else branch below).
				if (marker.exists() && marker.data().operation_id === operation.id &&
					marker.data().next_index === chunkStart + chunkIDs.length) {
					const skippedCount = marker.data().skipped_count ?? 0;
					if (!Number.isInteger(skippedCount) || skippedCount < 0 || skippedCount > chunkIDs.length) throw new Error('The saved bulk-label completion marker is invalid');
					//An acknowledgement can be lost before the local echo too.
					//Read current truth: replaying the original intent here could
					//hide a later edit that happened after this chunk committed.
					await dispatch(echoCommittedCardModifications(chunkIDs, chunkScope));
					operation.nextIndex += chunkIDs.length;
					operation.skippedCount = (operation.skippedCount || 0) + skippedCount;
					persistBulkTagOperation(operation);
					dispatch(bulkTagProgressAction(operation));
					continue;
				}
				//No usable marker for THIS chunk: everything from here on is
				//genuinely outstanding, so stop probing and start committing.
				//Without this the flag would never clear and the loop would
				//re-probe the same chunk forever.
				checkingServerMarker = false;
			}
			// Check completion first. A chunk may have committed before this tab
			// lost its acknowledgement; a later label deletion or permission
			// change must not prevent us from recognizing that durable marker.
			if (!tagPreflightComplete) {
				const tagSnapshot = await getDocFromServer(doc(db, TAGS_COLLECTION, operation.tag));
				if (!tagSnapshot.exists()) throw new Error(`The “${operation.tag}” label no longer exists`);
				if (!getUserMayEditTag(getState(), operation.tag)) throw new Error(`You do not have permission to edit the “${operation.tag}” label`);
				tagPreflightComplete = true;
			}
			const currentState = getState();
			if (selectUid(currentState) !== operation.uid) throw new Error('Account changed while the bulk-label operation was running');
			const rawCards = selectRawCards(currentState);
			const authoritative = await authoritativeCardsAfterFailedCommit(chunkIDs);
			if (authoritative.creatingIDs.length) throw new Error(CARD_STILL_BEING_CREATED);
			if (authoritative.failedIDs.length) throw new Error(`Could not load ${authoritative.failedIDs.length} target cards from the server`);
			const skippedCount = authoritative.removedIDs.length;
			const chunkCards = chunkIDs
				.map(id => authoritative.cards[id])
				.filter((card) => card && (adding
					? !(card.tags || []).includes(tag)
					: (card.tags || []).includes(tag)));

			const batch = new MultiBatch(db);
			batch.beginAtomicGroup(`${operation.id}-${offset}`);
			for (const card of chunkCards) {
				//Redux-loaded cards get the local permission check; cards read
				//authoritatively (not yet in Redux) are enforced by the rules
				//at commit, exactly like the durable multi-edit path.
				if (rawCards[card.id] && !selectCardIDsUserMayEdit(currentState)[card.id]) throw new Error(`You no longer have permission to edit ${card.id}`);
				const auditID = `${operation.id}-${card.id}-${operation.adding ? 'add' : 'remove'}`;
				const cardUpdateObject = {
					tags: adding ? arrayUnion(operation.tag) : arrayRemove(operation.tag),
					updated: serverTimestamp(),
				};
				const cardRef = doc(db, CARDS_COLLECTION, card.id);
				batch.update(cardRef, cardUpdateObject);
				//The fast path must preserve the same canonical audit history as an
				//ordinary card edit. Stable operation/card IDs make a retried chunk
				//idempotent if the commit acknowledgement was lost.
				batch.set(doc(cardRef, CARD_UPDATES_COLLECTION, auditID), {
					[adding ? 'add_tags' : 'remove_tags']: [operation.tag],
					batch: operation.id,
					substantive: false,
					timestamp: serverTimestamp(),
				});
				batch.set(doc(db, TAGS_COLLECTION, operation.tag, TAG_UPDATES_COLLECTION, auditID), {
					timestamp: serverTimestamp(),
					[adding ? 'add_card' : 'remove_card']: card.id,
				});
			}
			if (chunkCards.length) {
				ensureAuthor(batch, selectUser(currentState) as UserInfo);
				const tagRef = doc(db, TAGS_COLLECTION, operation.tag);
				batch.update(tagRef, {
					cards: adding ? arrayUnion(...chunkCards.map(card => card.id)) : arrayRemove(...chunkCards.map(card => card.id)),
					updated: serverTimestamp(),
				});
			}
			batch.set(markerRef, {
				operation_id: operation.id,
				next_index: chunkStart + chunkIDs.length,
				skipped_count: skippedCount,
				tag: operation.tag,
				adding: operation.adding,
				card_ids: chunkIDs,
				updated: serverTimestamp(),
			});
			batch.endAtomicGroup();
			if (selectUid(getState()) !== operation.uid) throw new Error('Account changed before the next bulk-label chunk could commit');
			await batch.commit();
			//Include authoritative no-ops too: the server may already match
			//while this tab still displays an older set of labels.
			await dispatch(echoCommittedCardModifications(chunkIDs, chunkScope));

			operation.nextIndex += chunkIDs.length;
			operation.skippedCount = (operation.skippedCount || 0) + skippedCount;
			persistBulkTagOperation(operation);
			dispatch(bulkTagProgressAction(operation));
		}

		clearBulkTagOperation(operation);
		const bulkSkippedCount = operation.skippedCount || 0;
		const total = operation.targetIDs.length - bulkSkippedCount;
		//Transient success belongs in the snack-bar, not a blocking modal
		//(#758): the dialog has closed, the work is done, and there is
		//nothing to decide.
		if (total > 1 || bulkSkippedCount) dispatch(showSnackbar(`Checked ${operation.targetIDs.length} selected cards. ${operation.adding ? 'Added' : 'Removed'} “${operation.tag}” where needed.${bulkSkippedCount ? ` ${bulkSkippedCount} no longer existed and were skipped.` : ''}`, {kind: 'committed'}));
		dispatch(modifyCardSuccess(total));
	} catch (err) {
		const error = err instanceof Error ? err : new Error(String(err));
		//A superseded tab must neither resurrect a completed operation nor
		//replace another tab's newer intent/cursor with its stale snapshot.
		if (operation) {
			try {
				const current = readBulkTagOperation();
				operation = current?.id === operation.id ? current : null;
			} catch { operation = null; }
		}
		const completed = operation?.nextIndex || 0;
		const total = operation?.targetIDs.length || 0;
		const detail = total ? ` ${completed} of ${total} cards are server-confirmed; ${total - completed} remain safely retryable.` : ' No retryable operation was saved by this attempt.';
		const message = `Bulk-label save paused.${detail} ${error.message}`;
		if (operation) {
			operation.lastError = message;
			try { persistBulkTagOperation(operation); } catch { /* retain the original failure */ }
		}
		dispatch(modifyCardFailure(new Error(message), undefined, []));
		const enqueuedUpdates = selectEnqueuedCards(getState());
		if (Object.values(enqueuedUpdates).some(cards => Object.keys(cards).length)) dispatch(updateEnqueuedCards());
		if (operation) dispatch(bulkTagProgressAction(operation));
	} finally {
		bulkTagOperationRunning = false;
	}
};

const resumePendingBulkTagOperation = () : ThunkSomeAction => async (dispatch, getState) => {
	if (bulkTagResumeAttemptedThisPage || bulkTagOperationRunning || !selectDataIsFullyLoaded(getState())) return;
	//Resume needs the SAVE gate, not merely the readiness gate. Those were the
	//same instant until the warm-boot split (data is now servable ~35s before
	//the corpus is server-verified), and resuming into a guaranteed refusal
	//burned the one automatic attempt AND set the once-per-page flag below,
	//stranding the intent for the life of the page. Wait for the real gate;
	//installBulkTagResumeWatcher re-fires when it opens.
	if (!durableSaveEligible(getState())) return;
	try {
		const operation = readBulkTagOperation();
		if (!operation) {
			await dispatch(resumePendingDurableMultiEdit());
			return;
		}
		if (operation.uid !== selectUid(getState())) return;
		bulkTagResumeAttemptedThisPage = true;
		dispatch(openMultiEditDialog(operation.targetIDs));
		const rawCards = selectRawCards(getState());
		await dispatch(modifyCardsWithDurableTagOperation(
			operation.targetIDs.map(id => rawCards[id]).filter((card): card is Card => Boolean(card)),
			operation.tag,
			operation.adding,
			operation.targetIDs,
		));
	} catch (err) {
		bulkTagResumeAttemptedThisPage = true;
		dispatch(modifyCardFailure(err instanceof Error ? err : new Error(String(err)), undefined, []));
	}
};

export const retryPendingBulkTagOperation = () : ThunkSomeAction => async (dispatch, getState) => {
	if (bulkTagOperationRunning) return;
	let operation : BulkTagOperation | null;
	try {
		const pending = readBulkTagOperation();
		if (!pending) {
			await dispatch(resumePendingDurableMultiEdit(true));
			return;
		}
		operation = pending;
	} catch (err) {
		dispatch(modifyCardFailure(err instanceof Error ? err : new Error(String(err)), undefined, []));
		return;
	}
	const rawCards = selectRawCards(getState());
	await dispatch(modifyCardsWithDurableTagOperation(
		operation.targetIDs.map(id => rawCards[id]).filter((card): card is Card => Boolean(card)),
		operation.tag,
		operation.adding,
		operation.targetIDs,
	));
};

//Confirm only the exact saved intent and account the user reviewed. A modal
//yields to retries, account changes, and other tabs; none may turn this answer
//into approval to discard or overwrite a different operation.
const confirmCurrentSavedOperation = async (
	request : Parameters<typeof confirmDestructive>[0],
	dispatch : AppThunkDispatch,
	getState : () => State,
) : Promise<boolean> => {
	const uid = selectUid(getState());
	let bulkRaw : string | null;
	let multiRaw : string | null;
	try {
		bulkRaw = localStorage.getItem(BULK_TAG_OPERATION_STORAGE_KEY);
		multiRaw = localStorage.getItem(DURABLE_MULTI_EDIT_STORAGE_KEY);
	} catch {
		dispatch(modifyCardFailure(new Error('Browser storage is unavailable, so the saved edit was left unchanged.'), undefined, []));
		return false;
	}
	if (!await confirmDestructive(request)) return false;
	let unchanged = false;
	try {
		unchanged = selectUid(getState()) === uid && !bulkTagOperationRunning && !durableMultiEditRunning &&
			localStorage.getItem(BULK_TAG_OPERATION_STORAGE_KEY) === bulkRaw &&
			localStorage.getItem(DURABLE_MULTI_EDIT_STORAGE_KEY) === multiRaw;
	} catch { /* An unreadable record is never permission to discard it. */ }
	if (!unchanged) dispatch(showSnackbar('The account or saved edit changed while this dialog was open. Review its current status before trying again.', {kind: 'info'}));
	return unchanged;
};

export const abandonPendingBulkTagOperation = () : ThunkSomeAction => async (dispatch, getState) => {
	//Unlike retryPendingBulkTagOperation, this had no running-operation guard:
	//clearing the key mid-run only removed it until the loop's next
	//persistBulkTagOperation re-created it, and the remaining chunks committed
	//anyway — directly contradicting the confirm dialog's promise that the rest
	//"will be left unchanged".
	if (bulkTagOperationRunning || durableMultiEditRunning) {
		dispatch(showSnackbar('That operation is still running. It can be stopped once it finishes the cards it has started.', {kind: 'info', dedupeKey: 'bulk-running'}));
		return;
	}
	const bulkInspection = inspectSavedOperation(readBulkTagOperation);
	if (bulkInspection.error) {
		if (!await confirmCurrentSavedOperation({
			title: 'Discard Saved Label Edit',
			what: 'The unreadable saved edit will be discarded, so its unfinished changes will no longer be retried.',
			survives: 'Changes already confirmed by the server are kept.',
			verb: 'Discard saved edit',
		}, dispatch, getState)) return;
		clearBulkTagOperation();
		dispatch(modifyCardSuccess(0));
		return;
	}
	const operation = bulkInspection.operation;
	if (!operation) {
		const genericInspection = inspectSavedOperation(readDurableMultiEdit);
		if (genericInspection.error) {
			if (!await confirmCurrentSavedOperation({
				title: 'Discard Saved Edit',
				what: 'The unreadable saved edit will be discarded, so its unfinished changes will no longer be retried.',
				survives: 'Changes already confirmed by the server are kept.',
				verb: 'Discard saved edit',
			}, dispatch, getState)) return;
			clearDurableMultiEdit();
			dispatch(modifyCardSuccess(0));
			return;
		}
		const generic = genericInspection.operation;
		if (!generic) return;
		const remaining = generic.targetIDs.length - generic.nextIndex;
		if (!await confirmCurrentSavedOperation({
			title: 'Stop Saved Edit',
			what: `The remaining ${remaining} cards will not be edited by this operation.`,
			survives: `The ${generic.nextIndex} cards already processed keep their confirmed changes.`,
			verb: 'Stop saved edit',
		}, dispatch, getState)) return;
		clearDurableMultiEdit(generic);
		dispatch(modifyCardSuccess(0));
		return;
	}
	const remaining = operation.targetIDs.length - operation.nextIndex;
	if (!await confirmCurrentSavedOperation({
		title: 'Stop Saved Label Edit',
		what: `The remaining ${remaining} cards will not be edited by this operation.`,
		survives: `The ${operation.nextIndex} cards already processed keep their confirmed changes.`,
		verb: 'Stop saved edit',
	}, dispatch, getState)) return;
	clearBulkTagOperation(operation);
	dispatch(modifyCardSuccess(0));
};

const SKIPPED_IDS_CAP = 200;

type DurableMultiEdit = {
	version: 1,
	id: string,
	uid: string,
	targetIDs: CardID[],
	nextIndex: number,
	modifiedCount: number,
	skippedCount?: number,
	//The targets skipped because they no longer existed on the server, by
	//id, so completion can NAME them rather than count them. Capped at
	//SKIPPED_IDS_CAP; skippedCount is the truth beyond that.
	skippedIDs?: CardID[],
	update: CardDiff,
	substantive?: boolean,
	kind?: 'single' | 'multi',
	lastError?: string,
	//If one card's denormalized fanout exceeds Firestore's atomic batch
	//limit, a crash can leave only a prefix committed. Preserve the original
	//authoritative base so every retry reconstructs the same idempotent write
	//plan until the post-commit marker confirms the whole fanout.
	oversizedBaseCards?: {[id : CardID] : unknown},
	//What each target card held, for exactly the whole-value fields this update
	//replaces, when the record was written. Without it a resume rebuilds its
	//plan against whatever the server holds NOW and writes body/title/notes
	//straight over anything saved in between — from another device or another
	//tab. The interactive save path has warned about this forever
	//(selectOvershadowedUnderlyingCardChangesDiffDescription); the resume path,
	//which fires automatically on every readiness edge and every `online`
	//event, had no equivalent.
	//
	//Deliberately the VALUES and not the `updated` timestamp: Redux's copy of
	//`updated` after a local echo is a client estimate rather than the server's
	//own, so a timestamp comparison would flag an ordinary second save of the
	//same card as a conflict. Values also make a partially-committed chunk
	//self-evident — the server already equals what we would write.
	//Only NON_AUTOMATIC_MERGE_FIELDS are recorded, so an additive multi-edit
	//(add_tags, references_diff) stores nothing at all.
	baseFields?: {[id : CardID] : {[field : string] : unknown}},
	//Set once the user has explicitly accepted overwriting those changes.
	overwriteAcknowledged?: boolean,
};

let durableMultiEditRunning = false;
//Resolves when the currently-running durable multi-edit settles (success,
//pause, or failure); non-null exactly while durableMultiEditRunning. A
//single-card save that arrives mid-run parks on it instead of refusing
//(#763 — rapid saves are a normal workflow now that editor sessions are
//per-card).
let durableMultiEditRunSettled : Promise<void> | null = null;
let durableMultiEditRunSettledResolve : (() => void) | null = null;
//The identities of the parked saves, so an impatient re-press of a save
//already waiting drops silently. More than one save may wait: with the
//editor opening on a creation's persisted intent, the next card's save
//arrives before the previous card's commit has been answered as a matter of
//course, and a third while the second is parked — the old single slot
//refused that third save ("Another saved card operation is already
//running") and left its editor open, in exactly the rapid note-taking flow
//the early open exists for. Parked saves run in arrival order: each waits
//for the run in progress, and re-waits if another parked save took the turn.
const durableMultiEditParkedKeys : Set<string> = new Set();

const readDurableMultiEdit = () : DurableMultiEdit | null => {
	if (typeof localStorage === 'undefined') return null;
	const raw = localStorage.getItem(DURABLE_MULTI_EDIT_STORAGE_KEY);
	if (!raw) return null;
	try {
		const value = JSON.parse(raw) as DurableMultiEdit;
		if (value.version !== 1 || !value.id || !value.uid || !Array.isArray(value.targetIDs) ||
			!Number.isInteger(value.nextIndex) || value.nextIndex < 0 || value.nextIndex > value.targetIDs.length ||
			!Number.isInteger(value.modifiedCount) || value.modifiedCount < 0 || value.modifiedCount > value.nextIndex ||
			(value.skippedCount !== undefined && (!Number.isInteger(value.skippedCount) || value.skippedCount < 0 || value.modifiedCount + value.skippedCount > value.nextIndex)) ||
			(value.skippedIDs !== undefined && (!Array.isArray(value.skippedIDs) || value.skippedIDs.length > SKIPPED_IDS_CAP || value.skippedIDs.length > (value.skippedCount || 0) || value.skippedIDs.some(id => typeof id !== 'string' || !id))) ||
			!value.update || typeof value.update !== 'object' || Array.isArray(value.update) ||
			(value.lastError !== undefined && typeof value.lastError !== 'string') ||
			(value.oversizedBaseCards !== undefined && (!value.oversizedBaseCards || typeof value.oversizedBaseCards !== 'object' || Array.isArray(value.oversizedBaseCards))) ||
			(value.baseFields !== undefined && (!value.baseFields || typeof value.baseFields !== 'object' || Array.isArray(value.baseFields))) ||
			(value.overwriteAcknowledged !== undefined && typeof value.overwriteAcknowledged !== 'boolean') ||
			value.targetIDs.some(id => typeof id !== 'string' || !id) || new Set(value.targetIDs).size !== value.targetIDs.length ||
			(value.oversizedBaseCards !== undefined && Object.entries(value.oversizedBaseCards).some(([id, card]) =>
				!value.targetIDs.includes(id) || !card || typeof card !== 'object' || Array.isArray(card)))) {
			throw new Error('invalid shape');
		}
		return value;
	} catch (err) {
		throw new Error(`The saved multi-edit operation is corrupt and was not discarded: ${err}`);
	}
};

const persistDurableMultiEdit = (operation : DurableMultiEdit, creating = false) => {
	if (typeof localStorage === 'undefined') throw new Error('Multi-edit requires browser storage');
	assertSavedOperationCurrent(operation, readDurableMultiEdit(), creating);
	localStorage.setItem(DURABLE_MULTI_EDIT_STORAGE_KEY, JSON.stringify(operation));
};

const clearDurableMultiEdit = (operation? : DurableMultiEdit) => {
	if (operation) assertSavedOperationCurrent(operation, readDurableMultiEdit());
	if (typeof localStorage !== 'undefined') localStorage.removeItem(DURABLE_MULTI_EDIT_STORAGE_KEY);
};

const persistableCard = (card : Card) => toWire(
	card,
	value => value instanceof Timestamp,
	value => {
		const timestamp = value as Timestamp;
		return {seconds: timestamp.seconds, nanoseconds: timestamp.nanoseconds};
	},
);

//installServerTimestamps is top-level-only, so a top-level key list is exactly
//what the executor needs to re-vend after the JSON round trip destroys the
//identity that marks a sentinel.
const serverTimestampFieldsOf = (card : Card) : string[] =>
	Object.entries(card).filter(([, value]) => isServerTimestampSentinel(value as never)).map(([field]) => field);

//The durable intent's card went through persistableCard (toWire) before the
//JSON round trip through localStorage, which erases the brand; assert the
//wire shape visibly at this restoring edge (#738).
const restoredPersistedCard = (value : unknown) =>
	fromWire(value as import('../worker/wire-format.js').Wire<Card>, (seconds, nanoseconds) => new Timestamp(seconds, nanoseconds));

//": “Title A”, “Title B” and 3 more" — the first few by title (the store
//may still hold the deleted card) or id, then a count. The record keeps at
//most SKIPPED_IDS_CAP ids; `total` is the real count. Empty when no ids
//are known (every skip was reconciled from another tab's server markers,
//which carry counts only): the sentence then ends at the count.
const describeSkippedCards = (ids : CardID[], total : number, cards : Cards) : string => {
	const NAMED = 5;
	const TITLE_MAX = 70;
	const names = ids.slice(0, NAMED).map(id => {
		const title = cards[id]?.title;
		if (!title) return id;
		return `“${title.length > TITLE_MAX ? title.slice(0, TITLE_MAX - 1) + '…' : title}”`;
	});
	if (!names.length) return '';
	const more = total - names.length;
	return `: ${more > 0 ? `${names.join(', ')} and ${more} more` : names.join(', ')}`;
};

const durableMultiEditProgress = (operation : DurableMultiEdit) : SomeAction => ({
	type: BULK_TAG_OPERATION_PROGRESS,
	total: operation.targetIDs.length,
	completed: operation.nextIndex,
	tag: '',
	adding: true,
	description: 'Saving multi-edit',
	serverConfirmed: false,
});

export const modifyCardsWithDurableMultiEdit = (cards : Card[], update : CardDiff, substantive = false, kind : 'single' | 'multi' = 'multi', resumeTargetIDs? : CardID[]) : ThunkSomeAction => async (dispatch, getState) => {
	const requestedUid = selectUid(getState());
	//Set when a parked single save released its editor before waiting; the
	//operation then carries this id so the preserved draft matches it.
	let parkedOperationID : string | null = null;
	let parkedRelease : (() => void) | null = null;
	if (!durableSaveEligible(getState())) {
		dispatch(modifyCardFailure(new Error(blockedError(selectCorpusStatus(getState()), SAVE_VERB)), undefined, []));
		return;
	}
	if (durableMultiEditRunning || bulkTagOperationRunning) {
		//With per-card editor sessions (#763), a single-card save arriving
		//during the PREVIOUS save's server round trip is the normal rapid
		//workflow, not a user error. Park it until the runner settles rather
		//than refusing: the refusal dispatched a MODIFY_CARD_FAILURE that
		//fired a blocking alert AND cleared the healthy in-flight
		//operation's pending state, making the save pill report a paused
		//save that was actually fine. Only one save parks, and a re-press
		//of the SAME save (impatient Cmd-Enter) is dropped silently — the
		//parked one will visibly run. Anything else (a multi-edit, a third
		//distinct save, a bulk-tag run with no settle promise) keeps the
		//old refusal.
		const parkedKey = requestedUid + '|' + kind + '|' + substantive + '|' + cards.map(card => card.id).join(',') + '|' + JSON.stringify(update);
		//These refusals never had a face: clear none.
		if (kind !== 'single' || !durableMultiEditRunSettled) {
			dispatch(modifyCardFailure(new Error('Another saved card operation is already running. Wait for it to finish or stop it before starting another.'), undefined, []));
			return;
		}
		if (durableMultiEditParkedKeys.has(parkedKey)) {
			console.warn('This save is already queued behind the running operation.');
			return;
		}
		//Release the editor BEFORE waiting, not after. Parking with the
		//editor open (and no scrim: the durable intent does not exist yet)
		//left the user typing into a draft the save would not carry: the
		//diff was computed at commit time, and the draft with the extra
		//keystrokes was deleted when that save confirmed. The operation id is
		//chosen now so the preserved draft is stamped with the id the save
		//will carry, and the face shows the committed draft from this
		//instant, as it does for an unparked save.
		if (kind === 'single' && selectEditingCard(getState())?.id === cards[0].id) {
			parkedOperationID = `${kind}-edit-${Date.now()}-${newID()}`;
			window.dispatchEvent(new CustomEvent('card-web-preserve-edit-draft-for-save', {
				detail: {cardID: cards[0].id, operationID: parkedOperationID},
			}));
			dispatch(editingFinish(true));
		}
		//From here until this save's own record exists (or it is refused),
		//the card must read as pending: see parkedCardIDs.
		const parkedIDs = cards.map(card => card.id);
		for (const id of parkedIDs) parkedCardIDs.add(id);
		const releaseParked = () => { for (const id of parkedIDs) parkedCardIDs.delete(id); };
		durableMultiEditParkedKeys.add(parkedKey);
		try {
			//Reactions to one settle promise run in arrival order, and a
			//parked save that proceeds marks the runner busy synchronously, so
			//a later one re-waits on the new run instead of racing it.
			while ((durableMultiEditRunning || bulkTagOperationRunning) && durableMultiEditRunSettled) {
				await durableMultiEditRunSettled;
			}
		} finally {
			durableMultiEditParkedKeys.delete(parkedKey);
		}
		//A parked save that cannot proceed had a face: clear it, and only it.
		//Its editor was released at the park and its draft stamped, so the
		//stamped draft is now the only copy of the edit: the card stops
		//reading as pending and the recovery banner is told to re-read the
		//slots so it offers that draft, as it does after a stopped save.
		//A save that parked with no editor open (permissions.ts) stamped no
		//draft, so it is not told one is kept.
		const refuseParked = (message : string) => {
			releaseParked();
			dispatch(modifyCardFailure(new Error(`${message} The queued edit was not sent${parkedOperationID ? '; its draft is kept.' : '.'}`), undefined, parkedIDs));
			window.dispatchEvent(new CustomEvent(EDIT_DRAFT_CHANGED_EVENT));
		};
		if (selectUid(getState()) !== requestedUid) {
			refuseParked('Your account changed while this save was waiting.');
			return;
		}
		if (durableMultiEditRunning || bulkTagOperationRunning) {
			//A bulk-tag run with no settle promise to wait on.
			refuseParked('Another saved card operation is already running.');
			return;
		}
		//Conditions may have drifted during the wait.
		if (!durableSaveEligible(getState())) {
			refuseParked(blockedError(selectCorpusStatus(getState()), SAVE_VERB));
			return;
		}
		//The settled run paused and left its record behind: refuse here, not
		//inside the run, whose catch would write THIS save's error into that
		//record and clear faces for that record's cards rather than this one's.
		//The readers THROW on a corrupt record (and storage itself can throw):
		//an escape here would leave the parked marker set with no failure
		//dispatched, so the card read pending until reload. An unreadable
		//record is refused like a present one.
		let recordLeftBehind : boolean;
		try {
			recordLeftBehind = Boolean(readDurableMultiEdit() || readBulkTagOperation());
		} catch {
			recordLeftBehind = true;
		}
		if (recordLeftBehind) {
			refuseParked('The previous save paused and is waiting on Retry or Stop.');
			return;
		}
		//The run below owns pending-ness from its own record onward; the
		//parked marker is released once that record exists (the finally is a
		//backstop for a throw before then).
		parkedRelease = releaseParked;
	}
	durableMultiEditRunning = true;
	durableMultiEditRunSettled = new Promise<void>(resolve => {
		durableMultiEditRunSettledResolve = resolve;
	});
	let operation : DurableMultiEdit | null = null;
	try {
		const uid = selectUid(getState());
		if (!uid) throw new Error('You must be signed in to modify cards');
		if (readBulkTagOperation()) throw new Error('Finish the pending label operation before starting another multi-edit');
		operation = readDurableMultiEdit();
		let checkingServerMarker = Boolean(operation);
		if (operation && operation.uid !== uid) throw new Error('A multi-edit from another account is pending in this browser');
		if (!operation) {
			const targetIDs = resumeTargetIDs || cards.map(card => card.id);
			if (kind === 'single' && targetIDs.length !== 1) throw new Error('A single-card save must contain exactly one card');
			//Record what each target held for the fields this update REPLACES, so
			//a resume days later can tell "nobody touched this" from "someone
			//rewrote it on another device".
			const baseCards = selectRawCards(getState());
			const replacedFields = replacedFieldsOf(update);
			const baseFields : {[id : CardID] : {[field : string] : unknown}} = {};
			if (replacedFields.length) {
				for (const id of targetIDs) {
					const card = baseCards[id] as unknown as {[field : string] : unknown} | undefined;
					if (!card) continue;
					baseFields[id] = Object.fromEntries(replacedFields.map(field => [field, card[field]]));
				}
			}
			operation = {version: 1, id: parkedOperationID || `${kind}-edit-${Date.now()}-${newID()}`, uid, targetIDs, nextIndex: 0, modifiedCount: 0, update, substantive, kind, baseFields};
			persistDurableMultiEdit(operation, true);
			//The record now answers pending for a parked save's card. Release
			//the marker here rather than only in the finally: that runs after
			//the settle dispatch, so the card view's last stateChanged still
			//saw pending and Edit stayed disabled until an unrelated dispatch.
			if (parkedRelease) parkedRelease();
			//The write-ahead intent is durable now. Release the blocking editor
			//immediately, retain its draft until server confirmation, and report
			//truthfully as Saving rather than Saved. Only THIS card's editor: a
			//parked save resumes after the user may have opened another card,
			//and closing whatever editor was open then took B's editor down
			//for A's save. A parked save already released its editor and
			//stamped its draft before waiting, and the card has read as
			//pending since, so there is nothing to release here.
			if (!parkedOperationID && kind === 'single' && selectEditingCard(getState())?.id === operation.targetIDs[0]) {
				window.dispatchEvent(new CustomEvent('card-web-preserve-edit-draft-for-save', {
					detail: {cardID: operation.targetIDs[0], operationID: operation.id},
				}));
				//pendingSave keeps the committed draft as editor.pendingSaveCard,
				//so the card face renders the NEW value from this instant.
				//Without it, closing the editor here fell back to the stale
				//state.data.cards copy for the whole authoritative-read +
				//commit round trip (the echo below is deliberately
				//post-confirmation), which read as the save reverting.
				dispatch(editingFinish(true));
			}
		} else if (JSON.stringify(operation.update) !== JSON.stringify(update) ||
			JSON.stringify(operation.targetIDs) !== JSON.stringify(resumeTargetIDs || cards.map(card => card.id)) ||
			Boolean(operation.substantive) !== substantive || (operation.kind || 'multi') !== kind) {
			throw new Error('A different multi-edit is already pending. Retry or stop that saved operation first.');
		}
		if (operation.lastError) {
			delete operation.lastError;
			try { persistDurableMultiEdit(operation); } catch { /* status metadata is best-effort */ }
		}
		dispatch(modifyCardAction(operation.targetIDs.length, operation.targetIDs));
		dispatch(durableMultiEditProgress(operation));

		while (operation.nextIndex < operation.targetIDs.length) {
			const chunkStart = operation.nextIndex;
			const markerRef = doc(db, 'users', operation.uid, 'multi_edit_chunks', `${operation.id}-${chunkStart}`);
			if (checkingServerMarker) {
				const markerScope = {uid: operation.uid, mayViewUnpublished: selectUserMayViewUnpublished(getState())};
				const marker = await getDocFromServer(markerRef);
				//Do NOT stop probing here. Clearing the flag after the FIRST
				//probe meant that once a marker advanced us past one chunk, the
				//NEXT chunk's marker was never read — so a chunk another tab
				//had already committed got re-planned and re-committed. Because
				//audit doc ids derive from the batch id and chunk boundaries are
				//not stable across replanning, that writes a SECOND card_updates
				//doc per card and overwrites the marker with a wrong next_index,
				//permanently corrupting audit history. Keep skipping forward
				//while markers are found; stop at the first chunk that is not
				//already done (the else branch below).
				const markerNextIndex = marker.data()?.next_index;
				const markerModifiedCount = marker.data()?.modified_count;
				const markerSkippedCount = marker.data()?.skipped_count || 0;
				if (marker.exists() && marker.data().operation_id === operation.id &&
					Number.isInteger(markerNextIndex) && markerNextIndex > chunkStart && markerNextIndex <= operation.targetIDs.length &&
					Number.isInteger(markerModifiedCount) && markerModifiedCount >= 0 && markerModifiedCount <= markerNextIndex - chunkStart &&
					Number.isInteger(markerSkippedCount) && markerSkippedCount >= 0 && markerSkippedCount <= markerNextIndex - chunkStart) {
					await dispatch(echoCommittedCardModifications(operation.targetIDs.slice(chunkStart, markerNextIndex), markerScope));
					operation.nextIndex = markerNextIndex;
					operation.modifiedCount += markerModifiedCount;
					operation.skippedCount = (operation.skippedCount || 0) + markerSkippedCount;
					if (operation.oversizedBaseCards) {
						for (const id of operation.targetIDs.slice(chunkStart, markerNextIndex)) delete operation.oversizedBaseCards[id];
						if (!Object.keys(operation.oversizedBaseCards).length) delete operation.oversizedBaseCards;
					}
					persistDurableMultiEdit(operation);
					dispatch(durableMultiEditProgress(operation));
					continue;
				}
				//No usable marker for THIS chunk: everything from here on is
				//genuinely outstanding, so stop probing and start committing.
				checkingServerMarker = false;
			}
			let candidateSize = Math.min(10, operation.targetIDs.length - operation.nextIndex);
			let batch : MultiBatch | null = null;
			let chunkIDs : CardID[] = [];
			let modifiedCount = 0;
			let skippedCount = 0;
			let skippedIDs : CardID[] = [];
			let markerAfterCommit = false;
			let forceMarkerAfterCommit = false;
			//Post-write cards for this chunk, applied locally once the commit is
			//SERVER-CONFIRMED. Not optimistically: the durable executor may run
			//long after the editor that queued it has closed.
			let chunkEchoes : Cards = {};
			while (candidateSize >= 1) {
				chunkIDs = operation.targetIDs.slice(operation.nextIndex, operation.nextIndex + candidateSize);
				const authoritative = await authoritativeCardsAfterFailedCommit(chunkIDs);
				if (authoritative.creatingIDs.length) throw new Error(CARD_STILL_BEING_CREATED);
				if (authoritative.failedIDs.length) throw new Error(`Could not load ${authoritative.failedIDs.length} target cards from the server`);
				skippedCount = authoritative.removedIDs.length;
				skippedIDs = authoritative.removedIDs;
				//L3: refuse to overwrite content written AFTER this record was
				//saved. Only whole-value fields can destroy anything — additive
				//diffs (add_tags, references_diff) merge fine — and a field
				//whose server value already equals what we would write is not a
				//conflict, which is what keeps a partially-committed chunk from
				//flagging our OWN write on retry.
				if (!operation.overwriteAcknowledged) {
					const overwritten = overwrittenCardFields(
						operation.update as unknown as {[field : string] : unknown},
						operation.baseFields,
						authoritative.cards as unknown as {[id : string] : {[field : string] : unknown}},
						chunkIDs,
						//Image blocks get their defaults filled in on both sides
						//first. Without this, a base recorded before a field
						//existed false-conflicted against a server copy carrying
						//that field at a NON-EMPTY default (emSize 15, margin 1),
						//which the guard's contentless rule can never forgive —
						//a refusal the user cannot resolve by editing anything.
						{images: DEFAULT_IMAGE as unknown as {[key : string] : unknown}});
					if (overwritten.length) throw new Error(overwriteConflictMessage(overwritten));
				}
				const state = getState();
				batch = new MultiBatch(db, `${operation.id}-${operation.nextIndex}`);
				modifiedCount = 0;
				chunkEchoes = {};
				for (const id of chunkIDs) {
					if (!authoritative.cards[id]) continue;
					batch.beginAtomicGroup(id);
					//A split retry plans fanout from its original snapshot, but an
					//approved overwrite must guard against the current server value.
					//The shared planner retains this first authoritative baseline.
					batch.protectCardContent(doc(db, CARDS_COLLECTION, id), authoritative.cards[id]);
					//A normal one-card editor save retains the canonical per-card and
					//section/tag audit documents and all derived finisher fields. The
					//Dialog multi-edit still uses explicit fields so unrelated finisher output
					//cannot leak into the operation. It must retain the normal audit records:
					//the chunk marker is a recovery checkpoint, not a replacement for the
					//canonical card/tag history read by the rest of the application. Candidate
					//sizing below keeps that complete atomic group within Firestore's limit.
					const compactMultiEdit = operation.kind !== 'single';
					const durableBase = operation.oversizedBaseCards?.[id];
					const planningCard = durableBase ? restoredPersistedCard(durableBase) : authoritative.cards[id];
					//Materialize the post-write card. This path used to pass
					//`undefined` for both echo maps, so alone among the write
					//paths it produced nothing to apply locally and depended
					//entirely on the delta listener bringing the card back
					//around. See the echo after the confirmed commit below.
					const cardEchoes : Cards = {};
					const modified = await modifyCardWithBatch(state, planningCard, operation.update, Boolean(operation.substantive), batch, cardEchoes, chunkEchoes, false, compactMultiEdit, false);
					if (modified) {
						batch.endAtomicGroup();
						Object.assign(chunkEchoes, cardEchoes);
						modifiedCount++;
					} else {
						batch.abortAtomicGroup();
					}
				}
				if (modifiedCount) {
					batch.beginAtomicGroup();
					ensureAuthor(batch, selectUser(state) as UserInfo);
					batch.endAtomicGroup();
				}
				markerAfterCommit = candidateSize === 1 && (forceMarkerAfterCommit || batch.pendingUnderlyingBatchCount > 1);
				if (markerAfterCommit) {
					const id = chunkIDs[0];
					if (id && authoritative.cards[id] && !operation.oversizedBaseCards?.[id]) {
						operation.oversizedBaseCards ||= {};
						operation.oversizedBaseCards[id] = persistableCard(authoritative.cards[id]);
						//The recovery base is durable before any prefix can commit.
						persistDurableMultiEdit(operation);
					}
				} else {
					batch.beginAtomicGroup();
					batch.set(markerRef, {
						operation_id: operation.id,
						next_index: chunkStart + chunkIDs.length,
						modified_count: modifiedCount,
						skipped_count: skippedCount,
						card_ids: chunkIDs,
						update: operation.update,
						updated: serverTimestamp(),
					});
					batch.endAtomicGroup();
					if (candidateSize === 1 && batch.pendingUnderlyingBatchCount > 1) {
						//The card writes fit one batch but the marker itself
						//overflowed into a second one — and MultiBatch commits
						//underlying batches CONCURRENTLY, so the marker could land
						//while the card batch fails and resume would then trust a
						//lying completion record. Rebuild with the marker in its own
						//strictly-later batch instead.
						forceMarkerAfterCommit = true;
						continue;
					}
				}
				if (batch.pendingUnderlyingBatchCount <= 1 || candidateSize === 1) break;
				candidateSize = Math.max(1, Math.floor(candidateSize / 2));
			}
			if (!batch) throw new Error('Could not prepare a safe multi-edit batch');
			if (selectUid(getState()) !== operation.uid) throw new Error('Account changed before the next multi-edit chunk could commit');
			if (!durableSaveEligible(getState())) throw new Error('Card sync stopped being live before the next chunk. Reconnect, then retry.');
			//Capture the auth scope for this chunk's echo BEFORE committing. It
			//cannot be captured at operation start — a durable multi-edit can
			//resume in a later session entirely, so that would be a stale record
			//of a previous sign-in and would reject every legitimate resume — and
			//it cannot be read after the commit either, because by then a
			//sign-out has already happened and would simply become the
			//"expected" scope. Here it is verified current (the uid check above
			//just passed) and still precedes the window being guarded.
			const chunkScope = {
				uid: selectUid(getState()),
				mayViewUnpublished: selectUserMayViewUnpublished(getState()),
			};
			let markerBatch : MultiBatch | null = null;
			if (markerAfterCommit) {
				//Never put this completion marker in a concurrently committed
				//split fanout batch. It can become visible only after every
				//idempotent card/reference batch has succeeded.
				markerBatch = new MultiBatch(db, `${operation.id}-${chunkStart}-marker`);
				markerBatch.beginAtomicGroup();
				markerBatch.set(markerRef, {
					operation_id: operation.id,
					next_index: chunkStart + chunkIDs.length,
					modified_count: modifiedCount,
					skipped_count: skippedCount,
					card_ids: chunkIDs,
					update: operation.update,
					updated: serverTimestamp(),
				});
				markerBatch.endAtomicGroup();
			}
			await commitFanoutThenMarker(batch, markerBatch);
			//Server-confirmed: apply what we just wrote instead of waiting for
			//the delta listener to echo it back. That is latency compensation,
			//and it is also a backstop — the listener is bounded on
			//`updated > watermark`, so a delivery it misses is never retried,
			//which could leave a committed edit invisible in this tab until a
			//reload.
			if (Object.keys(chunkEchoes).length) {
				//Pass the scope, as modifyCardsIndividually does. Without it a
				//sign-out or permission change landing between the commit and
				//this echo pushed the chunk's cards — which may be UNPUBLISHED —
				//into the corpus for whoever the tab now belongs to.
				await dispatch(echoCommittedCardModifications(Object.keys(chunkEchoes), chunkScope));
			}
			operation.nextIndex += chunkIDs.length;
			operation.modifiedCount += modifiedCount;
			operation.skippedCount = (operation.skippedCount || 0) + skippedCount;
			if (skippedIDs.length) operation.skippedIDs = [...(operation.skippedIDs || []), ...skippedIDs].slice(0, SKIPPED_IDS_CAP);
			if (operation.oversizedBaseCards) {
				for (const id of chunkIDs) delete operation.oversizedBaseCards[id];
				if (!Object.keys(operation.oversizedBaseCards).length) delete operation.oversizedBaseCards;
			}
			persistDurableMultiEdit(operation);
			dispatch(durableMultiEditProgress(operation));
		}
		clearDurableMultiEdit(operation);
		//A single-card save whose target no longer exists on the server writes
		//NOTHING (the chunk loop skips absent cards), but this path used to fire
		//the confirmation event anyway — which clears the recovery draft — and
		//then report success. Delete a card on another device, edit the stale
		//copy here, hit Save: the editor closed, the indicator went green, and
		//both the edit and its draft were gone. Master surfaced "Couldn't modify
		//card". Keep the draft and tell the user.
		const singleSaveWroteNothing = operation.kind === 'single' &&
			operation.modifiedCount === 0 && (operation.skippedCount || 0) > 0;
		if (singleSaveWroteNothing) {
			dispatch(modifyCardFailure(new Error('That card no longer exists on the server, so your edit was not saved. Your draft has been kept — copy anything you need before discarding it.'), undefined, operation.targetIDs));
			return;
		}
		if (operation.kind === 'single') {
			window.dispatchEvent(new CustomEvent('card-web-single-save-confirmed', {
				detail: {cardID: operation.targetIDs[0], operationID: operation.id},
			}));
		}
		if (operation.targetIDs.length > 1) {
			const skipped = operation.skippedCount || 0;
			const matched = operation.targetIDs.length - operation.modifiedCount - skipped;
			if (skipped) {
				//Some targets were not edited: that is a persistent outcome the
				//user has to act on (the snackbar used to count them and
				//vanish). Name them — by title while the store still has the
				//deleted card, by id otherwise — and say what did happen.
				const skippedPhrase = skipped === 1 ? 'One card no longer existed and was skipped' : `${skipped} cards no longer existed and were skipped`;
				const named = describeSkippedCards(operation.skippedIDs || [], skipped, selectRawCards(getState()));
				//Whole sentences, chosen rather than composed, so each ends in words
				//this code can vouch for (test/copy-quality).
				const reassurance = operation.modifiedCount
					? (matched ? `${matched} already matched. The other cards kept their changes.` : 'The other cards kept their changes.')
					: (matched ? `${matched} already matched. Nothing else was changed.` : 'Nothing else was changed.');
				dispatch(reportPersistentError({
					what: `${operation.modifiedCount} of ${operation.targetIDs.length} cards were edited. ${skippedPhrase}${named}.`,
					reassurance,
					dedupeKey: `multi-edit-skipped-${operation.id}`,
				}));
			} else {
				dispatch(showSnackbar(`${operation.modifiedCount} cards modified.${matched ? ` ${matched} already matched.` : ''}`, {kind: 'committed'}));
			}
		}
		dispatch(modifyCardSuccess(operation.modifiedCount, operation.targetIDs));
	} catch (err) {
		const error = err instanceof Error ? err : new Error(String(err));
		if (operation) {
			try {
				const current = readDurableMultiEdit();
				operation = current?.id === operation.id ? current : null;
			} catch { operation = null; }
		}
		const completed = operation?.nextIndex || 0;
		const total = operation?.targetIDs.length || 0;
		const detail = operation ? `${completed} of ${total} cards were processed safely; ${total - completed} remain retryable.` : 'No retryable operation was saved by this attempt.';
		const message = `Multi-edit paused. ${detail} ${error.message}`;
		if (operation) {
			operation.lastError = message;
			try { persistDurableMultiEdit(operation); } catch { /* retain the original failure */ }
		}
		//skipAlert is right ONLY when the save pill will show the failure, and
		//the pill renders only when a durable intent exists. Every throw before
		//persistDurableMultiEdit succeeded (no uid, or the persist itself
		//failing on quota) leaves `operation` null and _saveStatus 'idle' — the
		//user hits Save and nothing happens anywhere. The adjacent bulk-tag
		//path does not pass skipAlert at all; that asymmetry was the bug.
		dispatch(modifyCardFailure(new Error(message), Boolean(operation), operation ? operation.targetIDs : cards.map(card => card.id)));
		const enqueued = selectEnqueuedCards(getState());
		if (Object.values(enqueued).some(group => Object.keys(group).length)) dispatch(updateEnqueuedCards());
		if (operation) dispatch(durableMultiEditProgress(operation));
	} finally {
		if (parkedRelease) parkedRelease();
		durableMultiEditRunning = false;
		if (durableMultiEditRunSettledResolve) durableMultiEditRunSettledResolve();
		durableMultiEditRunSettled = null;
		durableMultiEditRunSettledResolve = null;
	}
};

const resumePendingDurableMultiEdit = (force = false) : ThunkSomeAction => async (dispatch, getState) => {
	if (durableMultiEditRunning || bulkTagOperationRunning || (!force && !selectDataIsFullyLoaded(getState()))) return;
	try {
		const operation = readDurableMultiEdit();
		if (!operation || operation.uid !== selectUid(getState())) return;
		//A paused overwrite conflict must never clear itself on an automatic
		//resume — those fire on every readiness edge and every `online` event,
		//which is precisely how a stale save would silently win. Only an
		//explicit user Retry (force) may ask, and only a yes proceeds.
		if (operation.lastError && operation.lastError.includes(OVERWRITE_CONFLICT_PREFIX) && !operation.overwriteAcknowledged) {
			if (!force) return;
			if (!await confirmCurrentSavedOperation({
				title: 'Replace Changed Content',
				what: 'Your pending edit will replace newer content in the affected cards.',
				detail: [operation.lastError],
				survives: 'Card fields outside this pending edit are kept.',
				verb: 'Replace content',
			}, dispatch, getState)) return;
			operation.overwriteAcknowledged = true;
			persistDurableMultiEdit(operation);
		}
		if (operation.kind !== 'single') dispatch(openMultiEditDialog(operation.targetIDs));
		await dispatch(modifyCardsWithDurableMultiEdit(
			[],
			operation.update,
			Boolean(operation.substantive),
			operation.kind || 'multi',
			operation.targetIDs,
		));
	} catch (err) {
		const error = err instanceof Error ? err : new Error(String(err));
		if (/corrupt/.test(error.message) && await confirmCurrentSavedOperation({
			title: 'Discard Saved Edit',
			what: 'The unreadable saved edit will be discarded, so its unfinished changes will no longer be retried.',
			survives: 'Changes already confirmed by the server are kept.',
			verb: 'Discard saved edit',
		}, dispatch, getState)) {
			clearDurableMultiEdit();
			return;
		}
		dispatch(modifyCardFailure(error));
	}
};

// Resume from the readiness transition itself; card delivery is not
// necessarily the last thing that makes the corpus ready (tags, permissions,
// or sections may arrive later). Also retry a paused transient failure when
// this browser comes back online.
let bulkTagResumeWatcherInstalled = false;
export const installBulkTagResumeWatcher = () => {
	if (bulkTagResumeWatcherInstalled) return;
	bulkTagResumeWatcherInstalled = true;
	//Watch the SAVE gate, not just readiness. Before the warm-boot split these
	//flipped at the same instant, so readiness was a fine proxy; now data is
	//servable ~35s before the corpus is verified, and a resume fired on
	//readiness alone is always refused. Track both edges so a pending intent
	//discharges as soon as saving is genuinely possible.
	let couldResume = selectDataIsFullyLoaded(store.getState() as State) && durableSaveEligible(store.getState() as State);
	const scheduleResume = () => setTimeout(() => {
		void store.dispatch(resumePendingBulkTagOperation());
	}, 0);
	store.subscribe(() => {
		const state = store.getState() as State;
		const ready = selectDataIsFullyLoaded(state) && durableSaveEligible(state);
		if (ready && !couldResume) scheduleResume();
		couldResume = ready;
	});
	if (couldResume) scheduleResume();
	window.addEventListener('online', () => {
		bulkTagResumeAttemptedThisPage = false;
		scheduleResume();
	});
};

//Bound one-document server reads so a failed very-large multi-edit doesn't
//turn recovery into an unbounded burst. Individual reads work for users whose
//rules permit particular unpublished cards but not an arbitrary ID query.
const FAILED_COMMIT_RECONCILIATION_CONCURRENCY = 20;

const authoritativeCardsAfterFailedCommit = async (cardIDs: CardID[]) => {
	const cards: Cards = {};
	const removedIDs: CardID[] = [];
	const failedIDs: CardID[] = [];
	//Absent on the server but still queued for creation: listed here AND in
	//failedIDs (transient), so callers can say what is actually happening.
	const creatingIDs: CardID[] = [];
	//A card whose creation is still unanswered is not on the server yet; wait
	//for the answer rather than reading its absence as a deletion.
	const pending = cardIDs.map(id => pendingCardCreates.get(id)?.settled).filter(Boolean);
	if (pending.length) await Promise.all(pending);
	//One storage read per call, and only once an absent card makes it matter.
	let queuedCreates : Set<CardID> | null = null;
	for (let index = 0; index < cardIDs.length; index += FAILED_COMMIT_RECONCILIATION_CONCURRENCY) {
		const ids = cardIDs.slice(index, index + FAILED_COMMIT_RECONCILIATION_CONCURRENCY);
		const results = await Promise.allSettled(ids.map(id => getDocFromServer(doc(db, CARDS_COLLECTION, id))));
		results.forEach((result, resultIndex) => {
			const id = ids[resultIndex];
			if (result.status === 'rejected') {
				failedIDs.push(id);
				return;
			}
			if (!result.value.exists()) {
				//Queued for creation (offline, or a commit that outlived its
				//attempt window) is transient, not deleted: the caller retries
				//later instead of skipping the edit as "no longer exists".
				if (!queuedCreates) queuedCreates = queuedCardCreateIDs();
				if (queuedCreates.has(id)) {
					failedIDs.push(id);
					creatingIDs.push(id);
				} else {
					removedIDs.push(id);
				}
				return;
			}
			//Keep the complete server document for the worker reconciliation.
			//nlp_search_tokens are intentionally ephemeral in Redux, but they are
			//the worker search index's authoritative input.
			cards[id] = {...result.value.data({serverTimestamps: 'estimate'}), id} as Card;
		});
	}
	return {cards, removedIDs, failedIDs, creatingIDs};
};

export const modifyCardsIndividually = (cards : Card[], updates : {[id : CardID] : CardDiff}, substantive = false, failOnError = false) : ThunkSomeAction => async (dispatch, getState) => {
	const state = getState();
	//The same durable-write gate as every other save path. This was the one
	//modify entry point without it (applySuggestion reaches here), so a
	//suggestion accepted during the verifying window committed against an
	//unverified corpus while Save two inches away was disabled.
	if (!durableSaveEligible(state)) {
		dispatch(modifyCardFailure(new Error(blockedError(selectCorpusStatus(state), SAVE_VERB)), undefined, []));
		return;
	}
	const startingUid = selectUid(state);
	const startingMayViewUnpublished = selectUserMayViewUnpublished(state);
	const startingScope = {uid: startingUid, mayViewUnpublished: startingMayViewUnpublished};

	if (selectCardModificationPending(state)) {
		//Was a bare console.log with no failure action, so a caller could not
		//tell a refusal from a success. applySuggestion took that silence as
		//"applied", dismissed the suggestion, and the user believed the
		//references had landed when nothing was written at all.
		dispatch(modifyCardFailure(new Error('Another card is being modified. Wait for that save to finish, then try again.'), undefined, []));
		return;
	}

	cards.forEach((card) => {
		if (!updates[card.id]) {
			//We throw even if failOnError is false because this is something that affects all cards
			throw new Error(`Missing update for ${card.id}`);
		}
	});

	dispatch(modifyCardAction(Object.keys(updates).length, Object.keys(updates)));

	const batch = new MultiBatch(db);
	let modifiedCount = 0;
	let errorCount = 0;
	const localEchoes : Cards = {};
	const echoIDsByCard: {[id: CardID]: CardID[]} = {};

	for (const card of cards) {

		if (!card || !card.id) {
			console.log('No id on card');
			if (failOnError) {
				//MODIFY_CARD was already dispatched: returning without a
				//SUCCESS/FAILURE leaves pendingModifications latched true
				//forever, silently rejecting every future save until reload.
				dispatch(modifyCardFailure(new Error('No id on card'), true, []));
				return;
			}
			continue;
		}

		const update = updates[card.id];

		//This shouldn't happen since we verified it above, but tell typescript
		//we know there's an update.
		if (!update) continue;

		batch.beginAtomicGroup(card.id);
		try {
			//Stage this card's materialized echoes separately. If validation or
			//atomic-group placement fails, none of its optimistic state may leak
			//into the successfully prepared cards.
			const cardEchoes: Cards = {};
			const modified = await modifyCardWithBatch(state, card, update, substantive, batch, cardEchoes, localEchoes, false);
			if (modified) {
				batch.endAtomicGroup();
				Object.assign(localEchoes, cardEchoes);
				echoIDsByCard[card.id] = Object.keys(cardEchoes);
				modifiedCount++;
			} else {
				batch.abortAtomicGroup();
			}
		} catch (err) {
			batch.abortAtomicGroup();
			console.warn('Couldn\'t modify card: ' + err);
			errorCount++;
			if (failOnError) {
				dispatch(modifyCardFailure(err, undefined, []));
				return;
			}
		}
	}
	if (modifiedCount > 0) {
		//The author record describes the acting user, not an individual card.
		//Writing the same hot document once per selected card made a 60k-card
		//multi-edit perform 60k redundant writes.
		batch.beginAtomicGroup();
		ensureAuthor(batch, selectUser(state) as UserInfo);
		batch.endAtomicGroup();
	}

	//Optimistic echo (worker modes only, inside echoLocalCardModifications):
	//apply the materialized post-write cards NOW, before the server ack —
	//the same latency compensation Firestore's own listeners give off mode.
	//Snapshot the pre-write cards first so a failed commit can roll back.
	let priorCards : Cards | null = null;
	if (modifiedCount > 0 && Object.keys(localEchoes).length) {
		const rawCards = selectRawCards(getState());
		priorCards = {};
		for (const id of Object.keys(localEchoes)) {
			if (rawCards[id]) priorCards[id] = rawCards[id];
		}
		await dispatch(echoLocalCardModifications(localEchoes, startingScope));
	}

	try {
		await batch.commit();
	} catch(err) {
		const currentState = getState();
		if (selectUid(currentState) !== startingUid ||
			selectUserMayViewUnpublished(currentState) !== startingMayViewUnpublished) {
			//Never replay optimistic or queued data from a more privileged auth
			//scope into the newly restricted store.
			dispatch(modifyCardFailure(new Error('Couldn\'t save card after account permissions changed: ' + err), undefined, []));
			return;
		}
		const {ambiguousIDs, failedOnlyIDs} = recoveryIDsForGroupOutcomes(
			echoIDsByCard,
			err instanceof MultiBatchCommitError ? err.succeededGroupIDs : [],
			err instanceof MultiBatchCommitError ? err.failedGroupIDs : Object.keys(echoIDsByCard),
		);

		//A failed underlying Firestore batch is atomic, so cards touched only by
		//failed groups need no billed reread. Restore them if their exact local
		//optimistic version is still current; listener-delivered versions win.
		if (priorCards && failedOnlyIDs.length) {
			const failedOnlySet = new Set(failedOnlyIDs);
			const rollbackPrior = Object.fromEntries(Object.entries(priorCards).filter(([id]) => failedOnlySet.has(id))) as Cards;
			const optimisticForComparison = Object.fromEntries(Object.entries(localEchoes)
				.filter(([id]) => failedOnlySet.has(id))
				.map(([id, card]) => [id, stripEphemeralCardFields(card)])) as Cards;
			const rollbackCards = rollbackCardsStillOptimistic(
				rollbackPrior,
				optimisticForComparison,
				selectRawCards(getState()),
				(current, optimistic) => deepEqualIgnoringTimestamps(current, optimistic) &&
					current.updated instanceof Timestamp && optimistic.updated instanceof Timestamp &&
					current.updated.isEqual(optimistic.updated),
			);
			if (Object.keys(rollbackCards).length) await dispatch(echoLocalCardModifications(rollbackCards, startingScope));
		}

		//MultiBatch may have partially succeeded. After it has fully settled,
		//only cards composed from BOTH successful and failed atomic groups are
		//uncertain. Force-read those and install exactly what the server has.
		const authoritative = await authoritativeCardsAfterFailedCommit(ambiguousIDs);
		if (selectUid(getState()) !== startingUid ||
			selectUserMayViewUnpublished(getState()) !== startingMayViewUnpublished) {
			//The authoritative reread yields too. Do not flush old queued
			//cards or install private server data in a different auth scope.
			dispatch(modifyCardFailure(new Error('Couldn\'t save card after account permissions changed: ' + err), undefined, []));
			return;
		}
		if (authoritative.failedIDs.length) {
			console.warn(`Couldn't reconcile ${authoritative.failedIDs.length} cards after a failed commit; live listeners remain the fallback.`);
		}
		//Fail FIRST: MODIFY_CARD_FAILURE zeroes the enqueue gate, so the
		//authoritative server cards below direct-apply instead of stranding
		//in the queue (where they'd sit while the worker corpus was already
		//corrected — main/worker divergence at the moment we claim to
		//install server truth).
		dispatch(modifyCardFailure(new Error('Couldn\'t save card: ' + err), undefined, []));
		//Flush anything the failed cycle stranded in the queue (including
		//the rollback echoes above, which enqueue-merged over the phantom
		//optimistic entries) BEFORE applying server truth, so server wins.
		if (Object.values(selectEnqueuedCards(getState())).some(cards => Object.keys(cards).length)) {
			dispatch(updateEnqueuedCards());
		}
		if (Object.keys(authoritative.cards).length || authoritative.removedIDs.length) {
			dispatch({
				type: RECONCILE_CARDS_AFTER_FAILED_COMMIT,
				cards: authoritative.cards,
				removedIDs: authoritative.removedIDs,
			});
			const published: Cards = {};
			const unpublished: Cards = {};
			for (const card of Object.values(authoritative.cards)) {
				const reduxCard = stripEphemeralCardFields(card);
				if (card.published) published[card.id] = reduxCard;
				else unpublished[card.id] = reduxCard;
			}
			if (Object.keys(published).length) dispatch(receiveCards(published, 'published'));
			if (Object.keys(unpublished).length) dispatch(receiveCards(unpublished, 'unpublished'));
			if (authoritative.removedIDs.length) dispatch({type: REMOVE_CARDS, cardIDs: authoritative.removedIDs});
		}
		return;
	}

	//Success is transient (snack-bar); a partial failure is not — it leaves the
	//corpus in a state the user has to go look at. That surface now exists, so
	//the modal this comment was waiting on is gone.
	if (errorCount > 0) {
		dispatch(reportPersistentError({
			what: `${errorCount} of ${modifiedCount + errorCount} cards couldn\u2019t be changed.`,
			reassurance: `${modifiedCount} were changed and saved. The rest are unchanged; the errors are in the console.`,
			dedupeKey: 'bulk-modify'
		}));
	} else if (modifiedCount > 1) dispatch(showSnackbar(`${modifiedCount} cards modified.`, {kind: 'committed'}));

	dispatch(modifyCardSuccess(modifiedCount));
};

//In worker modes the card-listener echo takes a full server round trip
//through the worker's separate connection (and its Listen stream may be
//mid-recovery), so nothing latency-compensates a just-committed write the
//way the main thread's own listeners would in off mode. This applies the
//materialized post-write cards locally, and forwards them (unstripped, so
//the worker keeps its search tokens) to the worker via the action tap so its
//corpus doesn't serve stale collections meanwhile. When the real echo
//eventually arrives, receiveCards' timestamp-ignoring dedupe drops it. No-op
//outside worker modes.
const LOCAL_ECHO_WORKER_CHUNK_SIZE = 500;

type EchoAuthScope = {uid : string, mayViewUnpublished : boolean};

//A committed array transform preserves edits from other tabs; materializing
//it onto a pre-commit whole-card snapshot does not. Reread the committed cards
//rather than reverting unrelated fields (or a later edit of the same label)
//in this tab and the worker. This costs one bounded server read per card in
//worker mode; the main-thread listener already supplies its own confirmation.
const echoCommittedCardModifications = (ids : CardID[], scope : EchoAuthScope) => async (dispatch : AppThunkDispatch, getState : () => State): Promise<void> => {
	if (!corpusWorkerOwnsCardIngestion()) return;
	const scopeStillCurrent = () => selectUid(getState()) === scope.uid &&
		selectUserMayViewUnpublished(getState()) === scope.mayViewUnpublished;
	for (let index = 0; index < ids.length; index += FAILED_COMMIT_RECONCILIATION_CONCURRENCY) {
		if (!scopeStillCurrent()) return;
		const before = getState();
		const rawBefore = selectRawCards(before);
		const queuedBefore = selectEnqueuedCards(before);
		const confirmed = await authoritativeCardsAfterFailedCommit(ids.slice(index, index + FAILED_COMMIT_RECONCILIATION_CONCURRENCY));
		if (!scopeStillCurrent()) return;
		const after = getState();
		const rawAfter = selectRawCards(after);
		const queuedAfter = selectEnqueuedCards(after);
		const echoes : Cards = {};
		for (const [id, card] of Object.entries(confirmed.cards)) {
			//A listener delivery while the reread was outstanding may be even
			//newer. Pending target-card deliveries are parked, so check both
			//the visible corpus and its queue before replacing anything.
			if (rawBefore[id] !== rawAfter[id]) continue;
			if (TypedObject.keys({...queuedBefore, ...queuedAfter}).some(key =>
				queuedBefore[key]?.[id] !== queuedAfter[key]?.[id])) continue;
			echoes[id] = card;
		}
		await dispatch(echoLocalCardModifications(echoes, scope));
	}
};

const echoLocalCardModifications = (localEchoes : Cards, expectedScope? : EchoAuthScope) => async (dispatch: AppThunkDispatch, getState : () => State): Promise<void> => {
	if (!corpusWorkerOwnsCardIngestion()) return;
	const scopeStillCurrent = () => !expectedScope || (
		selectUid(getState()) === expectedScope.uid &&
		selectUserMayViewUnpublished(getState()) === expectedScope.mayViewUnpublished
	);
	const entries = Object.entries(localEchoes);
	if (!entries.length) return;
	const published : Cards = {};
	const unpublished : Cards = {};
	for (let index = 0; index < entries.length; index += LOCAL_ECHO_WORKER_CHUNK_SIZE) {
		if (!scopeStillCurrent()) return;
		const chunk = entries.slice(index, index + LOCAL_ECHO_WORKER_CHUNK_SIZE);
		dispatch({type: ECHO_LOCAL_CARD_MODIFICATIONS, cards: Object.fromEntries(chunk)});
		for (const [, echoCard] of chunk) {
			const stripped = stripEphemeralCardFields(echoCard);
			if (echoCard.published) published[echoCard.id] = stripped;
			else unpublished[echoCard.id] = stripped;
		}
		//toWire + postMessage structured-clone this chunk synchronously. Yield
		//between chunks so a corpus-wide multi-edit cannot monopolize the UI.
		if (index + LOCAL_ECHO_WORKER_CHUNK_SIZE < entries.length) {
			await new Promise<void>(resolve => setTimeout(resolve, 0));
		}
	}
	if (!scopeStillCurrent()) return;
	if (Object.keys(published).length) dispatch(receiveCards(published, 'published'));
	if (Object.keys(unpublished).length) dispatch(receiveCards(unpublished, 'unpublished'));
	//Marked AFTER the dispatches above, so this call's own deliveries take the
	//ordinary dedupe path and only a LATER delivery — the server's
	//confirmation — consumes the mark. See awaitingServerTimestampIDs.
	for (const id of Object.keys(localEchoes)) awaitingServerTimestampIDs.add(id);
};

//Cards whose local copy carries client-materialized timestamps (an optimistic
//echo — a create or an edit), awaiting the server's authoritative stamps.
//receiveCards' timestamp-ignoring dedupe exists to drop a redundant listener
//re-delivery of an echo — but for these cards the "redundant" delivery is the
//only carrier of the REAL created/updated values, and dropping it left a
//skewed clock's card in the wrong day bucket and the wrong sort/recent
//position for the whole session. A delivery for a marked card applies even
//when only timestamps differ, and clears the mark: timestamps are authoritative
//again from then on. The worker keeps the same discipline for its corpus
//(clientClockCardIDs); this is the main-thread analog.
const awaitingServerTimestampIDs : Set<CardID> = new Set();

//These operations change metadata only. Running content finishers first is
//incorrect: an unchanged duplicate concept title can reject a tag/priority
//operation.
//Keep normal diff generation and validation, including reference validation.
const MULTI_EDIT_METADATA_FIELDS = new Set([
	'add_tags', 'remove_tags', 'auto_todo_overrides_enablements',
	'auto_todo_overrides_disablements', 'auto_todo_overrides_removals',
	'references_diff', 'published',
]);

//returns true if a modificatioon was made to the card, or false if it was a no
//op. When an error is thrown, that's an implied 'false'. If echoCards is
//provided, the locally-materialized post-write cards (the modified card plus
//any cards whose inbound links changed) are accumulated into it, so callers
//can apply them without waiting for the server echo.
export const modifyCardWithBatch = async (state : State, card : Card, rawUpdate : CardDiff, substantive : boolean, batch : MultiBatch, echoCards? : Cards, priorEchoCards? : Cards, ensureAuthorForCard = true, explicitFieldsOnly = false, skipAudit = false) : Promise<boolean> => {

	//If there aren't any updates to a card, that's OK. This might happen in a
	//multiModify where some cards already have the items, for example.
	if (!cardDiffHasChanges(rawUpdate)) return false;

	const user = selectUser(state);

	if (!user) {
		throw new Error('No user');
	}

	//The local permission check is derived from Redux (selectCardIDsUserMayEdit
	//is a projection over selectRawCards), so a card this tab does not HOLD reads
	//as "not allowed" no matter what the user's permissions actually are. A
	//durable multi-edit resumed for a card the corpus has not loaded therefore
	//failed with "User isn't allowed to edit the given card" — permanently, since
	//the record survives and every automatic resume repeats it, disabling Edit
	//throughout.
	//
	//The sibling bulk-label path already resolved this the same way (see the
	//chunk loop above): cards present in Redux get the local check, and cards
	//read authoritatively from the server are enforced by the security rules at
	//commit. That is not a weakening — rules are the actual authority, and the
	//worst case here is a batch the server rejects instead of a dead end the
	//user cannot clear.
	const rawCardsForPermissionCheck = selectRawCards(state);
	if (rawCardsForPermissionCheck[card.id] && !selectCardIDsUserMayEdit(state)[card.id]) {
		throw new Error('User isn\'t allowed to edit the given card');
	}

	const metadataOnly = explicitFieldsOnly && Object.keys(rawUpdate).every(field => MULTI_EDIT_METADATA_FIELDS.has(field));
	let update = metadataOnly
		? generateCardDiff(card, cardFromDiff(card, rawUpdate), true)
		: await generateFinalCardDiff(state, card, rawUpdate);
	// A dialog multi-edit promises to touch only the fields the user selected.
	// Content edits still run card-type finishers, but derived edits to
	// unrelated fields (notably quote titles)
	// must not leak into a label, TODO, reference, or publication operation.
	if (explicitFieldsOnly) {
		update = Object.fromEntries(TypedObject.entries(update).filter(([field]) => field in rawUpdate)) as CardDiff;
	}
	//Finalization removes redundant set-like changes (for example, adding a
	//tag the card already has). Do not create audit entries or bump `updated`
	//for a true no-op.
	if (!cardDiffHasChanges(update)) return false;

	const updateObject = {
		...update,
		batch: batch.batchID || '',
		substantive: substantive,
		timestamp: serverTimestamp()
	};

	//validateDiff might throw, but that's OK, because we also throw
	const sectionUpdated = validateCardDiff(state, card, update);

	const cardUpdateObject = applyCardDiff(card, update);
	// Preserve unrelated concurrent set/map edits. The generic diff materializer
	// normally emits the complete tags array / TODO override map; multi-edit
	// intentions are safely expressible as Firestore transforms and dotted
	// fields. Mixed tag removals/additions are emitted as two ordered writes in
	// the same atomic batch below, rather than replacing the whole array.
	//
	// The WRITE and the ECHO want opposite things from a tag change. The write
	// must be a transform (a stale complete array would clobber a concurrent tag
	// edit from another device); the echo must be a real array (a FieldValue in
	// card.tags throws in every consumer that iterates it). The mixed branch
	// below always understood this — it kept cardUpdateObject intact and
	// stripped `tags` from the write. The pure add/remove case did the opposite,
	// overwriting cardUpdateObject.tags with the sentinel that then reached
	// Redux, and that same object also fed the NLP fingerprint computed from
	// tempUpdatedCard below. So cardUpdateObject now stays materialized in every
	// branch, and the transform is applied to a copy at write time.
	const hasMixedTagChanges = Boolean(update.add_tags?.length && update.remove_tags?.length);
	let tagWriteTransform : FirestoreLeafValue | undefined = undefined;
	if (update.add_tags?.length && !update.remove_tags?.length) tagWriteTransform = arrayUnionSentinel(...update.add_tags);
	if (update.remove_tags?.length && !update.add_tags?.length) tagWriteTransform = arrayRemoveSentinel(...update.remove_tags);
	if (update.auto_todo_overrides_enablements?.length || update.auto_todo_overrides_disablements?.length || update.auto_todo_overrides_removals?.length) {
		delete cardUpdateObject.auto_todo_overrides;
		for (const todo of update.auto_todo_overrides_enablements || []) cardUpdateObject[`auto_todo_overrides.${todo}`] = true;
		for (const todo of update.auto_todo_overrides_disablements || []) cardUpdateObject[`auto_todo_overrides.${todo}`] = false;
		for (const todo of update.auto_todo_overrides_removals || []) cardUpdateObject[`auto_todo_overrides.${todo}`] = deleteField();
	}
	cardUpdateObject.updated = serverTimestamp();
	if (substantive) cardUpdateObject.updated_substantive = serverTimestamp();

	//Generate NLP tokens if content fields have changed
	const contentFieldsChanged = update.title !== undefined ||
			update.body !== undefined ||
			update.commentary !== undefined ||
			update.subtitle !== undefined ||
			update.title_alternates !== undefined ||
			update.external_link !== undefined;

	if (contentFieldsChanged) {
		//Create a temporary updated card for NLP processing
		const tempUpdatedCard = applyCardFirebaseUpdate(card, cardUpdateObject);

		//The stored NLP fields, from the one shared implementation that the
		//admin tools (cutover, token migration) also write with.
		Object.assign(cardUpdateObject, nlpStorageFieldsForCard(tempUpdatedCard));
		cardUpdateObject.nlp_source_fingerprint = nlpSourceFingerprintForCard(tempUpdatedCard);
	}

	//A prior card in this multi-edit may already have changed this card's
	//inbound references. Compose the visible echo on top of that state while
	//the Firestore transforms themselves remain queued independently.
	const updatedCard = applyCardFirebaseUpdate(priorEchoCards?.[card.id] || card, cardUpdateObject);
	const inboundUpdates = inboundLinksUpdates(card.id, card, updatedCard);

	if (echoCards) {
		echoCards[card.id] = updatedCard;
		const rawCards = selectRawCards(state);
		for (const [otherCardID, otherCardUpdate] of TypedObject.entries(inboundUpdates)) {
			//Base each materialization on any echo already accumulated this
			//batch, so successive updates touching the same card compose.
			const base = echoCards[otherCardID] || priorEchoCards?.[otherCardID] || rawCards[otherCardID];
			if (!base) continue;
			echoCards[otherCardID] = applyCardFirebaseUpdate(base, otherCardUpdate);
		}
	}

	const cardRef = doc(db, CARDS_COLLECTION, card.id);
	//Every caller of this planner needs the same atomic content check,
	//including suggestions and maintenance, not only durable editor saves.
	batch.protectCardContent(cardRef, card);

	const updateRef = doc(cardRef, CARD_UPDATES_COLLECTION, `${batch.batchID}-${card.id}`);

	if (!skipAudit) batch.set(updateRef, updateObject);
	if (hasMixedTagChanges) {
		// Keep cardUpdateObject intact for the materialized local/worker card
		// above, but never send its stale complete tags array to Firestore.
		const cardWriteObject = {...cardUpdateObject};
		delete cardWriteObject.tags;
		batch.update(cardRef, cardWriteObject);
		batch.update(cardRef, {tags: arrayRemoveSentinel(...(update.remove_tags || [])), updated: serverTimestamp()});
		batch.update(cardRef, {tags: arrayUnionSentinel(...(update.add_tags || [])), updated: serverTimestamp()});
	} else if (tagWriteTransform !== undefined) {
		// One write, exactly as before: substituting the transform for the
		// materialized array here rather than adding a second update keeps the
		// per-card operation count (and therefore MultiBatch's atomic-group
		// sizing) unchanged.
		batch.update(cardRef, {...cardUpdateObject, tags: tagWriteTransform});
	} else {
		batch.update(cardRef, cardUpdateObject);
	}

	for (const [otherCardID, otherCardUpdate] of TypedObject.entries(inboundUpdates)) {
		const ref = doc(db, CARDS_COLLECTION, otherCardID);
		batch.update(ref, otherCardUpdate);
	}

	if (ensureAuthorForCard) ensureAuthor(batch, user);

	if (sectionUpdated) {
		//Need to update the section objects too.
		const newSection = cardUpdateObject.section;
		if (newSection) {
			const newSectionRef = doc(db, SECTIONS_COLLECTION, newSection);
			const newSectionUpdateRef = doc(newSectionRef, SECTION_UPDATES_COLLECTION, `${batch.batchID}-${card.id}-add`);
			const newSectionObject = {
				cards: arrayUnion(card.id),
				updated: serverTimestamp()
			};
			const newSectionUpdateObject = {
				timestamp: serverTimestamp(),
				add_card: card.id
			};
			batch.update(newSectionRef, newSectionObject);
			if (!skipAudit) batch.set(newSectionUpdateRef, newSectionUpdateObject);
		}
		const oldSection = card.section;
		if (oldSection) {
			const oldSectionRef = doc(db, SECTIONS_COLLECTION, oldSection);
			const oldSectionUpdateRef = doc(oldSectionRef, SECTION_UPDATES_COLLECTION, `${batch.batchID}-${card.id}-remove`);
			const oldSectionObject = {
				cards: arrayRemove(card.id),
				updated: serverTimestamp()
			};
			const oldSectionUpdateObject = {
				timestamp: serverTimestamp(),
				remove_card: card.id
			};
			batch.update(oldSectionRef, oldSectionObject);
			if (!skipAudit) batch.set(oldSectionUpdateRef, oldSectionUpdateObject);
		}
	}

	if (update.add_tags && update.add_tags.length) {
		//Note: similar logic is replicated in createForkedCard
		for (const tagName of update.add_tags) {
			const tagRef = doc(db, TAGS_COLLECTION, tagName);
			// Date.now() alone collides for many cards prepared in the same
			// millisecond, silently overwriting tag history. Operation + card is
			// unique and stable for this logical batch.
			const tagUpdateRef = doc(tagRef, TAG_UPDATES_COLLECTION, `${batch.batchID}-${card.id}-add`);
			const newTagObject = {
				cards: arrayUnion(card.id),
				updated: serverTimestamp()
			};
			const newTagUpdateObject = {
				timestamp: serverTimestamp(),
				add_card: card.id
			};
			batch.update(tagRef, newTagObject);
			if (!skipAudit) batch.set(tagUpdateRef, newTagUpdateObject);
		}
	}

	if (update.remove_tags && update.remove_tags.length) {
		for (const tagName of update.remove_tags) {
			const tagRef = doc(db, TAGS_COLLECTION, tagName);
			const tagUpdateRef = doc(tagRef, TAG_UPDATES_COLLECTION, `${batch.batchID}-${card.id}-remove`);
			const newTagObject = {
				cards: arrayRemove(card.id),
				updated: serverTimestamp()
			};
			const newTagUpdateObject = {
				timestamp: serverTimestamp(),
				remove_card: card.id
			};
			batch.update(tagRef, newTagObject);
			if (!skipAudit) batch.set(tagUpdateRef, newTagUpdateObject);
		}
	}

	return true;

};

//beforeID is the ID of hte card we should place ourselves immediately before.
export const reorderCard = (cardID : CardID, otherID: CardID, isAfter : boolean) : ThunkSomeAction => async (dispatch, getState) => {

	const state = getState();
	const scope = {uid: selectUid(state), mayViewUnpublished: selectUserMayViewUnpublished(state)};

	if (!cardID) {
		console.log('That card isn\'t valid');
		return;
	}

	if (cardID == otherID) {
		console.log('Dropping into the same position it is now, which is a no op');
		return;
	}

	if (!selectUserMayReorderActiveCollection(state)) {
		console.log('Reordering the current collection is not allowed');
		return;
	}

	//A reorder's new sort_order is computed from the two neighbors in the
	//LOCAL corpus — the same partial-corpus ordering hazard that gates
	//creation — and this path used to slip past every sync gate because it
	//commits its own batch directly. Refuse with the shared reason instead of
	//silently persisting an order computed against an unverified corpus.
	if (!durableSaveEligible(state)) {
		dispatch(modifyCardFailure(new Error(blockedError(selectCorpusStatus(state), REORDER_VERB)), undefined, []));
		return;
	}

	const collectionDescription = selectActiveCollectionDescription(state);

	if (collectionDescription.sortReversed) isAfter = !isAfter;

	const newSortOrder = getSortOrderImmediatelyAdjacentToCard(state, otherID, !isAfter);

	if (sortOrderIsDangerous(newSortOrder)) {
		console.warn('Dangerous sort order proposed: ', newSortOrder, ' See issue #199');
		return;
	}

	dispatch(reorderStatus(true));

	const batch = new MultiBatch(db);
	const update = {
		sort_order: newSortOrder,
	};

	const cards = selectCards(state);
	const card = cards[cardID];

	const localEchoes : Cards = {};

	//The await matters: modifyCardWithBatch queues its writes after its first
	//internal await, so an un-awaited call commits an EMPTY batch and the
	//reorder silently never persists. The try matters too: a throw from
	//inside (permission check, diff validation) would otherwise leave
	//pendingReorder latched true forever.
	try {
		await modifyCardWithBatch(state, card, update, false, batch, localEchoes);
		if (selectUid(getState()) !== scope.uid ||
			selectUserMayViewUnpublished(getState()) !== scope.mayViewUnpublished) {
			throw new Error('Reorder paused after account permissions changed.');
		}
		await batch.commit();
	} catch(err) {
		console.warn(err);
		dispatch(reorderStatus(false));
		return;
	}
	dispatch(reorderStatus(false));

	//In off mode firestore's latency compensation tells the store
	//automatically; in worker modes apply the local echo ourselves (see
	//modifyCardsIndividually).
	await dispatch(echoCommittedCardModifications(Object.keys(localEchoes), scope));
};

const setPendingSlug = (slug : Slug) : SomeAction => {
	return {
		type:SET_PENDING_SLUG,
		slug
	};
};

const addLegalSlugToCard = (cardID : CardID, legalSlug : Slug, setName? : boolean) : Promise<void> => {
	//legalSlug must already be verified to be legal.
	const batch = new MultiBatch(db);
	const cardRef = doc(db, CARDS_COLLECTION, cardID);
	const update : CardUpdate = {
		slugs: arrayUnion(legalSlug),
		updated: serverTimestamp(),
	};
	if (setName) update.name = legalSlug;
	batch.update(cardRef, update);
	return batch.commit();
};

export const addSlug = (cardId : CardID, newSlug : Slug) : ThunkSomeAction => async (dispatch, getState) => {
 
	newSlug = normalizeSlug(newSlug);

	if (!newSlug) {
		console.log('Must provide a legal slug');
		return;
	}

	const state = getState();
	const editingCard = selectEditingCard(state);
	if (!editingCard) throw new Error('No editing card');
	const isEditingCard = editingCard.id == cardId;

	//slugLegal is a http callable, and it might take multiple seconds if the
	//cloud function is cold.
	dispatch(setPendingSlug(newSlug));

	let result;
	try {
		result = await slugLegal(newSlug);
	} catch(err) {
		dispatch(setPendingSlug(''));
		console.warn(err);
		return;
	}

	if (!result.legal) {
		//result.reason is composed for the user and names the actual rule that
		//was broken, so it IS the message.
		dispatch(showSnackbar(`That slug can\u2019t be added: ${result.reason}`, {kind: 'refused'}));
		dispatch(setPendingSlug(''));
		return;
	}

	await addLegalSlugToCard(cardId, newSlug, false);

	dispatch(setPendingSlug(''));

	if (isEditingCard) {
		//We're editing this card, update it in the state.
		dispatch(slugAdded(newSlug));
	}

};

//NOTE: callers must establish selectDataIsFullyLoaded THEMSELVES before
//trusting a false answer from this. It still returns true when data is not
//loaded — refusing is the safe default, since the reserved-name list is
//incomplete until sections arrive — but "true" then means "cannot tell", not
//"reserved", and a caller that reports it as "reserved" tells the user
//something false about a name that may be perfectly fine.
const reservedCollectionName = (state : State, name : string) : boolean => {

	if (!selectDataIsFullyLoaded(state)) {
		console.warn('Sections not loaded');
		return true;
	}

	if (name == SORT_URL_KEYWORD) return true;
	if (name == KEY_CARD_ID_PLACEHOLDER) return true;
	if (isNewCardIDPlaceholder(name)) return true;

	//Filters already contains section names if data is fully loaded.
	const filters = selectFilters(state) || {};

	const keys = [...Object.keys(filters), ...Object.keys(INVERSE_FILTER_NAMES), ...SET_NAMES, ...Object.keys(CONFIGURABLE_FILTER_URL_PARTS)];

	for (const key of keys) {
		if (name == key) return true;
	}
	return false;
};

//D19: the densest silent-refusal cluster in the app. EIGHT ways to fail, all
//of them console.warn-and-return, so an admin who types a reserved word, or a
//name that normalizes to nothing, or one that already exists, sees the two
//prompts close and then absolutely nothing happen. Every one of them is a
//refusal the person can act on once they are told, which is what makes the
//silence indefensible rather than merely unhelpful.
//
//They share one dedupe key: it is one attempt, and only one of these can fire.
//WHY THESE GET A MESSAGE AND SOME OTHER console.warn GUARDS DO NOT.
//
//Creating a card is bound to a keyboard shortcut (Cmd-M, Shift-Cmd-M for
//working notes), and a shortcut has NO DISABLED STATE. A button greys out and
//carries its reason in a tooltip — which is exactly why editingStart's
//save-still-finishing guard deliberately stays quiet, and why it should. A
//keypress has none of that: press Cmd-M without permission and the app does
//nothing at all, indistinguishable from a key that was never bound.
//
//So the rule applied here: a refusal reachable by a SHORTCUT must speak. One
//reachable only through a control that is already disabled-with-reason need
//not. An invariant guard that only a programming error can trip should not —
//a message there is noise aimed at someone who cannot act on it.
//A section's human title, falling back to its id only if the section is not
//loaded. The copy used to quote the SectionID directly — a slug the person
//never chose and may never have seen, which is the same HS-1.4 mistake that was
//deliberately avoided one screen away for the tag start-card id.
const sectionName = (state : State, section : SectionID) : string => {
	const entry = selectSections(state)[section];
	return entry && entry.title ? entry.title : section;
};

const refuseCardCreation = (dispatch : AppThunkDispatch, message : string) : void => {
	dispatch(showSnackbar(message, {kind: 'refused', dedupeKey: 'create-card'}));
};

const refuseTag = (dispatch : AppThunkDispatch, message : string) : void => {
	dispatch(showSnackbar(message, {kind: 'refused', dedupeKey: 'create-tag'}));
};

export const createTag = (name : TagID, displayName : string) : ThunkSomeAction => async (dispatch, getState) => {

	//Captured BEFORE normalizeSlug rewrites it, so the "that normalized to
	//nothing" message can quote what was actually typed.
	const typedName = name;

	if (!name) {
		refuseTag(dispatch, 'A tag needs a short name.');
		return;
	}

	name = normalizeSlug(name);

	//STRUCTURAL CHECKS FIRST, because they need nothing loaded to answer. The
	//original order asked "is this reserved?" before "is this even a name?",
	//which meant a user who typed "!!!" was told to wait for sections to load
	//and then, once they had, that their name was reserved — two misleading
	//answers in a row to a question that could have been settled immediately.
	if (!name) {
		refuseTag(dispatch, `“${typedName}” has no letters or numbers in it, so it can\u2019t be a tag name.`);
		return;
	}

	if (!displayName) {
		//This said "No short name provided", which is the message for a
		//different field — it is the DISPLAY name that is missing here.
		refuseTag(dispatch, 'A tag needs a display name as well as a short name.');
		return;
	}

	const state = getState();

	//BEFORE the reserved check, because that check answers "true" for both
	//"reserved" and "I cannot tell yet", and reporting the second as the first
	//tells the user their name is taken when it may be entirely available.
	if (!selectDataIsFullyLoaded(state)) {
		refuseTag(dispatch, 'The sections are still loading, so tag names can\u2019t be checked yet. Try again in a moment.');
		return;
	}

	if (reservedCollectionName(state, name)) {
		refuseTag(dispatch, `“${name}” is a reserved word, so it can\u2019t be a tag name.`);
		return;
	}

	const user = selectUser(state);

	if (!user) {
		refuseTag(dispatch, 'You have to be signed in to create a tag.');
		return;
	}

	if (!selectUserIsAdmin(state)) {
		refuseTag(dispatch, 'Only an admin can create tags.');
		return;
	}

	const tagRef = doc(db, TAGS_COLLECTION, name);

	const tag = await getDoc(tagRef);

	if (tag.exists()) {
		refuseTag(dispatch, `A tag called “${name}” already exists.`);
		return;
	}

	const startCardId = 'tag-' + name;
	const startCardRef = doc(db, CARDS_COLLECTION, startCardId);

	const card = await getDoc(startCardRef);

	if (card.exists()) {
		//Not "a card with that id exists" — the id is derived, so the person
		//never chose it and cannot act on being told about it. What they can act
		//on is picking a different short name.
		refuseTag(dispatch, `Something already uses the name “${name}”, so pick a different short name.`);
		return;
	}

	//Randomly pick a tag color to start with. If an admin wants to edit it they
	//can just edit it by hand in the DB.
	const color = TAG_COLORS[Math.floor(Math.random() * TAG_COLORS.length)];

	const batch = new MultiBatch(db);

	batch.set(tagRef, {
		cards: [],
		start_cards: [startCardId],
		title:displayName,
		updated: serverTimestamp(),
		color: color,
	});

	const cardObject = defaultCardObject(startCardId, user, '', 'section-head', selectSortOrderForGlobalAppend(state));
	cardObject.title = displayName;
	cardObject.subtitle = displayName + ' is a topical tag';
	cardObject.published = true;

	batch.set(startCardRef, cardObject);

	//Awaited, with the failure surfaced. Fire-and-forget meant a rejected
	//commit was an unhandled promise rejection the user never saw: the tag
	//simply did not exist afterwards, with no error and nothing in the save
	//pill (this path writes no durable intent, so durableCardMutationPending
	//never sees it). This is the one multi-edit dialog operation that was not
	//covered by either durable executor.
	try {
		await batch.commit();
	} catch (err) {
		dispatch(modifyCardFailure(err instanceof Error ? err : new Error(String(err)), undefined, []));
		return;
	}
	dispatch(tagAdded(name));

};

//This omits fields that are already covered in defaultCardObject's arguments
const CARD_FIELDS_TO_COPY_ON_FORK : Partial<Record<keyof Card, true>> = {
	permissions: true,
	title: true,
	body: true,
	references_info: true,
	references: true,
	font_size_boost: true,
	notes: true,
	todo: true,
	tags: true,
};

//exported entireoly for initialSetUp in maintence.js
export const defaultCardObject = (id : CardID, user : UserInfo, section : SectionID, cardType : CardType, sortOrder : number) : Card => {
	return {
		id : '?DEFAULT-INVALID-ID?',
		created: serverTimestampSentinel(),
		updated: serverTimestampSentinel(),
		author: user.uid,
		permissions: {
			[PERMISSION_EDIT_CARD]: [],
		},
		collaborators: [],
		updated_substantive: serverTimestampSentinel(),
		updated_message: serverTimestampSentinel(),
		star_count: 0,
		star_count_manual: 0,
		tweet_favorite_count: 0,
		tweet_retweet_count: 0,
		thread_count: 0,
		thread_resolved_count: 0,
		sort_order: sortOrder,
		title: '',
		section: section,
		body: '',
		references: {},
		references_info: {},
		references_inbound: {},
		references_info_inbound: {},
		flags: {},
		font_size_boost: {},
		card_type: cardType,
		notes: '',
		todo: '',
		slugs: [],
		name: id,
		tags: [],
		published: false,
		images: [],
		auto_todo_overrides: {},
		last_tweeted: Timestamp.fromDate(new Date(0)),
		tweet_count: 0
	};
};

//Matches MAX_QUEUED_INTENTS in the aux queue, less headroom for whatever else
//is already queued.
const MAX_BULK_IMPORT_CARDS = 200;

//Imported bodies have no titles yet, so outcome reports identify them by a
//text snippet (#758).
const bodySnippet = (body : string) : string => {
	const text = body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
	return text.length > 80 ? text.slice(0, 77) + '…' : text;
};

export const bulkCreateWorkingNotes = (bodies : string[], flags? : CardFlags) : ThunkSomeAction => async (dispatch, getState) => {
	//A focused Import button can be activated again before (or behind) its
	//pending render. Reentry would create fresh IDs for the same pasted bodies.
	if (getState().bulkImport?.pending) return;

	//Creation is durable now (a card-create intent per card), but the gate stays:
	//sort order is computed from the local corpus, so creating against a
	//partial one produces wrong ordering that no replay can repair.
	if (!durableSaveEligible(getState())) {
		dispatch(modifyCardFailure(new Error(blockedError(selectCorpusStatus(getState()), IMPORT_VERB)), undefined, []));
		return;
	}
	const WORKING_NOTES_CONFIG = CARD_TYPE_CONFIGURATION['working-notes'];
	//Sanity check that working-notes is configured in a way we expect.
	if (!WORKING_NOTES_CONFIG) throw new Error('No working notes config');
	if (WORKING_NOTES_CONFIG.publishedByDefault) throw new Error('Working notes are not published by default');
	if (!WORKING_NOTES_CONFIG.orphanedByDefault) throw new Error('Working notes are not orphaned by default');

	if (bodies.length == 0) return;
	//Refuse an oversized paste HERE, where the user chose the bodies, rather
	//than after the spinner: the whole group must be durable before the first
	//attempt, so the queue's peak IS the group.
	if (bodies.length > MAX_BULK_IMPORT_CARDS) {
		dispatch({type: BULK_IMPORT_FAILURE, error: `That is ${bodies.length} cards, more than the ${MAX_BULK_IMPORT_CARDS} that can be safely queued at once. Import it in smaller batches.`});
		return;
	}

	const state = getState();
	if (!selectUserMayCreateCard(state)) throw new Error('User may not create cards');

	const user = selectUser(state);
	if (!user) throw new Error('No user');

	dispatch({
		type: BULK_IMPORT_PENDING,
		uid: user.uid
	});
	const sessionIsCurrent = bulkImportSessionIsCurrent(getState);
	//The two phases the code has always had but never named (#758): commit
	//(write acked by the durable queue) and arrival (card echoed back into
	//THIS tab). The one-per-second trickle is arrival, and it is not
	//misbehavior; naming it stops it reading as a stall.
	let committedCount = 0;
	let arrivedCount = 0;
	const reportProgress = () => {
		if (sessionIsCurrent()) dispatch({type: BULK_IMPORT_PROGRESS, progress: {total: bodies.length, committed: committedCount, arrived: arrivedCount}});
	};
	reportProgress();

	const ids : CardID[] = [];
	//One durable intent per card rather than one batch for all of them. A bulk
	//import that dies halfway used to lose every card; now the survivors
	//replay on the next boot. Working-notes cards are independent — no
	//section, no tags, no inbound links — so there is nothing atomic to break.
	const intents = [];

	let sortOrder = selectSortOrderForGlobalAppend(state);

	//One shared timestamp for the whole group, stamped client-side: an import
	//is one user action at one moment. Before per-card durable intents
	//(eedeed8e), the single MultiBatch gave every card an identical server
	//timestamp, so sort/recent's comparator tied and fell through to the base
	//set's sort_order order — putting the first pasted body on top. Separate
	//intents get separate (and, under bounded-concurrency commits, jittered)
	//server times, which reversed imports under sort/recent and broke them
	//into second-sized blocks (#761). Stamping the recency- and
	//creation-driving fields with one shared timestamp restores the tie
	//deterministically, even across a crash-and-replay. `updated` must stay a
	//server timestamp: the create rule requires it (bumpsUpdated) and
	//watermark delta sync keys on it.
	//
	//The accepted cost: these three fields are client-clock attested, so a
	//machine with a skewed clock buckets the whole import into the wrong day
	//under created/updated date filters, and a fast clock parks it above
	//genuinely newer edits under sort/recent until wall time catches up.
	//Bounded to bulk imports; within-group order is correct regardless of
	//skew. The pre-durable behavior (one batch, one server timestamp) had no
	//skew but is unreachable now that each card is a separate durable intent
	//committed concurrently — separate serverTimestamps can never tie.
	const importTimestamp = Timestamp.now();

	for (const body of bodies) {
		const id = newID();
		if (sortOrderIsDangerous(sortOrder)) {
			console.warn('Dangerous sort order proposed: ', sortOrder, sortOrder / Number.MAX_VALUE, ' See issue #199');
			//Returning here used to leave BULK_IMPORT_PENDING latched, and the
			//dialog scrimmed and inert until it was closed and reopened.
			dispatch({type: BULK_IMPORT_FAILURE, error: 'Could not compute a safe order for these cards. See issue #199.'});
			return;
		}
		const obj = defaultCardObject(id, user, '', 'working-notes', sortOrder);
		obj.created = importTimestamp;
		obj.updated_substantive = importTimestamp;
		obj.updated_message = importTimestamp;
		obj.body = body;
		if (flags) obj.flags = {...flags};
		intents.push(makeAuxWriteIntent(user.uid, 'card-create', id, '', {
			kind: 'card-create',
			card: persistableCard(obj),
			section: '',
			sectionUpdateKey: '',
			serverTimestampFields: serverTimestampFieldsOf(obj),
			//Only the first intent of the group carries the author write.
			skipAuthor: intents.length > 0,
		}));
		ids.push(id);
		sortOrder -= DEFAULT_SORT_ORDER_INCREMENT;
	}

	const firstID = ids[0];

	//Tell card-view to expect a new card to be loaded, so the machinery to wait
	//for the new cards works.
	dispatch({
		//Only the first id: this is card-view's "a new card is coming" hint, not
		//the completeness gate. The gate is the Promise.allSettled below, which
		//waits for every card.
		type: EXPECT_NEW_CARD,
		ID: firstID,
		cardType: 'working-notes',
		navigate: false
	});

	let outcomes : AuxWriteOutcome[];
	try {
		//One storage write for the whole group, then bounded-concurrency
		//commits. Serializing them turned a single batched import into N round
		//trips — minutes for a large paste — and persisting them one at a time
		//meant a stall on the first card lost every card after it.
		outcomes = await runDurableAuxWrites(intents, undefined, (_index, outcome) => {
			if (outcome !== 'committed') return;
			committedCount++;
			reportProgress();
		});
	} catch (err) {
		if (!sessionIsCurrent()) return;
		dispatch({type: BULK_IMPORT_FAILURE, error: err instanceof Error ? err.message : String(err)});
		dispatch({type: EXPECTED_NEW_CARD_FAILED});
		return;
	}
	if (!sessionIsCurrent()) return;
	//A 'queued' outcome is a deadline snapshot, not a verdict: a slow first
	//ack can pin it on EVERY card of a small group moments before they all
	//commit (a group no larger than the queue's concurrency drains in one
	//beat, so no sibling settlement arrives in time to extend or correct it).
	//Acting on the labels here reported created cards as failures and dropped
	//them from the selection. Arrival through the listener is ground truth —
	//a card that arrives exists, whatever its label said — so the selection
	//invariant (every created card is selected) keys on arrivals: wait on
	//everything not discarded, and report as unavailable only what still has
	//not arrived by the deadline below.
	//The per-outcome callback reports RACED outcomes; the returned array has
	//been through the correction pass (an attempt that timed out early but
	//since committed). Re-sync the headline number at the phase boundary so
	//a small import whose acks were serialized does not display "0 of N
	//created" while all N arrive (#758 review).
	committedCount = outcomes.filter(outcome => outcome === 'committed').length;
	reportProgress();
	const queuedCount = outcomes.filter(outcome => outcome === 'queued').length;
	if (queuedCount) console.warn(`${queuedCount} of ${outcomes.length} imported cards did not confirm before the deadline; queued for replay. Waiting to see whether they arrive anyway.`);
	const candidateIDs = ids.filter((_, index) => outcomes[index] !== 'discarded');
	if (!candidateIDs.length) {
		//Discards are permanent failures; the queue has already reported each
		//one loudly (reportDiscardedIntent).
		dispatch({type: BULK_IMPORT_FAILURE, error: 'These cards could not be created.'});
		dispatch({type: EXPECTED_NEW_CARD_FAILED});
		return;
	}
	if (!outcomes.some(outcome => outcome === 'committed') && typeof navigator !== 'undefined' && navigator.onLine === false) {
		dispatch(clearSelectedCards());
		dispatch(doSelectCards(candidateIDs));
		//Nothing committed and the browser KNOWS it is offline: nothing can
		//arrive, so the arrival wait below would only freeze the scrimmed,
		//cancel-less dialog for its full deadline. onLine === false is
		//trustworthy in that direction (recordFailure makes the same
		//"merely offline" distinction); when it is true-but-wrong we simply
		//take the bounded wait, which is the safe default.
		//A calm OUTCOME, not a red failure (#758): nothing is lost — every
		//card is durably queued and replays when the connection recovers.
		//Leading with a failure verb here is what made a healthy offline
		//import read as data loss.
		dispatch({type: BULK_IMPORT_OUTCOME, outcome: {
			createdCount: 0,
			queuedCount: candidateIDs.length,
			discardedCount: outcomes.filter(outcome => outcome === 'discarded').length,
			unarrivedCount: 0,
			queuedBodies: bodies.filter((_, index) => outcomes[index] !== 'discarded').map(bodySnippet),
			discardedBodies: bodies.filter((_, index) => outcomes[index] === 'discarded').map(bodySnippet),
		}});
		dispatch({type: EXPECTED_NEW_CARD_FAILED});
		return;
	}

	//WAIT FOR ALL OF THEM, not just the first. The old code waited on ids[0]
	//and justified it with "they'll all come back in one batch anyway" — which
	//is not true and was never true: the cards are committed with bounded
	//concurrency, so card 1 is typically back through the worker's delta
	//listener long before card 100 has even been written, and that first await
	//then returns instantly. Handing control back there selected 100 cards
	//while ~half of them were still in flight, which is the state Edit All
	//Cards used to break in. (One measurement, emulator, 100-card import:
	//~50 outstanding at hand-back, all present ~1.8s later. Indicative of the
	//shape, not a budget.)
	//
	//allSettled, not all: a card that never arrives must not discard the ones
	//that did. The waiters all start together, so their shared timeout is an
	//aggregate deadline — and it is a UX budget, not a sync budget. The import
	//dialog is scrimmed and inert for the whole wait, so the default 60s would
	//trade a two-second race for a minute-long freeze whenever ONE card is slow
	//(measured: 60.5s with a single card withheld). A card that lands after the
	//deadline stays selected by ID. The multi-edit action refuses an incomplete
	//selection until it arrives, rather than permanently excluding a slow card
	//from the tags/priority the user applies to the imported bundle.
	const arrivals = await Promise.allSettled(candidateIDs.map(id => waitForCardToExist(id, BULK_IMPORT_ARRIVAL_TIMEOUT_MS).then(card => {
		arrivedCount++;
		reportProgress();
		return card;
	})));
	if (!sessionIsCurrent()) return;
	const arrivedIDs = candidateIDs.filter((_, index) => arrivals[index].status === 'fulfilled');
	const missingIDs = new Set(candidateIDs.filter((_, index) => arrivals[index].status !== 'fulfilled'));
	//The two ways a card can be missing get different advice. A card whose
	//write was QUEUED and which never arrived is waiting on the connection:
	//it replays automatically. A card whose write COMMITTED but which has not
	//synced back is safe on the server and just late reaching this tab.
	const missingQueued = ids.filter((id, index) => missingIDs.has(id) && outcomes[index] === 'queued').length;
	const missingCommitted = missingIDs.size - missingQueued;
	dispatch(clearSelectedCards());
	dispatch(doSelectCards(candidateIDs));
	if (!arrivedIDs.length) {
		//Nothing came back at all. Clear the expectation latch too, as every
		//sibling failure path here does. When every missing card is merely
		//QUEUED this is the offline story told calmly (#758); a card that
		//COMMITTED and still did not arrive is the one genuinely alarming
		//case, and keeps the error surface with the real reason.
		if (!missingCommitted) {
			dispatch({type: BULK_IMPORT_OUTCOME, outcome: {
				createdCount: 0,
				queuedCount: missingQueued,
				discardedCount: outcomes.filter(outcome => outcome === 'discarded').length,
				unarrivedCount: 0,
				queuedBodies: bodies.filter((_, index) => missingIDs.has(ids[index]) && outcomes[index] === 'queued').map(bodySnippet),
				discardedBodies: bodies.filter((_, index) => outcomes[index] === 'discarded').map(bodySnippet),
			}});
			dispatch({type: EXPECTED_NEW_CARD_FAILED});
			return;
		}
		const firstRejection = arrivals.find(arrival => arrival.status === 'rejected');
		const reason = firstRejection && firstRejection.status === 'rejected' ? firstRejection.reason : null;
		const error = reason instanceof Error
			? reason.message
			: 'Some cards could not be created yet. They are saved and will be created automatically when the connection recovers.';
		dispatch({type: BULK_IMPORT_FAILURE, error});
		dispatch({type: EXPECTED_NEW_CARD_FAILED});
		return;
	}
	const discardedCount = outcomes.filter(outcome => outcome === 'discarded').length;
	if (missingIDs.size || discardedCount) {
		//Something to say: report it IN the dialog, which stays open until
		//the user closes it (#758) — instead of an alert() that could name
		//no cards, arriving over a selection that had already silently
		//narrowed. Keep every non-discarded ID selected, so late arrivals join
		//the same selection and multi-edit cannot save just the early subset.
		console.warn(`${missingIDs.size} of ${candidateIDs.length} imported cards have not arrived in this tab within ${BULK_IMPORT_ARRIVAL_TIMEOUT_MS}ms (${missingQueued} still queued for replay)`);
		dispatch({type: BULK_IMPORT_OUTCOME, outcome: {
			createdCount: arrivedIDs.length,
			queuedCount: missingQueued,
			discardedCount,
			unarrivedCount: missingCommitted,
			queuedBodies: bodies.filter((_, index) => missingIDs.has(ids[index]) && outcomes[index] === 'queued').map(bodySnippet),
			discardedBodies: bodies.filter((_, index) => outcomes[index] === 'discarded').map(bodySnippet),
		}});
	} else {
		dispatch({
			type: BULK_IMPORT_SUCCESS
		});
	}

	const selectedCards = collectionDescription(SELECTED_FILTER_NAME);
	dispatch(navigateToCollection(selectedCards));

};

//A creation the queue DISCARDED (a permanent failure: rules refused it, or
//the plan was invalid) was already echoed into the store and the worker,
//and its editor may be open. Remove the image everywhere — the server never
//had it, so no listener will — and close the editor while keeping its draft:
//the discard report has told the user what happened, and the text they typed
//is the one thing this path must not lose.
const withdrawDiscardedCreation = (cardID : CardID) : ThunkSomeAction => async (dispatch, getState) => {
	if (!selectRawCards(getState())[cardID]) return;
	//A discard does not prove the card is absent: a replay's repair of the
	//fanout can fail permanently AFTER the card batch landed (an oversized
	//group commits in parts), and so can a first attempt's split group. Only
	//a card the server does not hold is withdrawn; an unanswerable read keeps
	//it, since the live listener is authoritative for a card that exists.
	try {
		if ((await getDocFromServer(doc(db, CARDS_COLLECTION, cardID))).exists()) return;
	} catch {
		return;
	}
	if (!selectRawCards(getState())[cardID]) return;
	if (selectIsEditing(getState()) && selectEditingCard(getState())?.id === cardID) {
		const {preserveEditDraftThroughTeardown} = await import('../edit-draft.js');
		preserveEditDraftThroughTeardown();
		dispatch({type: EDITING_FINISH});
	}
	awaitingServerTimestampIDs.delete(cardID);
	//The worker drops the card through the same reconciliation message the
	//failed-commit path uses for a card the server no longer holds.
	dispatch({type: RECONCILE_CARDS_AFTER_FAILED_COMMIT, cards: {}, removedIDs: [cardID]});
	dispatch({type: REMOVE_CARDS, cardIDs: [cardID]});
};

//Every discard of a creation, not only a first attempt's: a creation that
//came back 'queued' keeps its echo, and if the replay then discards it the
//withdrawal has to happen from the queue's own report, or the card lingers
//as a phantom the user is told did not go through.
onAuxWriteDiscarded(intent => {
	if (intent.kind !== 'card-create') return;
	void store.dispatch(withdrawDiscardedCreation(intent.cardID));
});

//createCard creates an inserts a new card. see also createWorkingNotesCard
//which is similar but simpler.
//Valid arguments of opts:
// cardType: type of card
// section: sectionID to add to
// id: ID to use
// noNavigate: if true, will not navigate to the card when created
// title: title of card

//--- Durable card creation -------------------------------------------------
//C18: creation used to have no write-ahead record at all, so a crash or a
//close between the accepted UI action and the server ack simply lost the
//card. The intent carries the materialized write plan (the card object, the
//section, and the section audit key) rather than the user's high-level
//request, because re-deriving sort order and section from Redux at replay
//time would need state a fresh boot does not have yet.
//
//Replay safety: the card id is client-vended, so the card doc's existence on
//the server proves whether the original batch committed. A no-op on replay is
//the right answer even if the user has since EDITED the card — re-running
//`set` would silently revert those edits.
const cardCreateCommitted = async (cardRef : DocumentReference, label : string) : Promise<Card | null> => {
	try {
		const snapshot = await getDocFromServer(cardRef);
		return snapshot.exists() ? {...snapshot.data(), id: snapshot.id} as Card : null;
	} catch (err) {
		//Same reasoning as the star preflight: an unanswered question is not a
		//negative answer, and throwing without a `code` keeps the queue from
		//classifying it as permanent and destroying the intent.
		throw new Error(`${label} replay preflight could not be answered; retaining intent: ${String(err)}`);
	}
};

//--- Creation receipts (#775) ---------------------------------------------
//"The card is absent" has TWO meanings on replay: the original batch never
//landed (create it), or it landed and the card was DELETED since (do
//nothing — re-creating resurrects a card someone deliberately removed). The
//card document cannot tell them apart, and neither can the tombstone for
//everyone: create-only users may not read tombstones, and comparing the
//intent's client clock to the tombstone's server time is skew-ambiguous.
//
//So every creation writes a receipt keyed by its INTENT, in the same batch
//as the card: users/{uid}/card_creations/{intentID}. The owner can always
//read it (create-only users included), and the Rules make it create-only
//and valid only in the write that creates the card. That gives two layers:
//  - the replay preflight reads it; present + card absent = created then
//    deleted, so the replay is a silent no-op;
//  - the SERVER refuses a second receipt for the same intent, so a replay
//    racing the original attempt and a later delete (preflight saw nothing,
//    commit lands after both) is denied atomically rather than resurrecting.
//A deliberate new creation of the same card ID is a new intent with a new
//receipt id, so it is still admitted — the policy is "a stale replay cannot
//undo a later delete", not "a deleted ID is burned".
//
//Intents persisted before receipts existed replay with no receipt to find
//and keep the old behavior (create when absent); that window closes as the
//queue drains.
const cardCreationReceiptRef = (intent : AuxWriteIntent) =>
	doc(db, USERS_COLLECTION, intent.uid, CARD_CREATION_RECEIPTS_COLLECTION, intent.id);

const cardCreationReceiptExists = async (intent : AuxWriteIntent, label : string) : Promise<boolean> => {
	try {
		return (await getDocFromServer(cardCreationReceiptRef(intent))).exists();
	} catch (err) {
		//As cardCreateCommitted: an unanswered question is not a "no".
		throw new Error(`${label} receipt preflight could not be answered; retaining intent: ${String(err)}`);
	}
};

const cardCreateExecutor = async (intent : AuxWriteIntent, isReplay : boolean, afterRefusedCommit = false) : Promise<void> => {
	const payload = intent.payload;
	if (!payload || payload.kind !== 'card-create') throw new Error('card-create intent without its plan');
	const startingState = store.getState() as State;
	const scope = {uid: intent.uid, mayViewUnpublished: selectUserMayViewUnpublished(startingState)};
	const scopeStillCurrent = () => selectUid(store.getState() as State) === scope.uid &&
		selectUserMayViewUnpublished(store.getState() as State) === scope.mayViewUnpublished;
	if (!scopeStillCurrent()) throw new Error('Card creation paused after account permissions changed.');
	const cardDocRef = doc(db, CARDS_COLLECTION, intent.cardID);
	//The card ALREADY existing does not prove the creation finished. The atomic
	//group below keeps a creation's denormalized writes in ONE underlying batch
	//only while they FIT: endAtomicGroup splits a group bigger than the 500-op
	//limit across several batches and commits them CONCURRENTLY with independent
	//success (forking a hub card, >~248 inbound references, does exactly this).
	//So "the card doc is there" could mean the card batch landed while the
	//inbound-link, section or tag batch did not — and returning here cleared the
	//intent, which made that a PERMANENT, SILENT loss of membership.
	//
	//Repair the fanout using the card's current memberships. Array unions and
	//stable audit keys make repetition safe only while those memberships still
	//hold; a transactional precondition below protects against concurrent
	//removal. Never re-set an existing card and revert edits made since creation.
	const existingCard = isReplay ? await cardCreateCommitted(cardDocRef, 'card-create') : null;
	if (isReplay && !existingCard && await cardCreationReceiptExists(intent, 'card-create')) {
		//This intent's creation landed and the card has been deleted since:
		//the deletion is the later act, so it stands. Silent, like a replayed
		//delete that finds the card already gone — nothing the user asked for
		//was lost. Release anything waiting on the creation, and withdraw a
		//still-echoed phantom (it re-checks the server before removing).
		settlePendingCardCreate(intent.cardID);
		await store.dispatch(withdrawDiscardedCreation(intent.cardID));
		return;
	}
	//A replay can follow a successful creation and later user edits. Repair
	//only memberships the current card still wants: replaying the original
	//tag, section or reference plan resurrects memberships the user removed.
	const card = existingCard || restoredPersistedCard(payload.card);
	//A serverTimestampSentinel is identified by OBJECT IDENTITY (firebase.ts
	//keeps a registry of the ones it vended), so JSON cannot carry one and the
	//restored card's timestamps are ordinary client-clock Timestamps. Re-vend
	//exactly the fields that WERE sentinels when the user acted.
	//
	//Re-stamping only `updated` (enough to satisfy the write guard and the
	//rules' bumpsUpdated()) was not enough: `updated_substantive` is the field
	//every `updated/*` collection sorts and buckets on, so leaving it
	//client-attested put new cards in the wrong day for a skewed clock — or in
	//the future. The intent records which fields to re-vend rather than the
	//executor guessing; older intents without the list fall back to the four
	//fields defaultCardObject stamps.
	//
	//DELIBERATE EXCEPTION: bulkCreateWorkingNotes stamps created /
	//updated_substantive / updated_message with one shared client timestamp
	//per import group (#761 — the shared value is what makes the group tie
	//under sort/recent and read in paste order), so its intents list only
	//['updated'] here. That knowingly re-accepts the skewed-clock bucketing
	//cost this comment describes, bounded to bulk imports; do not "fix" it
	//by re-adding the three fields, or imports reverse again.
	const sentinelFields = payload.serverTimestampFields || ['created', 'updated', 'updated_substantive', 'updated_message'];
	const restamped = card as unknown as {[field : string] : unknown};
	for (const field of existingCard ? [] : sentinelFields) {
		if (restamped[field] !== undefined) restamped[field] = serverTimestampSentinel();
	}
	const batch = new MultiBatch(db);
	if (existingCard) {
		//A concurrent removal after the preflight must also win. Validate
		//the membership inputs inside the transaction that repairs fanout.
		batch.protectCardFields(cardDocRef, {
			tags: existingCard.tags,
			section: existingCard.section,
			references: existingCard.references,
			references_info: existingCard.references_info,
		});
	}
	//The card write, its author record, the inbound-link mirror and the section
	//and tag fanout must not be bisected. MultiBatch splits at its size limit
	//and commits the parts CONCURRENTLY with independent success, and the
	//replay preflight only asks whether the CARD exists — so a landed card
	//batch beside a failed section batch left the card permanently missing from
	//its section, with the intent cleared and nothing reported.
	batch.beginAtomicGroup(intent.cardID);
	const author = selectUser(store.getState() as State);
	//Bulk import writes one hot authors/{uid} document; carrying it on every
	//intent of a group hammered a single doc past Firestore's sustained
	//per-document write ceiling.
	if (author && !payload.skipAuthor) ensureAuthor(batch, author);
	if (!existingCard) {
		batch.set(cardDocRef, card);
		//IMMEDIATELY after the card set, so that even an oversized group that
		//MultiBatch splits keeps the pair in one underlying batch (a group
		//fills its batches in order). The Rules refuse a receipt whose batch
		//does not create the card, so it can never claim a creation that did
		//not land.
		batch.set(cardCreationReceiptRef(intent), {
			card: intent.cardID,
			created: serverTimestamp(),
		});
	}
	//Recompute transforms from the card's desired references, including later
	//edits when replaying an already-created card.
	const inboundUpdates = payload.deriveInboundLinks ? inboundLinksUpdates(intent.cardID, null, card) : {};
	for (const [otherCardID, otherCardUpdate] of TypedObject.entries(inboundUpdates)) {
		batch.update(doc(db, CARDS_COLLECTION, otherCardID), otherCardUpdate);
	}
	for (const [tagName, tagUpdateKey] of Object.entries(payload.tagUpdateKeys || {})) {
		if (existingCard && !existingCard.tags.includes(tagName)) continue;
		const tagRef = doc(db, TAGS_COLLECTION, tagName);
		batch.update(tagRef, {
			cards: arrayUnion(intent.cardID),
			updated: serverTimestamp()
		});
		batch.set(doc(tagRef, TAG_UPDATES_COLLECTION, tagUpdateKey), {
			timestamp: serverTimestamp(),
			add_card: intent.cardID,
		});
	}
	const sectionToRepair = payload.section && (!existingCard || existingCard.section === payload.section) ? payload.section : '';
	if (sectionToRepair) {
		const sectionRef = doc(db, SECTIONS_COLLECTION, payload.section);
		//The audit key is the one captured when the user acted, so a replay
		//overwrites its own entry instead of appending a second one.
		const sectionUpdateRef = doc(sectionRef, SECTION_UPDATES_COLLECTION, payload.sectionUpdateKey);
		batch.update(sectionRef, {
			cards: arrayUnion(intent.cardID),
			updated: serverTimestamp(),
		});
		batch.set(sectionUpdateRef, {
			timestamp: serverTimestamp(),
			add_card: intent.cardID
		});
	}
	//Closes the group opened above. This was MISSING: the executor opened an
	//atomic group and never closed it, so every card-create commit threw and
	//the intent wedged in the replay queue forever, retrying the same
	//deterministic failure on every boot while the UI claimed the card was
	//saved and would appear when the connection recovered.
	batch.endAtomicGroup();
	if (!scopeStillCurrent()) throw new Error('Card creation paused after account permissions changed.');
	try {
		await batch.commit();
	} catch (err) {
		//A failed commit that tried to create may have lost to THIS intent's
		//own creation landing concurrently (the Rules refuse a second receipt;
		//a split group's card half may have landed). If the receipt is there,
		//answer from the server's state as a replay would — repair, or stand
		//aside for a later delete — instead of reporting a creation that did
		//happen as failed. Once only; anything unanswerable keeps the original
		//error and its classification.
		if (existingCard || afterRefusedCommit) throw err;
		let landed = false;
		try {
			landed = (await getDocFromServer(cardCreationReceiptRef(intent))).exists();
		} catch {
			throw err;
		}
		if (!landed) throw err;
		return cardCreateExecutor(intent, true, true);
	}
	//The server holds the card now: release any save waiting on it BEFORE the
	//reread below, which itself waits on pending creations.
	settlePendingCardCreate(intent.cardID);
	//An edit made on the echoed card while its creation was still queued
	//paused its durable record (CARD_STILL_BEING_CREATED). Nothing else ties
	//that record to this commit — the readiness and `online` edges that
	//normally resume it may have passed long ago — so resume it from here,
	//after the echo below has installed the server's image.
	const pausedEdit = readDurableMultiEdit();
	const resumePausedEdit = Boolean(pausedEdit && pausedEdit.lastError && pausedEdit.lastError.includes(CARD_STILL_BEING_CREATED) && pausedEdit.targetIDs.includes(intent.cardID));

	//Confirm every creation path, including replay, from current server
	//documents. Echoing the original payload can erase a later body or tags.
	await store.dispatch(echoCommittedCardModifications(
		[intent.cardID, ...Object.keys(inboundUpdates)], scope
	));

	//Section arrival also gates navigation. Confirm its membership instead
	//of appending an old intent after another edit removed it. A listener
	//delivery while this read is outstanding is allowed to win.
	if (sectionToRepair && scopeStillCurrent()) {
		const before = selectSections(store.getState() as State)[sectionToRepair];
		try {
			const snapshot = await getDocFromServer(doc(db, SECTIONS_COLLECTION, sectionToRepair));
			if (scopeStillCurrent() && snapshot.exists() &&
				selectSections(store.getState() as State)[sectionToRepair] === before) {
				store.dispatch({type: UPDATE_SECTIONS, sections: {[sectionToRepair]: {...snapshot.data(), id: snapshot.id} as Sections[string]}});
			}
		} catch (err) {
			//The write has committed; a failed confirmation must not queue it
			//again. The live section listener remains the fallback.
			console.warn('Could not confirm the created card’s section:', err);
		}
	}
	//force: this pause is not an overwrite conflict (the only thing force
	//would ask about), and the record must not wait for a readiness edge
	//that may already have passed.
	if (resumePausedEdit && scopeStillCurrent()) void store.dispatch(resumePendingDurableMultiEdit(true));
};

registerAuxWriteExecutor('card-create', (intent, isReplay) => cardCreateExecutor(intent, isReplay));

export const createCard = (opts : CreateCardOpts) : ThunkSomeAction => async (dispatch, getState) => {

	//Creation has a durable write-ahead intent now (see the card-create
	//executor above), so a crash between here and the server ack no longer
	//loses the card. The gate REMAINS for a different reason: sort order comes
	//from the local corpus, so creating against a partial one produces
	//ordering no replay can repair.
	if (!durableSaveEligible(getState())) {
		dispatch(modifyCardFailure(new Error(blockedError(selectCorpusStatus(getState()), CREATE_VERB)), undefined, []));
		return;
	}

	//NOTE: if you modify this card you may also want to modify createForkedCard and bulkCreateWorkingNotes

	//newCard creates and inserts a new card in the givne section with the given id.

	const state = getState();

	const user = selectUser(state);

	if (!user) {
		refuseCardCreation(dispatch, 'You have to be signed in to create a card.');
		return;
	}

	if (!selectUserMayCreateCard(state)) {
		refuseCardCreation(dispatch, 'You don\u2019t have permission to create cards.');
		return;
	}

	const cardType : CardType = opts.cardType || DEFAULT_CARD_TYPE;

	const CARD_TYPE_CONFIG = CARD_TYPE_CONFIGURATION[cardType] || null;
	if (!CARD_TYPE_CONFIG) {
		console.log('Invalid cardType: ' + cardType);
		return;
	}

	//if section is not provided, use the last section... unless it's a card
	//type that is orphaned by default, in which case we should not put it in a
	//section at all.
	let section = opts.section || '';
	
	if (!section && !CARD_TYPE_CONFIG.orphanedByDefault) {
		section = selectLastSectionID(state);
	}

	if (!section && !CARD_TYPE_CONFIG.orphanedByDefault) {
		//Not "no section identified for a card type that is not orphaned by
		//default" — that sentence describes the code's predicament, not theirs.
		refuseCardCreation(dispatch, 'There\u2019s no section to put this card in. Open a section first, then create the card.');
		return;
	}

	let id = opts.id;
	const idFromOpts = opts.id !== undefined;

	if (id) {
		id = normalizeSlug(id);
	} else {
		id = newID();
	}

	const noNavigate = opts.noNavigate || false;

	let title = opts.title || '';

	if (CARD_TYPE_CONFIG.publishedByDefault && editableFieldsForCardType(cardType).title && !title) {
		const titleFromPrompt = prompt('What should the card\'s title be?');
		if (!titleFromPrompt) {
			console.log('No title provided');
			return;
		}
		title = titleFromPrompt;
	}

	if (section && !getUserMayEditSection(state, section)) {
		refuseCardCreation(dispatch, `You don\u2019t have permission to add cards to “${sectionName(state, section)}”.`);
		return;
	}

	let sortOrder = selectSortOrderForGlobalAppend(state);
	if (section && selectActiveSectionId(state) == section) {
		sortOrder = getSortOrderImmediatelyAdjacentToCard(state, selectActiveCardID(state), false);
	}

	if (sortOrderIsDangerous(sortOrder)) {
		//#199. The user cannot act on the arithmetic, but they CAN act on the
		//fact that the card they asked for does not exist — which is what the
		//silence hid.
		console.warn('Dangerous sort order proposed: ', sortOrder, sortOrder / Number.MAX_VALUE, ' See issue #199');
		//The advice depends on where sortOrder came from. On the adjacent-card
		//branch "try from a different card" is accurate and actionable; on the
		//global-append branch it is inert, because no card was involved. Saying
		//it unconditionally was untrue half the time; dropping it entirely left
		//no next step on either. So it is said only where it is true.
		const fromAdjacentCard = Boolean(section) && selectActiveSectionId(state) == section;
		refuseCardCreation(dispatch, fromAdjacentCard
			? 'That card couldn\u2019t be placed in order, so it wasn\u2019t created. Try again from a different card.'
			: 'That card couldn\u2019t be placed in order, so it wasn\u2019t created.');
		return;
	}

	const obj = defaultCardObject(id, user, section, cardType, sortOrder);
	obj.title = title;
	if (CARD_TYPE_CONFIG.publishedByDefault) obj.published = true;
	if (CARD_TYPE_CONFIG.defaultBody) obj.body = CARD_TYPE_CONFIG.defaultBody;
	if (opts.body !== undefined) obj.body = opts.body;

	const cardFinisher = CARD_TYPE_EDITING_FINISHERS[cardType];

	if (cardFinisher) {
		try {
			cardFinisher(obj, state);
		} catch(err) {
			//Blocks the save, so the user has to be told why and it must not
			//vanish before they can read it against the field it refers to.
			//
			//err.message IS passed through here, and that is deliberate rather
			//than an oversight of HS-2.4: card finishers throw copy written for
			//the person editing ("Change the title to something that doesn't
			//overlap in order to save"). This is the same distinction
			//modifyCardFailure documents — pass through what was composed for a
			//reader, never what was composed for a log. The String(err) fallback
			//is NOT copy, though: a non-Error throw rendered "[object Object]" on
			//screen, so that branch gets a sentence.
			dispatch(showSnackbar(err instanceof Error ? err.message : 'That card couldn\u2019t be saved. The details are in the console.', {kind: 'refused'}));
			console.warn('Card finisher threw an error');
			return;
		}
	}

	const autoSlugConfig = opts.autoSlug !== undefined ? opts.autoSlug : CARD_TYPE_CONFIG.autoSlug;

	let autoSlug = '';
	let fallbackAutoSlug = '';
	if (autoSlugConfig) {
		autoSlug = createSlugFromArbitraryString(title);
		fallbackAutoSlug = normalizeSlug(cardType + '-' + autoSlug);
		if (autoSlugConfig == 'prefixed') {
			//Don't even try the non-card prefixed one.
			autoSlug = fallbackAutoSlug;
			fallbackAutoSlug = '';
		}
	}

	if (CARD_TYPE_CONFIG.publishedByDefault && autoSlugConfig) {
		if (!confirm(`You're creating a card that will be published by default and have its slug set automatically. Is it spelled correctly?\n\nTitle: ${title}\nSlug: ${autoSlug}${fallbackAutoSlug ? `\nAlternate Slug: ${fallbackAutoSlug}` : ''}\n\nDo you want to proceed?`)) {
			console.log('Aborted by user');
			return;
		}
	}

	//Tell card-view to expect a new card; once the card itself (and, for a
	//sectioned card, its section membership) arrives in the store, card-view
	//triggers the navigation. See selectPendingNewCardArrived.
	dispatch({
		type: EXPECT_NEW_CARD,
		ID: id,
		cardType: cardType,
		navigate: !noNavigate
	});

	if (idFromOpts && !idWasVended(id)) {

		//Checking id is legal is a very expensive operation. If we generated
		//our own id via newID we can just assume it's safe and doesn't conflict
		//with existing ones due to sufficient entropy.

		//Check to make sure the ID is legal. Note that the id and slugs are in the
		//same ID space, so we can reuse slugLegal. Note that slugLegal could take
		//up to 10 seconds to complete if the cloud function is not pre-warmed.
		const result = await slugLegal(id);
		if (!result.legal) {
			console.log('ID is already taken: ' + result.reason);
			if (!noNavigate) {
				//Tell it to not expect the card to be inserted anymore
				dispatch({
					type:EXPECTED_NEW_CARD_FAILED,
				});
			}
			return;
		}
	}

	let autoSlugLegalPromise = null;
	let fallbackAutoSlugLegalPromise = null;
	if (autoSlugConfig) {
		//Kick this off in parallel. We'll await it later.
		autoSlugLegalPromise = slugLegal(autoSlug);
		fallbackAutoSlugLegalPromise = fallbackAutoSlug ?  slugLegal(fallbackAutoSlug) : null;
	}

	//Write-ahead: persist the plan BEFORE attempting it, so a crash or a close
	//between here and the server ack leaves a record the queue replays on the
	//next boot. The section audit key is captured here rather than recomputed
	//in the executor — it used to be Date.now(), which a replay would turn
	//into a second audit entry for one creation.
	const intent = makeAuxWriteIntent(user.uid, 'card-create', id, '', {
		kind: 'card-create',
		card: persistableCard(obj),
		section,
		sectionUpdateKey: section ? '' + Date.now() : '',
		serverTimestampFields: serverTimestampFieldsOf(obj),
	});

	//Intent first. The editor used to open only when the server answered the
	//commit — at production latency the whole Save→New gap, and on the
	//emulator 1.3s of a 1.8s journey — even though the creation was already
	//durable (persisted, claimed, replayable) a few milliseconds in. Persist
	//the intent, echo the card the executor will write, and let navigation
	//and the editor proceed on that; the commit runs underneath. A refusal to
	//persist is synchronous, so nothing is shown for a card that is not
	//durable. This is the creation-side twin of the editor's own save
	//(02-editor-session-and-queue.md §1.4).
	let startCreateAttempt : () => Promise<AuxWriteOutcome>;
	try {
		startCreateAttempt = persistDurableAuxWrite(intent);
	} catch (err) {
		console.warn(err);
		dispatch({type: EXPECTED_NEW_CARD_FAILED});
		return;
	}
	const settleCreate = trackPendingCardCreate(id);
	const attempt = startCreateAttempt();
	//Any outcome settles the record; the executor settles it earlier, right
	//after the commit, on the committed path. (attempt never rejects — the
	//queue maps every failure to an outcome — so this cannot go unhandled.)
	attempt.then(settleCreate, settleCreate);

	//The optimistic image is exactly what the executor restores from the
	//intent: the same JSON round trip, client-clock stamps in the sentinels'
	//place (the worker and receiveCards both treat echoed ids as awaiting the
	//server's stamps), the real id in the placeholder's place, and revision 1
	//— what MultiBatch.set stamps on a created card — so the server's own
	//image of the same creation is admitted as an equal, not refused as
	//older. Nothing touches `obj` itself: a finisher may have put a sentinel
	//on it that the intent's field list depends on.
	const optimistic : Card = {...restoredPersistedCard(persistableCard(obj)), id, revision: 1};
	await dispatch(echoLocalCardModifications({[id]: optimistic}, {uid: user.uid, mayViewUnpublished: selectUserMayViewUnpublished(state)}));

	//For an orphaned card the arrival gate is satisfied by the echo above. A
	//SECTIONED card's arrival additionally waits for the section's own
	//listener delivery, which nothing latency-compensates — and if that
	//delivery never comes (a split batch's section half failing, a wedged
	//Listen stream), the pending expectation would latch pendingReorder and
	//hold corpus status at 'pending', refusing every subsequent save. The
	//backstop clears the expectation instead: the creation IS durable; only
	//this tab's navigation gives up on it. Off mode has no echo (the card
	//arrives only by listener, after the commit), so there the clock starts
	//after the commit as it always did: started here, a 16s commit made the
	//backstop give up on a card that then arrived.
	const echoed = corpusWorkerOwnsCardIngestion();
	if (echoed) scheduleNewCardArrivalBackstop(dispatch, getState, id);

	//Only 'committed' means the server has the card. 'queued' means it will:
	//the intent replays on its own and the echoed card is what it will
	//create, so the card stays, and a save on it waits for the creation (see
	//pendingCardCreates). 'discarded' means it never will, and the echo has
	//to be withdrawn.
	const outcome = await attempt;
	if (outcome !== 'committed') {
		if (outcome === 'queued') {
			console.warn(`Card ${id} could not be created right now; it is queued and will be created automatically when the connection recovers.`);
			//Calm phrasing for a recoverable state (#758): the card is
			//durably saved and replays on its own — a blocking modal that
			//led with "could not be created" read as loss.
			dispatch(showSnackbar('That card is saved and will be created automatically when the connection recovers. Nothing is lost.', {kind: 'queued'}));
		}
		//'discarded': the queue reported it, and the onAuxWriteDiscarded
		//listener above has already begun withdrawing the echo — the same
		//path a discard on replay takes.
		//Navigation normally consumed the expectation long ago; clear it only
		//if it is still this card's, never a later creation's.
		if (selectPendingNewCardIDToNavigateTo(getState()) === id) dispatch({type: EXPECTED_NEW_CARD_FAILED});
		return;
	}
	if (!echoed) scheduleNewCardArrivalBackstop(dispatch, getState, id);

	//updateSections will be called and update the current view. card-view's
	//updated will call navigateToNewCard once the pending card (and, for a
	//sectioned card, its section membership) arrives in the store (if
	//EXPECT_NEW_CARD was dispatched above).

	if (!autoSlug) return;

	try {
		await waitForCardToExist(id);
	} catch (err) {
		console.warn(`Skipping the automatic slug for ${id}: ${err instanceof Error ? err.message : String(err)}`);
		return;
	}
	const autoSlugLegalResult = await autoSlugLegalPromise;
	const fallbackAutoSlugLegalResult = fallbackAutoSlugLegalPromise ? await fallbackAutoSlugLegalPromise : null;

	if (autoSlugLegalResult && !autoSlugLegalResult.legal) {
		if (!fallbackAutoSlug || (fallbackAutoSlugLegalResult && !fallbackAutoSlugLegalResult.legal)) {
			console.warn(`The autoSlug, ${autoSlug} ${fallbackAutoSlug ? `(and its fallback ${fallbackAutoSlug}) ` : ''}was not legal, so it will not be proposed. Reason: ${autoSlugLegalResult.reason}${fallbackAutoSlugLegalResult ? `and ${fallbackAutoSlugLegalResult.reason}` : ''}`);
			return;
		}
	}

	const slugToUse = (autoSlugLegalResult && autoSlugLegalResult.legal) ? autoSlug : fallbackAutoSlug;

	//Just triple check that we didn't fall back on a non-existent fallbackAutoSlug.
	if (!slugToUse) return;

	try {
		await addLegalSlugToCard(id, slugToUse, true);
	} catch(err) {
		console.warn('Couldn\'t add slug to card: ' + err);
	}

};

export const createForkedCard = (cardToFork : Card | null) : ThunkSomeAction => async (dispatch, getState) => {

	//Same reasoning as createCard: durable now, but still gated because sort
	//order is computed from the local corpus.
	if (!durableSaveEligible(getState())) {
		dispatch(modifyCardFailure(new Error(blockedError(selectCorpusStatus(getState()), CREATE_VERB)), undefined, []));
		return;
	}
	//NOTE: if you modify this card you likely also want to modify
	//createWorkingNotesCard too and likely also createForkedCard

	//newCard creates and inserts a new card in the givne section with the given id.
	if (typeof cardToFork !== 'object' || !cardToFork) {
		console.warn('cardToFork wasn\'t valid object');
		return;
	}

	//RESTORED after adversarial review disproved the reason it was deleted.
	//
	//§3.7 lists fork as a tier inversion — "recoverable, delete the fork" — and
	//I removed the confirm on that basis. A fork of a normal card CANNOT be
	//deleted. This function copies `section` and copies `tags`, and
	//getReasonUserMayNotDeleteCard refuses on both ("Card must be orphaned",
	//"Card must not have any tags"). Worse, deleteCard answers that refusal with
	//console.warn and a silent return, so the recovery is: unset the section,
	//remove every tag, then delete — with nothing on screen saying why until you
	//have. An unconfirmed click performs a durable write and navigates away from
	//something the user cannot undo. Fork is Tier 1; the house style's
	//classification of it is what was wrong, not this confirm.
	if (!await confirmDestructive({
		title: 'Fork Card',
		what: 'This creates a copy of this card, with its section and tags.',
		survives: 'The original card is unchanged.',
		verb: 'Fork card',
	})) return;

	//RE-CHECK AFTER THE AWAIT, per modal.ts's own rule. The eligibility test
	//above ran BEFORE the dialog, and an awaited confirm — unlike the native one
	//it replaces — lets sync go stale, a takeover land, or the card change while
	//it is open. This is the codebase's first confirmDestructive caller, so it
	//sets the pattern for the ~30 still to migrate: capture ids, re-read state.
	if (!durableSaveEligible(getState())) {
		dispatch(modifyCardFailure(new Error(blockedError(selectCorpusStatus(getState()), CREATE_VERB)), undefined, []));
		return;
	}
	//The card itself can have changed under the dialog. Re-read it by id rather
	//than trusting the object captured before the await; a stale copy would fork
	//the wrong section, type or tags.
	const freshCard = selectCards(getState())[cardToFork.id];
	//DELETION is the case the awaited confirm newly exposes — the native
	//confirm() this replaced blocked the event loop, so the card could not go
	//away while it was open. Falling through on the stale snapshot is not a
	//smaller failure than forking the wrong section: sort_order is computed
	//from the live corpus, so getSortOrderImmediatelyAdjacentToCard looks the
	//id up, misses, and reaches NaN -> undefined -> a TypeError on
	//nextCard.sort_order. card-view dispatches this with no .catch, so the user
	//gets an unhandled rejection and a button that did nothing.
	if (!freshCard) {
		dispatch(modifyCardFailure(new Error('That card no longer exists, so there was nothing to fork.'), undefined, []));
		return;
	}
	cardToFork = freshCard;

	const state = getState();

	const id = newID();

	const section = cardToFork.section;
	const cardType = cardToFork.card_type;

	if (!getUserMayEditSection(state, section)) {
		refuseCardCreation(dispatch, `You don\u2019t have permission to add cards to “${sectionName(state, section)}”, so this card can\u2019t be forked there.`);
		return;
	}

	const user = selectUser(state);

	if (!user) {
		refuseCardCreation(dispatch, 'You have to be signed in to fork a card.');
		return;
	}

	if (!selectUserMayCreateCard(state)) {
		refuseCardCreation(dispatch, 'You don\u2019t have permission to create cards, so this one can\u2019t be forked.');
		return;
	}

	const sortOrder = getSortOrderImmediatelyAdjacentToCard(state, cardToFork.id, false);

	const newCard = defaultCardObject(id,user,section,cardType, sortOrder);
	for (const key of TypedObject.keys(CARD_FIELDS_TO_COPY_ON_FORK)) {
		//We can literally leave these as the same object because they'll just
		//be sent to firestore and the actual card we'll store will be new
		
		//eslint-disable-next-line @typescript-eslint/no-explicit-any
		(newCard as any)[key] = cardToFork[key] as any;
	}
	//references accessor will copy the references on setting something
	//If the card we're copying was itself a fork, we want to overwrite that otherwise it gets confusing.
	references(newCard).setCardReferencesOfType('fork-of', [cardToFork.id]);
	references(newCard).setCardReference(cardToFork.id, 'mined-from');


	const illegalTags : {[tag : TagID] : true} = {};
	for (const tag of cardToFork.tags) {
		if (!getUserMayEditTag(state, tag)) illegalTags[tag] = true;
	}

	if (Object.keys(illegalTags).length) {
		const message = 'The card you are forking contains tags (' + Object.keys(illegalTags).join(', ') + ') that you do not have edit access on. Hit OK to fork the card, minus those tags. Hit cancel to abort forking.';
		if (!confirm(message)) {
			console.log('User aborted fork due to illegal tags');
			return;
		}
		//newCard.tags could TECHNICALLY be a FieldValue (e.g. an arrayUnion).
		if (Array.isArray(newCard.tags)) {
			newCard.tags = newCard.tags.filter(tag => !illegalTags[tag]);
		}
	}


	//Tell card-view to expect a new card; navigation triggers when the card
	//arrives. See selectPendingNewCardArrived.
	dispatch({
		type: EXPECT_NEW_CARD,
		ID: id,
		cardType: cardType,
		navigate: true
	});

	//Write-ahead, same as createCard. The inbound-link mirror updates are NOT
	//persisted: they are a pure function of the new card, so the executor
	//recomputes them — arrayUnion sentinels cannot survive JSON.
	const tagUpdateKeys : {[tag : string] : string} = {};
	if (Array.isArray(newCard.tags)) {
		for (const tagName of newCard.tags) tagUpdateKeys[tagName] = '' + Date.now();
	}
	const forkIntent = makeAuxWriteIntent(user.uid, 'card-create', id, '', {
		kind: 'card-create',
		card: persistableCard(newCard),
		section,
		sectionUpdateKey: section ? '' + Date.now() : '',
		deriveInboundLinks: true,
		tagUpdateKeys,
		serverTimestampFields: serverTimestampFieldsOf(newCard),
	});

	let forkOutcome : AuxWriteOutcome;
	try {
		forkOutcome = await runDurableAuxWrite(forkIntent);
	} catch (err) {
		dispatch(modifyCardFailure(err instanceof Error ? err : new Error(String(err)), undefined, []));
		return;
	}
	if (forkOutcome === 'queued') {
		dispatch({type: EXPECTED_NEW_CARD_FAILED});
		dispatch(modifyCardFailure(new Error('That fork could not be created right now. It has been saved and will be created automatically when the connection recovers.'), undefined, []));
		return;
	}
	if (forkOutcome === 'discarded') {
		//The queue already told the user; just stop expecting the card.
		dispatch({type: EXPECTED_NEW_CARD_FAILED});
		return;
	}

	//The card-create executor echoed the committed card; same backstop as
	//createCard for the section-membership half of the arrival gate.
	scheduleNewCardArrivalBackstop(dispatch, getState, id);

	//card-view's updated will call navigateToNewCard once the pending card
	//(and its section membership) arrives in the store.
};

//--- Durable card deletion -------------------------------------------------
//Deletion had NO durable record: the UI committed first (editingFinish and
//navigateToNextCard run before any server work), and the enumeration of the
//card's updates subcollection rejects offline into a promise nobody awaited.
//The user confirmed, the editor closed, the view moved on — and the card was
//still there after a reload, with nothing queued and nothing reported.
//
//Idempotency is the inverse of card-create's: the card's ABSENCE on the server
//means the delete already landed, so a replay is a silent success.
registerAuxWriteExecutor('card-delete', async (intent, isReplay) => {
	const payload = intent.payload;
	if (!payload || payload.kind !== 'card-delete') throw new Error('card-delete intent without its plan');
	const card = restoredPersistedCard(payload.card);
	const ref = doc(db, CARDS_COLLECTION, intent.cardID);
	if (isReplay) {
		let stillThere : boolean;
		try {
			stillThere = (await getDocFromServer(ref)).exists();
		} catch (err) {
			//An unanswerable preflight is not a "no" — retain and retry.
			throw new Error(`card-delete replay preflight could not be answered; retaining intent: ${String(err)}`);
		}
		//Already gone: the intent's goal holds. Unlike an edit, absence
		//SATISFIES a delete, so this is a silent success rather than a
		//discard the user needs to hear about.
		if (!stillThere) return;
	}

	const batch = new MultiBatch(db);
	//ORDER MATTERS, as in the original: tombstone and delete first so that if
	//MultiBatch has to split, the pair that must never be separated lands in
	//the same underlying batch (card deleted with the tombstone lost is a
	//permanent ghost on every other device).
	batch.set(doc(db, TOMBSTONES_COLLECTION, intent.cardID), {
		deleted: serverTimestamp(),
		by: intent.uid,
		published: Boolean(card.published)
	});
	batch.delete(ref);

	//Enumerated HERE rather than captured in the intent: enumerating is itself
	//a server read, and failing that read is precisely the case this record
	//exists to survive.
	const updates = await getDocs(collection(ref, CARD_UPDATES_COLLECTION));
	for (const update of updates.docs) batch.delete(update.ref);

	//Recomputed, not persisted: a pure function of the card, and the updates
	//carry deleteField() sentinels that JSON cannot represent.
	const inboundUpdates = inboundLinksUpdates(intent.cardID, card, null);
	for (const [otherCardID, otherCardUpdate] of TypedObject.entries(inboundUpdates)) {
		batch.update(doc(db, CARDS_COLLECTION, otherCardID), otherCardUpdate);
	}

	await batch.commit();
});

export const deleteCard = (card : Card) : ThunkSomeAction => async (dispatch, getState) => {

	const state = getState();

	//Deletion is the one mutation that can never be healed by a later replay,
	//and its safety checks (orphaned, no tags, no inbound references) are
	//answered from the LOCAL corpus — so it gets the same live gate as every
	//other durable write. The editor's delete button is disabled with this
	//same reason; this guards the paths that don't go through that button.
	if (!durableSaveEligible(state)) {
		dispatch(modifyCardFailure(new Error(blockedError(selectCorpusStatus(state), DELETE_VERB)), undefined, []));
		return;
	}

	const reason = getReasonUserMayNotDeleteCard(state, card);

	if (reason) {
		console.warn(reason);
		return;
	}

	if (!confirm('Are you sure you want to delete this card? This action cannot be undone.')) {
		return;
	}

	//Mark the whole asynchronous delete transaction as in flight, including
	//the reads performed before batch.commit(). The single-tab ownership
	//handoff uses this marker to avoid deactivating a page while it can still
	//issue the delete. A false value below cancels the marker on failure.
	dispatch({type: EXPECT_CARD_DELETIONS, cards: {[card.id]: true}});

	//If editing, cancel editing
	if (selectIsEditing(state)) {
		dispatch(editingFinish());
	}

	if (selectActiveCardID(state) == card.id) {
		//If we're currently selected, then when we're deleted it will say 'no card found'.
		dispatch(navigateToNextCard());
	}

	//Write-ahead: the plan is durable BEFORE any server work, so a crash or a
	//close between the UI committing (above) and the server ack no longer loses
	//the deletion. The executor rebuilds the same batch — tombstone and delete
	//first, then the updates subcollection, then the inbound-link cleanup.
	//TRIMMED deliberately. The executor needs only `published` (for the
	//tombstone) and the reference fields (to recompute the inbound-link mirror),
	//but persistableCard carries the whole card INCLUDING nlp_tokens and
	//nlp_search_tokens — by far its largest fields — which made this the biggest
	//intent kind in the queue for no benefit. Now that card-delete is
	//admission-controlled, that size is also what would refuse a deletion.
	const persisted = persistableCard(card) as unknown as {[field : string] : unknown};
	const trimmed : {[field : string] : unknown} = {};
	for (const field of ['id', 'published', 'card_type', 'references', 'references_info', 'references_inbound', 'references_info_inbound']) {
		if (persisted[field] !== undefined) trimmed[field] = persisted[field];
	}
	const intent = makeAuxWriteIntent(selectUid(state), 'card-delete', card.id, '', {
		kind: 'card-delete',
		card: trimmed as unknown as ReturnType<typeof persistableCard>,
	});

	let outcome : AuxWriteOutcome;
	try {
		outcome = await runDurableAuxWrite(intent);
	} catch (error) {
		dispatch({type: EXPECT_CARD_DELETIONS, cards: {[card.id]: false}});
		throw error;
	}
	if (outcome === 'queued') {
		//The deletion is SAVED and will apply — but the UI already navigated
		//away, so without this the card silently reappears on the next load
		//with no explanation.
		dispatch(showSnackbar('The deletion is saved and will apply automatically when the connection recovers.', {kind: 'queued'}));
	}
	if (outcome !== 'committed') {
		//Stop expecting the removal until the queue actually lands it.
		dispatch({type: EXPECT_CARD_DELETIONS, cards: {[card.id]: false}});
	}

	//The card update will lead to removeCards being called later

};

//If a pending new-card navigation has not fired by this deadline, give up on
//it (mirrors BULK_IMPORT_ARRIVAL_TIMEOUT_MS). This exists for the sectioned
//half of the arrival gate: the card and its section membership are echoed
//locally the moment the commit lands, but if a delivery is somehow never
//reflected the expectation would latch pendingReorder forever — which holds
//corpus status at 'pending', refuses every later save, and arms the
//beforeunload prompt. Clearing the expectation costs only this tab's
//automatic navigation; the card is committed and appears when sync catches
//up.
const NEW_CARD_ARRIVAL_BACKSTOP_MS = 15 * 1000;

//Once arrival has handed off to navigation, its bounded worker request owns
//completion. The shorter arrival timer must not cancel an already-arrived card.
const newCardNavigationsInFlight = new Set<CardID>();

const scheduleNewCardArrivalBackstop = (dispatch : AppThunkDispatch, getState : () => State, id : CardID) : void => {
	setTimeout(() => {
		if (selectPendingNewCardIDToNavigateTo(getState()) !== id || newCardNavigationsInFlight.has(id)) return;
		console.warn(`Card ${id} was created but has not fully arrived after ${NEW_CARD_ARRIVAL_BACKSTOP_MS / 1000}s; giving up on navigating to it.`);
		dispatch({type: EXPECTED_NEW_CARD_FAILED});
		dispatch(showSnackbar('That card was created, but it’s taking a while to sync. It will appear shortly.', {kind: 'queued'}));
	}, NEW_CARD_ARRIVAL_BACKSTOP_MS);
};

//Creation must decide membership from a result computed AFTER the card echo.
//Elapsed time (formerly 150ms) cannot establish absence on a busy worker.
export const navigateToNewCard = () : ThunkSomeAction => async (dispatch, getState) => {
	const state = getState();
	const ID = selectPendingNewCardIDToNavigateTo(state);
	if (!ID || newCardNavigationsInFlight.has(ID)) return;
	newCardNavigationsInFlight.add(ID);
	const startingCard = selectActiveCardID(state);
	const startingPath = selectPageExtra(state);
	const startingUid = selectUid(state);
	const startingCollection = selectActiveCollectionDescription(state).serialize();
	let cancelled = false;
	//Observe the whole wait, including a navigation away and back. Comparing
	//only the final card ID misses a collection change that keeps that card.
	const unsubscribe = store.subscribe(() => {
		const current = getState();
		if (selectPendingNewCardIDToNavigateTo(current) !== ID ||
			selectActiveCardID(current) !== startingCard ||
			selectPageExtra(current) !== startingPath ||
			selectUid(current) !== startingUid ||
			selectActiveCollectionDescription(current).serialize() !== startingCollection ||
			selectIsEditing(current)) cancelled = true;
	});
	let ready = true;
	try {
		//Local mode computes synchronously from this snapshot. In worker mode,
		//the RPC follows the already-forwarded echo on the same message port
		//and installs the answer before navigation can consult membership.
		dispatch(updateCollectionSnapshot());
		if (corpusWorkerServesCollections()) ready = await corpusWorkerRefreshActiveCollection();
	} finally {
		newCardNavigationsInFlight.delete(ID);
		unsubscribe();
	}
	if (selectPendingNewCardIDToNavigateTo(getState()) !== ID) return;
	if (cancelled || !ready) {
		dispatch({type: EXPECTED_NEW_CARD_FAILED});
		if (!cancelled) dispatch(showSnackbar('Your card was created, but its collection could not be loaded. Use Find to open it.', {kind: 'info'}));
		return;
	}
	//Only an authoritative exclusion may choose the card's default collection.
	dispatch(navigateToCardInCurrentCollection(ID));
};

export const navigatedToNewCard = () : SomeAction => {
	return {
		type:NAVIGATED_TO_NEW_CARD,
	};
};

const modifyCardAction = (modificationCount : number, cardIDs : CardID[]) : SomeAction => {
	return {
		type: MODIFY_CARD,
		modificationCount,
		cardIDs
	};
};

const modifyCardSuccess = (modificationCount : number, cardIDs? : CardID[]) : ThunkSomeAction => (dispatch, getState) => {
	//Durable single-card saves release their own editor immediately after the
	//write-ahead intent is persisted. Do not close whatever editor happens to
	//be open when a later server acknowledgement arrives: it may be a distinct
	//session started after another kind of mutation.
	const state = getState();
	if (selectMultiEditDialogOpen(state)) {
		dispatch(closeMultiEditDialog());
	}
	dispatch({
		type:MODIFY_CARD_SUCCESS,
		modificationCount,
		cardIDs,
	});
	//Echoes for the committed writes may have arrived (and been enqueued)
	//before the commit resolved. The commit has settled and the reducer just
	//zeroed the gate, so flush whatever is queued unconditionally — an
	//enqueued-count threshold can never be met when dedupe dropped
	//updated-only echoes.
	const enqueuedUpdates = selectEnqueuedCards(getState());
	if (Object.values(enqueuedUpdates).some(cards => Object.keys(cards).length)) {
		dispatch(updateEnqueuedCards());
	}
};

//A card write failed. This used to alert(err) — the raw Error object, so the
//user read "Error: <internal message>" in OS chrome — and it was the ONLY
//surface for roughly 25 dispatch paths: the save-status pill renders only when
//there is a durable bulk intent (card-web-app: _saveStatus is 'idle'
//otherwise), so a single-card failure set cardModificationError in a store
//where nothing displayed it.
//
//`skipReport` (formerly `skipAlert`) is for callers that already show the
//failure themselves — the editor's disabled Save carries its own reason.
//cardIDs: the cards whose pending faces this failure clears. Pass the
//operation's targets when a save that had a face did not land; pass [] for
//a refusal that never had one (so it leaves other cards' faces alone);
//omit for legacy callers, which clears every face as before.
export const modifyCardFailure = (err : Error, skipReport? : boolean, cardIDs? : CardID[]) : ThunkSomeAction => (dispatch) => {
	dispatch({
		type: MODIFY_CARD_FAILURE,
		error: err,
		cardIDs,
	});
	if (skipReport) {
		console.warn(err);
		return;
	}
	console.warn(err);
	//PASS THE MESSAGE THROUGH. An earlier version of this composed one generic
	//sentence instead, on the premise that "err.message is written for a
	//developer". That premise was wrong for most callers and adversarial review
	//measured the damage: roughly 20 of the 27 sites compose a message TO §2.4
	//before throwing, two of them lifted verbatim from HOUSE-STYLE, and the
	//generic sentence destroyed all of them. Specifically it turned
	//
	//  - blockedError(...) — nine sites, the canonical §5 helper, which says
	//    saving is REFUSED and will stay refused — into "could not be saved,
	//    try again", which is both wrong and useless advice;
	//  - the QUEUED fork report, which is good news, into a failure. Following
	//    its "try again" duplicates the fork;
	//  - honest counts ("5 of 12 cards are server-confirmed; 7 remain safely
	//    retryable") into nothing.
	//
	//So the composed message is the message. The generic sentence is the
	//fallback for the minority of sites that throw a raw SDK Error, and for
	//those it is no worse than what shipped before, which alerted the raw Error
	//object. Tagging those sites so they can be improved individually is
	//follow-up work, not a reason to flatten the good ones.
	const composed = (err.message || '').trim();
	dispatch(reportPersistentError({
		what: composed || 'That change could not be saved.',
		//Only add generic reassurance when there is no composed message — the
		//composed ones already carry their own §2.4 parts 3 and 4, and bolting
		//"try again" onto "saving is unavailable because sync is interrupted"
		//contradicts it.
		reassurance: composed ? undefined : 'Your work is still here — copy anything you need before leaving the page.',
		//One failing write is one problem however many times it retries. Keyed
		//on the MESSAGE, not a constant: two genuinely different failures are
		//two problems, and a constant key silently replaced one with the other.
		dedupeKey: `card-write:${composed}`,
	}));
};

export const reorderStatus = (pending : boolean) : SomeAction => {
	return {
		type: REORDER_STATUS,
		pending
	};
};

export const updateSections = (sections : Sections, complete = false) : ThunkSomeAction => (dispatch, getState) => {
	dispatch({
		type: UPDATE_SECTIONS,
		sections,
		complete,
	});

	//If the update is a single section updating and it's the one currently
	//visible then we should update collections. This could happen for example
	//if a new card is added, or if cards are reordered.
	const currentSectionId = selectActiveSectionId(getState());
	const force = Object.keys(sections).length == 1 && sections[currentSectionId] !== undefined;

	dispatch(refreshCardSelector(force));
};

export const updateAuthors = (authors : AuthorsMap) : ThunkSomeAction => (dispatch, getState) => {

	const state = getState();

	const user = selectUser(state);

	if (user && user.uid) {
		const authorRec = authors[user.uid];
		if (authorRec) {
			if ((!authorRec.displayName || !authorRec.photoURL) && (user.displayName || user.photoURL)) {
				//there's an author rec for our user, but it's missing
				//displayName or photoURL, and we have them. This could happen
				//if a user was manually listed as a collaborator or editor
				//without already being in the authors table. We should ensure
				//author!
				console.log('Saving extra author information because our authors rec was missing it');
				const batch = new MultiBatch(db);
				ensureAuthor(batch, user);
				//don't need to wait for it resolve
				batch.commit();
			}
		}
	}

	dispatch({
		type: UPDATE_AUTHORS,
		authors
	});
};

export const updateTags = (tags : Tags, complete = false) : ThunkSomeAction => (dispatch) => {
	dispatch({
		type:UPDATE_TAGS,
		tags,
		complete,
	});
	dispatch(refreshCardSelector(false));
};

type TimestampLike = {seconds : number, nanoseconds : number};

const timestampsEquivalent = (a? : TimestampLike, b? : TimestampLike) : boolean =>
	Boolean(a && b && a.seconds === b.seconds && a.nanoseconds === b.nanoseconds);

//How often the fast dedupe path double-checks itself against the full deep
//equality check.
const FAST_DEDUPE_VALIDATION_RATE = 0.01;

//fastDedupe should be passed only for snapshot deliveries that are expected
//to overwhelmingly redeliver cards we already hold (e.g. the initial
//onSnapshot delivery right after getDocs primed the cache): matching updated
//timestamps are then treated as proof of equivalence, replacing an O(full
//card) deep compare per doc with a two-number compare. A small sample is
//still deep-checked and logged (and applied) on mismatch.
export const receiveCards = (incoming: Cards, fetchType : CardFetchType, fastDedupe = false, ownsInput = false, cardFilters? : FilterMaps, cardFilterCorpusIDs? : CardID[], cardFilterBits? : CardFilterBits) : ThunkSomeAction => (dispatch, getState) => {
	const startTime = performance.now();
	const existingCards = selectRawCards(getState());
	//Admission comes FIRST, against the newest copy held anywhere (an
	//enqueued bucket outranks the store), and before the
	//awaitingServerTimestampIDs check below: a refused older image must not
	//consume that mark, or the real timestamp-only refresh that follows would
	//be deduped away and the client-clock `updated` would stick.
	const enqueued = selectEnqueuedCards(getState());
	//The highest-revision copy across every bucket and the store: buckets
	//are keyed by fetch type, and two of them can hold the same card.
	const newestHeld = (id : CardID) : Card | undefined => {
		let newest = existingCards[id];
		for (const bucket of Object.values(enqueued)) {
			const candidate = bucket && bucket[id];
			if (candidate && cardImageMayAdvance(newest, candidate)) newest = candidate;
		}
		return newest;
	};
	const {admitted, refusedIDs} = admitCardImages(incoming, newestHeld);
	if (refusedIDs.length && perfEnabled()) console.log(`[PERF] receiveCards(${fetchType}): refused ${refusedIDs.length} older image(s)`);
	//A refused image means the worker's projection (built over ITS images)
	//does not describe what this store holds: never install it.
	if (refusedIDs.length) {
		cardFilters = undefined;
		cardFilterBits = undefined;
		cardFilterCorpusIDs = undefined;
	}
	let cards = admitted;
	if (ownsInput && refusedIDs.length) {
		//ownsInput mutates the input map in place below; drop the refused
		//ids from it rather than from a copy.
		cards = incoming;
		for (const id of refusedIDs) delete cards[id];
	}
	//A full replacement is safe only when the worker snapshot and the atomic
	//post-action Redux corpus have the exact same ID domain. Otherwise a stale
	//Redux ghost (or a partial prime) would silently disappear from filters
	//before authoritative reconciliation.
	let safeCardFilters : FilterMaps | undefined;
	let safeCardFilterBits : CardFilterBits | undefined;
	//Bits index their own ids array, which must be the very domain array the
	//check below verifies against the store; a projection whose ids differ
	//from the stated domain would index cards the store does not hold.
	if (cardFilterBits && cardFilterBits.ids !== cardFilterCorpusIDs) cardFilterBits = undefined;
	if ((cardFilters || cardFilterBits) && cardFilterCorpusIDs) {
		if (cardFilterDomainMatches(existingCards, cards, cardFilterCorpusIDs)) {
			safeCardFilters = cardFilters;
			safeCardFilterBits = cardFilterBits;
		}
	}
	//Worker wire decoding creates a private object for this call. Reuse that
	//object instead of allocating and populating a second ~40k-entry map during
	//the atomic warm-corpus handoff. Other callers retain the non-mutating
	//default because their input ownership is not guaranteed.
	const cardsToUpdate : Cards = ownsInput ? cards : {};
	const inputCount = Object.keys(cards).length;
	for (const card of Object.values(cards)) {
		const existing = existingCards[card.id];
		if (existing && awaitingServerTimestampIDs.has(card.id)) {
			//The local copy's timestamps are client-materialized (an optimistic
			//echo); this delivery carries the server's authoritative stamps and
			//must not be dropped as "same card, different timestamps". Apply
			//unconditionally and trust timestamps again.
			awaitingServerTimestampIDs.delete(card.id);
			if (!ownsInput) cardsToUpdate[card.id] = card;
			continue;
		}
		if (existing) {
			if (fastDedupe && timestampsEquivalent(existing.updated as TimestampLike, card.updated as TimestampLike)) {
				const validate = Math.random() < FAST_DEDUPE_VALIDATION_RATE;
				if (!validate || deepEqualIgnoringTimestamps(existing, card)) {
					if (ownsInput) delete cardsToUpdate[card.id];
					continue;
				}
				console.warn(`[PERF] receiveCards fast dedupe mismatch for ${card.id}; applying update`);
			} else if (deepEqualIgnoringTimestamps(existing, card)) {
				//Check ot see if we already have effectively the same card locally with no notional changes.
				if (ownsInput) delete cardsToUpdate[card.id];
				continue;
			}
		}
		if (!ownsInput) cardsToUpdate[card.id] = card;
	}
	const diffCount = Object.keys(cardsToUpdate).length;
	const diffTime = performance.now() - startTime;
	//Gated: these fired unconditionally on every batch for every user (the
	//review's ambient-noise finding); DEBUG_PERF.enable() turns them on.
	if (perfEnabled()) console.log(`[PERF] receiveCards(${fetchType}): diffed ${inputCount} cards → ${diffCount} changed in ${diffTime.toFixed(1)}ms`);

	const pendingModifications = selectPendingModificationCount(getState());
	if (pendingModifications == 0) {
		//Direct-apply path. These used to ALSO run through the enqueue path,
		//whose flush condition (enqueued >= 0 pending) was always satisfied —
		//so every batch was applied TWICE, doubling the downstream
		//recalculation cascade. The paths are now exclusive; first flush any
		//leftovers a failed/corrected modification cycle stranded in the
		//queue (they're older than this batch, so they apply first).
		const leftovers = selectEnqueuedCards(getState());
		if (Object.values(leftovers).some(cards => Object.keys(cards).length)) {
			dispatch(updateEnqueuedCards());
		}
		dispatch(updateCards(cardsToUpdate, fetchType, safeCardFilters, safeCardFilterBits));
	} else {
		//The gate exists to batch echo application for the modification in
		//flight — but only its own targets are echoes. Anything else in the
		//delivery (a card just created mid-operation, another client's edit)
		//must apply immediately: holding a new card until a thousand-card bulk
		//operation settles means its editor never opens for the life of the
		//operation (#765). A pending operation with no recorded targets
		//(legacy dispatch shapes) falls back to gating everything, matching
		//selectCardModificationPendingForCard's fallback.
		const pendingIDs = selectPendingModificationCardIDs(getState());
		let haveTargets = false;
		for (const _ in pendingIDs) { haveTargets = true; break; }
		if (!haveTargets) {
			dispatch(enqueueCardUpdates(cardsToUpdate, fetchType));
		} else {
			const gated : Cards = {};
			const immediate : Cards = {};
			for (const [id, card] of Object.entries(cardsToUpdate)) {
				if (pendingIDs[id]) gated[id] = card;
				else immediate[id] = card;
			}
			const gatedCount = Object.keys(gated).length;
			//The empty dispatch when NOTHING was gated matters: a delivery
			//whose every card deduped away must still clear its fetchType's
			//loading flag (some fetches deliberately signal "done loading"
			//with an empty receiveCards), which UPDATE_CARDS does even for an
			//empty batch.
			if (Object.keys(immediate).length || !gatedCount) {
				//safeCardFilters asserts an exact ID-domain match for the whole
				//batch; it only survives when the whole batch is the immediate
				//half.
				dispatch(updateCards(immediate, fetchType, gatedCount ? undefined : safeCardFilters, gatedCount ? undefined : safeCardFilterBits));
			}
			if (gatedCount) dispatch(enqueueCardUpdates(gated, fetchType));
		}
	}
	if (perfEnabled()) console.log(`[PERF] receiveCards(${fetchType}): total ${(performance.now() - startTime).toFixed(1)}ms`);
};

const updateCards = (incoming : Cards, fetchType : CardFetchType, cardFilters? : FilterMaps, cardFilterBits? : CardFilterBits) : ThunkSomeAction => (dispatch, getState) => {
	//Admit HERE, once, against the store, so every reducer that consumes
	//UPDATE_CARDS (data AND collection filters) sees the same map. An
	//admission inside the data reducer alone left the collection reducer
	//indexing an image the data reducer had refused — stale but consistent
	//on master became inconsistent. receiveCards admits earlier against the
	//enqueued buckets too; this pass is what makes the per-fetch-type flush
	//of those buckets safe, since a later bucket can hold an older revision.
	const held = selectRawCards(getState());
	const {admitted: cards, refusedIDs} = admitCardImages(incoming, id => held[id]);
	if (refusedIDs.length && perfEnabled()) console.log(`[PERF] updateCards(${fetchType}): refused ${refusedIDs.length} older image(s)`);
	dispatch({
		type: UPDATE_CARDS,
		cards,
		fetchType,
		//The worker's filter projection describes the worker's images; if
		//one of them was refused here, the projection would index an image
		//the store does not hold. Drop it and let the reducer derive the
		//filters from the cards it actually applies (a full pass, only in
		//this rare case).
		cardFilters: refusedIDs.length ? undefined : cardFilters,
		cardFilterBits: refusedIDs.length ? undefined : cardFilterBits,
	});
	dispatch(refreshCardSelector(false));
};

const enqueueCardUpdates = (cards : Cards, fetchType : CardFetchType) : ThunkSomeAction => (dispatch, getState) => {
	dispatch({
		type: ENQUEUE_CARD_UPDATES,
		cards,
		fetchType
	});

	//Check if we just added enough cards that we were expecting so we can now dispatch all updates.
	const pendingModifications = selectPendingModificationCount(getState());
	const enquedUpdates = selectEnqueuedCards(getState());
	const count = Object.values(enquedUpdates).reduce((acc, val) => acc + Object.keys(val).length, 0);
	if (count >= pendingModifications) {
		dispatch(updateEnqueuedCards());
	}
};

const updateEnqueuedCards = () : ThunkSomeAction => (dispatch, getState) => {
	const enqueuedCards = selectEnqueuedCards(getState());
	//Note: if there were multiple types enqueued, this would lead to extra
	//cachce invalidation for each type. But that should be very uncommon; the
	//most common case is when multiple cards are updated, and they'll all be
	//hit by the same updater.
	for (const fetchType of TypedObject.keys(enqueuedCards)) {
		const cards = enqueuedCards[fetchType];
		if (!cards) continue;
		dispatch(updateCards(cards, fetchType));
	}
	dispatch({
		type: CLEAR_ENQUEUED_CARD_UPDATES,
	});
};

//This number is used in removeCards. it should be large enough that the race
//between queries for published and unpublished cards should have resolved by
//when it fires.
const REMOVE_CARDS_TIMEOUT = 3000;

export const removeCards = (cardIDs : CardID[], unpublished : boolean) : ThunkSomeAction => (dispatch, getState) => {

	//cards that we expected to be deleted won't show up in the other query
	//ever, so we don't have to wait for the timeout and can delete them now.
	//cards that we weren't told were going to be deleted might show up in the
	//other collection, so wait.

	const expectedDeletions = selectPendingDeletions(getState());

	const nonDeletions : CardID[] = [];
	const deletions : CardID[] = [];

	for (const id of cardIDs) {
		if (expectedDeletions[id]) {
			deletions.push(id);
		} else {
			nonDeletions.push(id);
		}
	}

	if (deletions.length) {
		dispatch(actuallyRemoveCards(deletions, unpublished));
	}

	if (nonDeletions.length) {
		setTimeout(() => {
			dispatch(actuallyRemoveCards(nonDeletions, unpublished));
		}, REMOVE_CARDS_TIMEOUT);
	}
};

//actuallyRemoveCards is the meat of removeCards. It goes through and issues a
//REMOVE_CARDS order for any card whose published property equals the opposite
//of unpublished. Notiobally the logic is: there are two types of live card
//queries: one for published and possibly one for unpublished cards. A given
//card might be removed from either set... but in certain cases it might have
//popped IN in the ohter set (e.g. if the published property was changed). We
//avoid the race between it popping out and then popping in by waiting for
//REMOVE_CARDS_TIMEOUT. By the time this fires, the card will have been
//overwritten with whatever the most recent version of the data is from the
//database, either the published or unpublished variety. The unpublished
//parameter says: "The unpublished query wants you to remove this card". If the
//card in the state wasn't put there by the unpublished side when this runs,
//then it shouldn't be removed, because a more recent copy was put there by the
//published side.
const actuallyRemoveCards = (cardIDs : CardID[], unpublished : boolean) : ThunkSomeAction => (dispatch, getState) => {

	const published = !unpublished;
	//Raw cards: this reads one boolean per card, and the processed proxy
	//would NLP-process every removed card (a reconciliation or scope change
	//can remove thousands) just to read it — and pin the processed copies.
	const cards = selectRawCards(getState());

	const filteredCardIDs = cardIDs.filter(id => cards[id] ? cards[id].published == published : false);

	//If a card just had its published property changed (meaning it popped from
	//the unpublished to published collection or vice versa), then this would be
	//empty, and no more work is necessary.
	if (!filteredCardIDs.length) return;

	dispatch(cullCards(filteredCardIDs));
};

//This simply culls any cards with matching IDs from the state.
const cullCards = (cardIDs : CardID[]) : SomeAction => {
	return {
		type: REMOVE_CARDS,
		cardIDs
	};
};

export const fetchTweets = (card : Card) : ThunkSomeAction => async (dispatch) => {

	if (!card || Object.values(card).length == 0 || card.id == EMPTY_CARD_ID) return;

	dispatch({
		type: TWEETS_LOADING,
		loading: true,
	});

	//This query requires an index, defined in firestore.indexes.json
	const snapshot = await getDocs(query(collection(db, TWEETS_COLLECTION), where('card', '==', card.id), where('archived', '==', false), orderBy('created', 'desc')));

	if (snapshot.empty) {
		dispatch({
			type: TWEETS_LOADING,
			loading: false,
		});
		return;
	}

	const tweets = Object.fromEntries(snapshot.docs.map(doc => [doc.id, doc.data()])) as TweetMap;

	dispatch({
		type: UPDATE_TWEETS,
		tweets
	});
};

export const expectUnpublishedCards = (fetchType : CardFetchType) : SomeAction => {
	return {
		type: EXPECT_FETCHED_CARDS,
		fetchType
	};
};

//Denotes that we just did a pending filters commit when the data was fully
//loaded... and shouldn't do it again.
export const committedFiltersWhenFullyLoaded = () : SomeAction => {
	return {
		type: COMMITTED_PENDING_FILTERS_WHEN_FULLY_LOADED,
	};
};
