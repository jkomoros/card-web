
//Popped into a separate file so filter.ts can call it without a use-before-definition

import {
	httpsCallable
} from 'firebase/functions';

import {
	EDITING_SIMILARITY_PENDING,
	EDITING_UPDATE_SIMILAR_CARDS,
	UPDATE_CARD_SIMILARITY
} from '../actions.js';

import {
	QDRANT_ENABLED
} from '../config.GENERATED.SECRET.js';

import {
	selectCardSimilarity,
	selectRawCards,
	selectUserMayUseAI
} from '../selectors.js';

import {
	store
} from '../store.js';

import {
	timestampToMillis
} from '../util.js';

import {
	CardID,
	Card,
	State
} from '../types.js';

import {
	MillisecondsSinceEpoch,
	EmbeddableCard,
	SimilarCardsRequestData,
	SimilarCardsResponseData,
	SimilarCardsForQueryRequestData,
	SimilarCardsForQueryResponseData
} from '../../shared/types.js';

import {
	createAskerEpoch,
	isQuerySimilarityKey,
	parseQuerySimilarityKey
} from '../../shared/query-similarity.js';

import {
	functions,
	EMULATOR_TARGET
} from '../firebase.js';

import {
	SimilarityRetryCoordinator,
	SimilarityRetryOutcome
} from '../similarity-retry.js';

//Extracts only the properties necessary for EmbeddableCard, which for example
//is useful when transmitting to similarCards endpoint.
const pickEmbeddableCard = (card : Card) : EmbeddableCard => {
	const result : EmbeddableCard = {
		id: card.id,
		body: card.body,
		title: card.title,
		card_type: card.card_type,
		created: card.created
	};
	if (card.commentary) result.commentary = card.commentary;
	return result;
};

const similarCardsCallable = httpsCallable<SimilarCardsRequestData, SimilarCardsResponseData>(functions, 'similarCards');

const similarCards = async (cardID : CardID, lastUpdated? : MillisecondsSinceEpoch) : Promise<SimilarCardsResponseData> => {
	if (!QDRANT_ENABLED) {
		return {
			success: false,
			code: 'qdrant-disabled',
			error: 'Qdrant isn\'t enabled'
		};
	}

	const request : SimilarCardsRequestData = {
		card_id: cardID
	};
	if (lastUpdated) request.last_updated = lastUpdated;
	const result = await similarCardsCallable(request);
	return result.data;
};

const similarCardsForRawCard = async (card : EmbeddableCard) : Promise<SimilarCardsResponseData> => {
	if (!QDRANT_ENABLED) {
		return {
			success: false,
			code: 'qdrant-disabled',
			error: 'Qdrant isn\'t enabled'
		};
	}

	const request : SimilarCardsRequestData = {
		card_id: card.id,
		card: card
	};
	const result = await similarCardsCallable(request);
	return result.data;
};

const TIME_TO_WAIT_FOR_STALE : MillisecondsSinceEpoch = 10 * 60 * 1000;
const MAX_CONSECUTIVE_TRANSPORT_ERRORS = 3;
const transportFailedVersions = new Map<CardID, MillisecondsSinceEpoch>();
let transportFailedEditingCard : Card | null = null;

const retryCoordinator = new SimilarityRetryCoordinator({
	onRetry: (cardID, attempt, delayMs) => {
		console.log(`[similarity] ${cardID} is not ready; retry ${attempt} in ${delayMs} ms`);
	},
	//Dropped to stay under the LRU bound. fetchSimilarCardsForCard already told
	//its caller to expect a value, so without a terminal state here the card
	//sits loading forever. Settle it with the same empty sentinel the give-up
	//path uses. Deliberately NOT recorded in transportFailedVersions: that map
	//drives the 'online' re-demand loop, and re-demanding every dropped key at
	//once is the storm this bound exists to prevent.
	onDrop: (cardID) => {
		console.warn(`[similarity] ${cardID} dropped to stay under the pending bound; settling it as empty`);
		store.dispatch({type: UPDATE_CARD_SIMILARITY, card_id: cardID, similarity: {}});
	}
});

//Editing similarity is keyed by normalized-card object identity: the main
//thread and corpus-worker forwarding paths share that canonical object for a
//given content version, while each edit produces a new one. Keeping this
//coordinator separate avoids an unsaved edit cancelling a committed-card
//request for the same card ID.
const editingRetryCoordinator = new SimilarityRetryCoordinator({
	maxPending: 1,
	maxConcurrent: 1,
	onRetry: (cardID, attempt, delayMs) => {
		console.log(`[similarity] editing card ${cardID} retry ${attempt} in ${delayMs} ms`);
	},
	onDrop: (cardID) => {
		console.warn(`[similarity] editing card ${cardID} dropped to stay under the pending bound; settling it as unfetched`);
		//Stamp the settle with the DROPPED key's version (the callback only
		//knows the key). A drop only happens when a different card's request
		//displaced this one, so the reducer's version gate makes this settle a
		//no-op there — it must never clear the displacing request's pending
		//dim or overwrite its slot.
		store.dispatch({type: EDITING_UPDATE_SIMILAR_CARDS, similarity: {}, version: lastEditingVersionByID.get(cardID) || 0});
		lastEditingVersionByID.delete(cardID);
	}
});
const editingCardVersions = new WeakMap<Card, number>();
let nextEditingCardVersion = 1;
//The most recent content version requested per editing-card id, so the onDrop
//settle above (which only receives the key) can version-stamp its dispatch.
//Bounded by the editing coordinator's maxPending of 1 plus completed sessions'
//ids, which are tiny and cleared on drop.
const lastEditingVersionByID = new Map<CardID, number>();

const editingCardVersion = (card : Card) : number => {
	const existing = editingCardVersions.get(card);
	if (existing !== undefined) return existing;
	const result = nextEditingCardVersion++;
	editingCardVersions.set(card, result);
	return result;
};

//PERF HARNESS ONLY: the Firestore emulator has no deployed cloud functions,
//so every similarCards call fails CORS. Left alone, each demand burns
//MAX_CONSECUTIVE_TRANSPORT_ERRORS network attempts with exponential backoff
//while the similar-cards reference block sits in preview — tens of seconds
//of worker contention that made the harness's post-commit measurements
//nondeterministic. Settle immediately with the same terminal empty-result
//sentinel the give-up path produces, so the fingerprint fallback renders at
//once. Never true in dev/prod: EMULATOR_TARGET comes from the
//`firebase-emulator` localStorage flag the harness sets.
const similarityUnavailable = Boolean(EMULATOR_TARGET);

//WHO IS ASKING, as a number the retry coordinator can version by. Every
//answer depends on the asker (which cards they may read, for key cards since
//#796; for a query, also permission to ask at all), and the reducer drops
//cached answers when permissions change — but an answer
//already IN FLIGHT would otherwise land after that drop and be cached for the
//new asker, and a re-ask would coalesce into it (#685 review). Any change of
//the permissions object or the uid is a new epoch: the new ask supersedes the
//old chain, and an old chain that lands anyway is discarded unsettled.
const askerEpoch = createAskerEpoch();
const currentAskerEpoch = (state : State) : number => askerEpoch(
	state.user ? state.user.userPermissions : undefined,
	state.user && state.user.user ? state.user.user.uid : ''
);

const fetchSimilarCards = (cardID : CardID, lastUpdated : MillisecondsSinceEpoch, dispatch : (action : unknown) => unknown) => {
	let consecutiveTransportErrors = 0;
	if (similarityUnavailable) {
		dispatch({type: UPDATE_CARD_SIMILARITY, card_id: cardID, similarity: {}});
		return;
	}
	//The answer is the asker's (#796): one that lands after permissions
	//changed was filtered for someone else, and the reducer already dropped
	//this card's entry at the change, so cache nothing and ask again for the
	//current asker — deferred a task, because the coordinator removes this
	//run's entry only once it settles. Returns whether it settled.
	const epoch = currentAskerEpoch(store.getState() as State);
	const settle = (similarity : Record<CardID, number>) : boolean => {
		if (currentAskerEpoch(store.getState() as State) !== epoch) {
			setTimeout(() => fetchSimilarCardsIfEnabled(cardID), 0);
			return false;
		}
		dispatch({type: UPDATE_CARD_SIMILARITY, card_id: cardID, similarity});
		return true;
	};
	retryCoordinator.request(cardID, lastUpdated, async (_, isCurrent) : Promise<SimilarityRetryOutcome> => {
		let result : SimilarCardsResponseData;
		try {
			result = await similarCards(cardID, lastUpdated);
			consecutiveTransportErrors = 0;
		} catch (error) {
			consecutiveTransportErrors++;
			if (consecutiveTransportErrors < MAX_CONSECUTIVE_TRANSPORT_ERRORS) {
				console.warn(`[similarity] transport failure for ${cardID}; retrying (${consecutiveTransportErrors}/${MAX_CONSECUTIVE_TRANSPORT_ERRORS}):`, error);
				return 'retry';
			}
			console.warn(`[similarity] transport failure for ${cardID}; giving up after ${consecutiveTransportErrors} attempts:`, error);
			if (!isCurrent()) return 'done';
			//Settle preview consumers now, but remember this was transport—not a
			//semantic empty result—so online recovery can demand it again.
			if (settle({})) transportFailedVersions.set(cardID, lastUpdated);
			return 'done';
		}
		if (!isCurrent()) return 'done';

		if (result.success == false) {
			if (result.code == 'stale-embedding' && Date.now() - lastUpdated < TIME_TO_WAIT_FOR_STALE) {
				return 'retry';
			}
			console.warn(`similarCards failed: ${result.code}: ${result.error}`);
			//Signal that it failed but still did get a response, so the results are now final.
			settle({});
			return 'done';
		}

		if (settle(Object.fromEntries(result.cards))) transportFailedVersions.delete(cardID);
		return 'done';
	});
};

const similarCardsForQueryCallable = httpsCallable<SimilarCardsForQueryRequestData, SimilarCardsForQueryResponseData>(functions, 'similarCardsForQuery');

//Neighbours of a free-text query (#685), for the similar-to-query filter. The
//key is querySimilarityKey's; the answer lands in the similarity map under it.
//Every outcome settles the key — an empty map is the reducer's "final, nothing
//matched" — because the filter reports preview until the key exists, and a
//find dialog left saying "loading" forever is worse than an empty result.
//Transport failures retry a few times through the same coordinator as key
//cards; a refused or invalid query does not.
const fetchQuerySimilarity = (key : string, dispatch : (action : unknown) => unknown) => {
	const epoch = currentAskerEpoch(store.getState() as State);
	const settle = (similarity : Record<CardID, number>) => {
		if (currentAskerEpoch(store.getState() as State) !== epoch) {
			//Not this asker's answer. Nothing was cached for the key (the
			//reducer drop found nothing to drop), so no recompute will ask
			//again on its own and the filter would sit in preview: ask for the
			//current asker now. Deferred a task, because the coordinator
			//removes this run's entry only once it settles.
			setTimeout(() => fetchSimilarCardsIfEnabled(key), 0);
			return;
		}
		dispatch({type: UPDATE_CARD_SIMILARITY, card_id: key, similarity});
	};
	const parsed = parseQuerySimilarityKey(key);
	if (!parsed || !parsed.query || similarityUnavailable) {
		settle({});
		return;
	}
	let consecutiveTransportErrors = 0;
	retryCoordinator.request(key, epoch, async (_, isCurrent) : Promise<SimilarityRetryOutcome> => {
		let result : SimilarCardsForQueryResponseData;
		try {
			const response = await similarCardsForQueryCallable({query: parsed.query, card_type: parsed.cardType});
			result = response.data;
		} catch (error) {
			consecutiveTransportErrors++;
			if (consecutiveTransportErrors < MAX_CONSECUTIVE_TRANSPORT_ERRORS) {
				console.warn(`[similarity] transport failure for query; retrying (${consecutiveTransportErrors}/${MAX_CONSECUTIVE_TRANSPORT_ERRORS}):`, error);
				return 'retry';
			}
			console.warn(`[similarity] transport failure for query; giving up after ${consecutiveTransportErrors} attempts:`, error);
			if (isCurrent()) settle({});
			return 'done';
		}
		if (!isCurrent()) return 'done';
		if (result.success == false) {
			console.warn(`similarCardsForQuery failed: ${result.code}: ${result.error}`);
			settle({});
			return 'done';
		}
		settle(Object.fromEntries(result.cards));
		return 'done';
	});
};

//Returns true if you should expect an UPDATE_CARD_SIMLIARITY for that cardID in the future, and false if not.
export const fetchSimilarCardsIfEnabled = (cardID : CardID) : boolean => {
	if (!QDRANT_ENABLED) return false;
	const state = store.getState() as State;

	const similarity = selectCardSimilarity(state);

	if (similarity[cardID]) {
		return false;
	}

	if (isQuerySimilarityKey(cardID)) {
		//The callable refuses a user without AI permission; settle at once
		//rather than spend a round trip on a known refusal. Returns true
		//either way: the settle is the UPDATE_CARD_SIMILARITY promised.
		if (!selectUserMayUseAI(state)) {
			store.dispatch({type: UPDATE_CARD_SIMILARITY, card_id: cardID, similarity: {}});
			return true;
		}
		fetchQuerySimilarity(cardID, store.dispatch);
		return true;
	}

	const cards = selectRawCards(state);
	const card = cards[cardID];
	if (!card) {
		console.warn(`Couldn't fetch similarity for missing card ${cardID}`);
		return false;
	}
	//This will return immediately. The coordinator coalesces the main-thread
	//and corpus-worker triggers for this exact card version.
	//timestampToMillis, not .toMillis() (#755): a legacy V1 IndexedDB
	//snapshot written before saves used toWire can hold bare
	//{seconds, nanoseconds} husks with no marker, and those reach
	//main-thread Redux — on such a card .toMillis() is a TypeError. This
	//was the last unguarded wire-shape .toMillis() on the read path.
	fetchSimilarCards(cardID, timestampToMillis(card?.updated, 0), store.dispatch);
	return true;
};

if (typeof window !== 'undefined') {
	window.addEventListener('online', () => {
		//The coordinator removes completed entries immediately after their run
		//settles; defer one task so an online event racing the final failure can
		//start a fresh request instead of coalescing into that completed run.
		setTimeout(() => {
			for (const [cardID, version] of transportFailedVersions) {
				const card = selectRawCards(store.getState() as State)[cardID];
				if (!card || timestampToMillis(card.updated, 0) !== version) {
					transportFailedVersions.delete(cardID);
					continue;
				}
				transportFailedVersions.delete(cardID);
				fetchSimilarCards(cardID, version, store.dispatch);
			}
			const editingCard = transportFailedEditingCard;
			if (editingCard) {
				transportFailedEditingCard = null;
				const current = (store.getState() as State).editor?.card;
				if (current?.id === editingCard.id) fetchSimilarCardsToCardContent(editingCard, store.dispatch);
			}
		}, 0);
	});
}

const fetchSimilarCardsToCardContent = (card : Card, dispatch : (action : unknown) => unknown) => {
	const version = editingCardVersion(card);
	//PERF HARNESS ONLY: see similarityUnavailable above — the editing-card
	//variant storms the same unreachable endpoint while the user types.
	if (similarityUnavailable) {
		dispatch({type: EDITING_UPDATE_SIMILAR_CARDS, similarity: {}, version});
		return;
	}
	const embeddableCard = pickEmbeddableCard(card);
	let consecutiveTransportErrors = 0;
	//Mark the draft's similarity as pending BEFORE handing the request to the
	//coordinator: from this moment any rendered similar-cards content is known
	//to lag the draft, so the UI dims it. Dispatching first also means the
	//coordinator's synchronous onDrop of a displaced key (stamped with the OLD
	//version) can never clear this new pending. A duplicate demand for the
	//same content version is a reducer no-op, mirroring the coordinator's own
	//coalescing.
	lastEditingVersionByID.set(card.id, version);
	dispatch({type: EDITING_SIMILARITY_PENDING, version});
	editingRetryCoordinator.request(card.id, version, async (_, isCurrent) : Promise<SimilarityRetryOutcome> => {
		let result : SimilarCardsResponseData;
		try {
			result = await similarCardsForRawCard(embeddableCard);
			consecutiveTransportErrors = 0;
		} catch (error) {
			consecutiveTransportErrors++;
			if (consecutiveTransportErrors < MAX_CONSECUTIVE_TRANSPORT_ERRORS) {
				console.warn(`[similarity] transport failure for editing card ${card.id}; retrying (${consecutiveTransportErrors}/${MAX_CONSECUTIVE_TRANSPORT_ERRORS}):`, error);
				return 'retry';
			}
			console.warn(`[similarity] transport failure for editing card ${card.id}; giving up after ${consecutiveTransportErrors} attempts:`, error);
			if (!isCurrent()) return 'done';
			transportFailedEditingCard = card;
			dispatch({type: EDITING_UPDATE_SIMILAR_CARDS, similarity: {}, version});
			return 'done';
		}
		if (!isCurrent()) return 'done';

		if (result.success == false) {
			console.warn(`similarCards failed: ${result.code}: ${result.error}`);
			dispatch({
				type: EDITING_UPDATE_SIMILAR_CARDS,
				//Signal that it failed but still did get a response, so the results are now final.
				similarity: {},
				version
			});
			return 'done';
		}

		dispatch({
			type: EDITING_UPDATE_SIMILAR_CARDS,
			similarity: Object.fromEntries(result.cards),
			version
		});
		transportFailedEditingCard = null;
		return 'done';
	});
};

//Returns true if you should expect an UPDATE_CARD_SIMLIARITY for that cardID in the future, and false if not.
export const fetchSimilarCardsForCardIfEnabled = (card : Card) : boolean => {
	if (!QDRANT_ENABLED) return false;
	//This returns immediately. Duplicate main-thread/worker demand for the
	//same canonical editing-card object is coalesced while pending; a later
	//content version cancels the old chain and suppresses its late result.
	fetchSimilarCardsToCardContent(card, store.dispatch);
	return true;
};
