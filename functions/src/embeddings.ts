import {
	openai_endpoint,
} from './openai.js';

import {
	Card,
	CardID
} from './types.js';

import {
	CardSimilarityItem,
	EmbeddableCard,
	SimilarCardsRequestData,
	SimilarCardsResponseData,
	SemanticSortRequestData,
	SemanticSortResponseData,
	SimilarCardsForQueryRequestData,
	SimilarCardsForQueryResponseData
} from '../../shared/types.js';

import {
	CARD_VISIBILITY_FIELD_MASK,
	CardVisibilityFields,
	CardVisibilityReader,
	QUERY_SIMILARITY_RESULT_LIMIT,
	SimilarityViewer,
	cardIDsVisibleToViewer,
	escapeQueryForCardBody,
	filterSimilarityToViewer,
	validateQuerySimilarityRequest,
	viewerMayReadCard
} from '../../shared/query-similarity.js';

import {
	CARD_TYPE_CONFIGURATION,
	DEFAULT_CARD_TYPE
} from '../../shared/card_fields.js';

import {
	innerTextForHTML
} from '../../shared/util.js';

import {
	overrideDocument
} from '../../shared/document.js';

import {
	DEV_MODE,
	QDRANT_API_KEY,
	QDRANT_CLUSTER_URL,
	throwIfUserMayNotUseAI,
	userPermissions,
	db
} from './common.js';

import {
	CARDS_COLLECTION
} from '../../shared/collection-constants.js';

import {
	DEFAULT_REINDEX_PAGE_SIZE,
	UNCHANGED_PAYLOAD_BATCH,
	ReindexPageResult,
	chunked,
	nextCursorFor,
	pageOverBudget,
	reindexDecision
} from '../../shared/reindex-paging.js';


import {
	FieldPath,
	Timestamp
} from 'firebase-admin/firestore';

import {
	QdrantClient
} from '@qdrant/js-client-rest';

import {
	v4 as uuidv4
} from 'uuid';

import {
	FirestoreEvent,
	Change,
	DocumentSnapshot
} from 'firebase-functions/v2/firestore';

import {
	CallableRequest,
	HttpsError
} from 'firebase-functions/v2/https';

import { createRequire } from 'module';

const require = createRequire(import.meta.url);

//The highest number of cards there might ever be.
const MAX_EMBEDDINGS = 100000;

// Lazy-init jsdom so non-NLP Cloud Functions don't pay the JSDOM cold start cost.
let jsdomInitialized = false;
const ensureJsdom = () => {
	if (jsdomInitialized) return;
	// eslint-disable-next-line @typescript-eslint/no-var-requires
	const { JSDOM } = require('jsdom');
	const dom = new JSDOM();
	overrideDocument(dom.window.document);
	jsdomInitialized = true;
};

const QDRANT_ENABLED = openai_endpoint && QDRANT_API_KEY && QDRANT_CLUSTER_URL;

//Duplicated in tools/qdrant.ts as QDRANT_*_COLLECTION_NAME
const EMBEDDING_TYPES = {
	'openai.com-text-embedding-ada-002': {
		length: 1536,
		provider: 'openai.com',
		model: 'text-embedding-ada-002'
	}
} as const;

//All of the versions of content extraction pipelines; when a new one is
//created, a new index should be added an CURRENT_EMBEDDING_VERSION Should be
//incremented. When adding one, add it like: `0 | 1` and set
//CURRENT_EMBEDDING_VERSION to the new number. When you deploy
//updateCardEmbedding, reindexCardEmbeddings, and similarCards, it will use only
//the new version, which means you should call `npx tsx tools/cli.ts reindex-card-embeddings`.
//Note there's currently no tool to remove the old embeddings, although it
//should be pretty simple to do one by looking at getExistingPoint and using
//client.delete() with the filter condition for the old version.
type EmbeddingVersion = 0 | 1;
const CURRENT_EMBEDDING_VERSION : EmbeddingVersion = 1;

type EmbeddingType = keyof typeof EMBEDDING_TYPES;
type EmbeddingVector = number[];

const DEFAULT_EMBEDDING_TYPE : EmbeddingType = 'openai.com-text-embedding-ada-002';
const DEFAULT_EMBEDDING_TYPE_INFO = EMBEDDING_TYPES[DEFAULT_EMBEDDING_TYPE];

const PAYLOAD_CARD_ID_KEY = 'card_id';
const PAYLOAD_VERSION_KEY = 'extraction_version';
const PAYLOAD_CONTENT_KEY = 'content';
const QDRANT_BASE_COLLECTION_NAME = DEFAULT_EMBEDDING_TYPE;
const QDRANT_DEV_COLLECTION_NAME = 'dev-' + QDRANT_BASE_COLLECTION_NAME;
const QDRANT_PROD_COLLECTION_NAME = 'prod-' + QDRANT_BASE_COLLECTION_NAME;
const QDRANT_COLLECTION_NAME = DEV_MODE ? QDRANT_DEV_COLLECTION_NAME : QDRANT_PROD_COLLECTION_NAME;

class Embedding {
	_type : EmbeddingType = 'openai.com-text-embedding-ada-002';
	_vector : EmbeddingVector = [];

	constructor(type: EmbeddingType, vector : EmbeddingVector) {
		const typeInfo = EMBEDDING_TYPES[type];
		if (!typeInfo) throw new Error(`Unknown type: ${type}`);
		if (vector.length != typeInfo.length) throw new Error(`Invalid length: expected ${typeInfo.length}, got ${vector.length}`);
		this._type = type;
		this._vector = vector;
	}

	get vector() : EmbeddingVector {
		return this._vector;
	}

	get type() : EmbeddingType {
		return this._type;
	}
}


const formatDate = (date :  Date) : string => {
	const year = date.getFullYear();
	const month = (date.getMonth() + 1).toString().padStart(2, '0'); // Months are 0-indexed, so add 1
	const day = date.getDate().toString().padStart(2, '0');

	return `${year}/${month}/${day}`;
};

type SimpleTimestamp = {
	seconds: number;
	nanoseconds: number;
};

//Gets the date when it might be a literal Timestamp or just an object with {seconds, nanoseconds}
const toDate = (time : SimpleTimestamp) : Date => {
	if ('toDate' in time && typeof time.toDate == 'function') return time.toDate();
	if ('seconds' in time) return new Date(time.seconds * 1000);
	console.warn(`No time, using now: ${time}`);
	return new Date();
};

export const textContentForEmbeddingForCard = (card : EmbeddableCard) : string => {
	ensureJsdom();
	//Every time this function is updated, CURRENT_EMBEDDING_VERSION should be incremented.

	//TODO: ideally this would literally be the cardPlainContent implementation from src/util.ts
	//This is now possible because cardPlainContent is now in shared/util.ts.
	const parts : string[] = [];
	//Working-notes titles used to be generated from the viewer's corpus and
	//were excluded here; they are authored (usually empty) now, like any
	//other type's. CURRENT_EMBEDDING_VERSION is deliberately NOT bumped: the
	//text is unchanged for every card whose title is empty — which, after
	//the cutover script clears the generated ones, is every working-notes
	//card — so a bump would re-embed the whole corpus for nothing.
	const title = card.title || '';
	if (title) parts.push(title);
	const body = innerTextForHTML(card.body, true);
	if (body) parts.push(body);
	const commentary = innerTextForHTML(card.commentary || '', true);
	if (commentary) parts.push(commentary);
	if (parts.length == 0) return '';
	const created = toDate(card.created);
	const suffix = '\n\n' + formatDate(created) + '\n' + card.card_type;
	return parts.join('\n') + suffix;
};


export const embeddingForContent = async (cardContent : string) : Promise<Embedding> => {

	if (DEFAULT_EMBEDDING_TYPE_INFO.provider != 'openai.com') throw new Error(`Unsupported provider: ${DEFAULT_EMBEDDING_TYPE_INFO.provider}`);

	if (!openai_endpoint) throw new Error('No openai_endpoint');

	//TODO: try/catch
	const result = await openai_endpoint.embeddings.create({
		model: DEFAULT_EMBEDDING_TYPE_INFO.model,
		input: cardContent
	});

	const vector = result.data[0].embedding;

	return new Embedding(DEFAULT_EMBEDDING_TYPE, vector);
};

type PointPayload = {
	//Indexed
	//Same as PAYLOAD_CARD_ID_KEY
	card_id: CardID;
	//Indexed
	//Same as PAYLOAD_VERSION_KEY
	extraction_version: EmbeddingVersion;
	//Same as PAYLOAD_CONTENT_KEY
	content: string,
	//when the point was updated. timestamp in milliseconds since epoch
	last_updated: number,
	//These next two fields are just useful for visualization in the dashboard.
	card_type: string,
	//timestamp in milliseconds since epoch
	card_created: number
}

type Point = {
	id: string,
	vector? : EmbeddingVector,
	payload?: PointPayload
};


//A subset of Point
type PointSummary = {
	id: string,
	payload?: {
		content: string,
		extraction_version?: EmbeddingVersion
	},
	vector?: EmbeddingVector
};

type GetPointsOptions = {
	includePayload? : boolean | (keyof PointPayload)[],
	includeVector? : boolean
};

const DEFAULT_SIMLIAR_POINTS_LIMIT = 500;

class EmbeddingStore {
	_type : EmbeddingType = 'openai.com-text-embedding-ada-002';
	_version : EmbeddingVersion = 0;
	_qdrant : QdrantClient;

	constructor(type : EmbeddingType = 'openai.com-text-embedding-ada-002', version : EmbeddingVersion = 0) {
		if (!QDRANT_ENABLED) throw new Error('Qdrant not enabled');
		this._type = type;
		this._version = version;
		this._qdrant = new QdrantClient({
			url: QDRANT_CLUSTER_URL,
			apiKey: QDRANT_API_KEY
		});
	}

	get dim() : number {
		return EMBEDDING_TYPES[this._type].length;
	}

	//cardID is the key card to leave out of its own neighbours; null for a
	//vector that is no card's (a query, #685).
	async similarPoints(cardID : CardID | null, vector : EmbeddingVector, limit : number = DEFAULT_SIMLIAR_POINTS_LIMIT) : Promise<CardSimilarityItem[]> {
		const points = await this._qdrant.search(QDRANT_COLLECTION_NAME, {
			vector,
			limit,
			filter: {
				must_not: cardID === null ? [] : [
					{
						key: PAYLOAD_CARD_ID_KEY,
						match: {
							value: cardID
						}
					},
				],
				must: [

					{
						key: PAYLOAD_VERSION_KEY,
						match: {
							value: CURRENT_EMBEDDING_VERSION
						}
					}
				]
			},
			with_payload: [
				PAYLOAD_CARD_ID_KEY
			],
			with_vector: false
		});

		return points.map(point => {
			if (!point.payload) throw new Error('No payload as expected');
			const cardID = point.payload[PAYLOAD_CARD_ID_KEY] as string || '';
			return [cardID, point.score];
		});
	}

	async getExistingPointsVectors(cardIDs : CardID[]) : Promise<Record<CardID, EmbeddingVector>> {
		const existingPoints = await this._qdrant.scroll(QDRANT_COLLECTION_NAME, {
			filter: {
				must: [
					{
						key: PAYLOAD_CARD_ID_KEY,
						match: {
							any: cardIDs
						}
					},
					{
						key: PAYLOAD_VERSION_KEY,
						match: {
							value: CURRENT_EMBEDDING_VERSION
						}
					}
				]
			},
			limit: MAX_EMBEDDINGS,
			with_vector: true
		});
		const result =  Object.fromEntries(existingPoints.points.map(point => {
			const cardID = point.payload?.card_id;
			if (!cardID) throw new Error('No card_id as expected');
			if (!point.vector) throw new Error('No vector as expected');
			return [cardID, point.vector];
		}));

		if (Object.keys(result).length != cardIDs.length) {
			const missingIDs = cardIDs.filter(cardID => !result[cardID]);
			console.warn(`Got ${Object.keys(result).length} vectors. Missing vectors for ${missingIDs.length} cards: ${missingIDs.join(', ')}`);
		}

		return result;
	}

	//TODO: more clever typing so we can affirmatively say if the Point has a payload and/or vector fields
	async getExistingPoint(cardID : CardID, opts : GetPointsOptions = {}) : Promise<Point | null> {
		const defaultOpts : Required<GetPointsOptions> = {includePayload: false, includeVector: false};
		const finalOpts : Required<GetPointsOptions> = {...defaultOpts, ...opts};

		const existingPoints = await this._qdrant.scroll(QDRANT_COLLECTION_NAME, {
			filter: {
				must: [
					{
						key: PAYLOAD_CARD_ID_KEY,
						match: {
							value: cardID
						}
					},
					{
						key: PAYLOAD_VERSION_KEY,
						match: {
							value: CURRENT_EMBEDDING_VERSION
						}
					}
				]
			},
			with_vector: finalOpts.includeVector,
			with_payload: finalOpts.includePayload
		});
		if (existingPoints.points.length == 0) return null;
		const existingPoint = existingPoints.points[0];
		return {
			id: existingPoint.id as string,
			vector: existingPoint.vector ? existingPoint.vector as EmbeddingVector : undefined,
			payload: existingPoint.payload as PointPayload
		};
	}

	async getExistingPointAnyVersion(cardID : CardID, opts : GetPointsOptions = {}) : Promise<Point | null> {
		const defaultOpts : Required<GetPointsOptions> = {includePayload: false, includeVector: false};
		const finalOpts : Required<GetPointsOptions> = {...defaultOpts, ...opts};

		const existingPoints = await this._qdrant.scroll(QDRANT_COLLECTION_NAME, {
			filter: {
				must: [
					{
						key: PAYLOAD_CARD_ID_KEY,
						match: {
							value: cardID
						}
					}
				]
			},
			with_vector: finalOpts.includeVector,
			with_payload: finalOpts.includePayload
		});
		if (existingPoints.points.length == 0) return null;
		const existingPoint = existingPoints.points[0];
		return {
			id: existingPoint.id as string,
			vector: existingPoint.vector ? existingPoint.vector as EmbeddingVector : undefined,
			payload: existingPoint.payload as PointPayload
		};
	}

	//cardInfo if provided will be consulted instead of going out to hit the endpoint.
	async updateCard(card : Card, cardsContent? : Record<CardID, PointSummary>) : Promise<void> {

		const text = textContentForEmbeddingForCard(card);

		let existingPoint : PointSummary | null = null;
		if (cardsContent) {
			existingPoint = cardsContent[card.id];
		}
		if (!existingPoint) {
			if (cardsContent) console.log(`No existing point for ${card.id} despite cardsContent being provided. Will fetch it from the endpoint.`);
			existingPoint = await this.getExistingPointAnyVersion(card.id, {includePayload: true, includeVector: true});
		}

		if (existingPoint && existingPoint.payload && existingPoint.payload.content === text && existingPoint.payload.extraction_version === CURRENT_EMBEDDING_VERSION) {
			//The embedding exists and is up to date, no need to recompute the
			//embedding. We do still want to update the timestamp in the vector
			//store though, so in the future last_updated will note that it's
			//current as of this moment, not when the embedding changed...
			//because a card itself doesn't know the timestamp when the
			//embeddable content last changed.
			await this._qdrant.setPayload(QDRANT_COLLECTION_NAME, {
				points: [
					existingPoint.id
				],
				payload: {
					last_updated: Date.now()
				}
			});

			console.log(`Updated the metadata for ${card.id} (${existingPoint.id}) because its embedding had not changed (version ${existingPoint.payload.extraction_version})`);
			return;
		}

		let embedding : Embedding;
		if (existingPoint && existingPoint.payload && existingPoint.payload.content === text && existingPoint.vector) {
			//Content is the same, reuse the existing vector
			embedding = new Embedding(DEFAULT_EMBEDDING_TYPE, existingPoint.vector);
			console.log(`Reused existing embedding for ${card.id} because content unchanged, updating from version ${existingPoint.payload.extraction_version} to ${CURRENT_EMBEDDING_VERSION}`);
		} else {
			//Content changed or no existing embedding, generate new one
			embedding = await embeddingForContent(text);
		}
	
		//Qdrant requires either an integer key or a literal UUID
		//We want to reuse the id to upsert if we can.
		const id = existingPoint ? existingPoint.id : uuidv4();

		const payload : PointPayload = {
			card_id: card.id,
			extraction_version: CURRENT_EMBEDDING_VERSION,
			content: text,
			last_updated: Date.now(),
			card_type: card.card_type,
			card_created: card.created.toMillis()
		};

		await this._qdrant.upsert(QDRANT_COLLECTION_NAME, {
			points: [
				{
					id,
					vector: embedding.vector,
					payload
				}
			]
		});

		console.log(`Stored embedding for ${card.id} (${id})`);
	}

	async deleteCard(card : Card) : Promise<void> {
		const existingPoint = await this.getExistingPoint(card.id);
		if (!existingPoint) return;
		await this._qdrant.delete(QDRANT_COLLECTION_NAME, {
			points: [
				existingPoint.id
			]
		});
	}
}

export const EMBEDDING_STORE = QDRANT_ENABLED ? new EmbeddingStore() : null; 

export const processCardEmbedding = async (event : FirestoreEvent<Change<DocumentSnapshot> | undefined, {cardID: string;}>) => {

	const change = event.data;

	//Note: this will be called not only when a card's text properties change,
	//but also for example when a referenced card's references_inbound changes.
	//When cards are created and first saved they often are empty, and then
	//later they have their first text and concepts added.

	if (!change) {
		console.warn('No data');
		return;
	}

	if (!EMBEDDING_STORE) {
		console.warn('Qdrant not enabled, skipping');
		return;
	}
	if (!change.after.exists) {
		//Put ID after the data because of issue #672.
		const card = {...change.before.data(), id : change.before.id} as Card;
		await EMBEDDING_STORE.deleteCard(card);
		return;
	}
	//Put ID after the data because of issue #672.
	const card = {...change.after.data(), id : change.after.id} as Card;
	await EMBEDDING_STORE.updateCard(card);
};

const TOO_MANY_ERRORS = 5;

//One page of the reindex (#783): the cards after `cursor` in document-id
//order, the payloads (no vectors) of just their points at any version, a
//decision per card (reindexDecision), batched last_updated touches for the
//unchanged ones and an updateCard for the rest. The caller loops pages;
//tools/cli.ts does, after a deploy, and reports each one.
export const reindexCardEmbeddings = async (cursor : string | null = null, pageSize = DEFAULT_REINDEX_PAGE_SIZE) : Promise<ReindexPageResult> => {
	const empty : ReindexPageResult = {nextCursor: null, processed: 0, touched: 0, reused: 0, embedded: 0, failed: 0, failures: []};
	if (!EMBEDDING_STORE) {
		console.warn('Qdrant not enabled, skipping');
		return empty;
	}
	let pageQuery = db.collection(CARDS_COLLECTION).orderBy(FieldPath.documentId()).limit(pageSize);
	if (cursor) pageQuery = pageQuery.startAfter(cursor);
	const page = await pageQuery.get();
	const cards = page.docs.map(snapshot => ({...snapshot.data(), id: snapshot.id} as Card));
	if (!cards.length) return empty;

	//Payloads only, any version, for exactly these cards.
	const cardIDs = cards.map(card => card.id);
	const pointsByCard : Record<CardID, PointSummary> = {};
	for (const ids of chunked(cardIDs, 100)) {
		const found = await EMBEDDING_STORE._qdrant.scroll(QDRANT_COLLECTION_NAME, {
			filter: {must: [{key: PAYLOAD_CARD_ID_KEY, match: {any: ids}}]},
			limit: ids.length * 4,
			with_payload: {include: [PAYLOAD_CONTENT_KEY, PAYLOAD_CARD_ID_KEY, PAYLOAD_VERSION_KEY]},
			with_vector: false
		});
		for (const point of found.points) {
			const cardID = point.payload?.card_id as CardID | undefined;
			if (!cardID) continue;
			pointsByCard[cardID] = {id: String(point.id), payload: {content: String(point.payload?.content || ''), extraction_version: ((point.payload?.extraction_version as EmbeddingVersion | undefined) || 0) as EmbeddingVersion}};
		}
	}

	const result : ReindexPageResult = {...empty};
	const toTouch : string[] = [];
	const startedAt = Date.now();
	let lastProcessedID : string | null = null;
	let errCount = 0;
	try {
		for (const card of cards) {
			if (pageOverBudget(startedAt, Date.now(), result.processed)) break;
			const existing = pointsByCard[card.id];
			//Everything per card inside the try, text extraction included: the
			//first DEV walk reached page 94 of 94 and then aborted the whole
			//page on one malformed document (`created` undefined), which the
			//old code's per-card try had swallowed inside updateCard. A bad
			//card is a failure in the page's report, not the end of the page.
			try {
				const text = textContentForEmbeddingForCard(card);
				const decision = reindexDecision(text, existing ? existing.payload : null, CURRENT_EMBEDDING_VERSION);
				if (decision === 'touch') {
					toTouch.push(existing.id);
					result.touched++;
				} else {
					if (decision === 'reuse-vector') {
						//The vector, for this card only: the page lookup left vectors out.
						const withVector = await EMBEDDING_STORE.getExistingPointAnyVersion(card.id, {includePayload: true, includeVector: true});
						await EMBEDDING_STORE.updateCard(card, withVector ? {[card.id]: withVector} : undefined);
						result.reused++;
					} else {
						await EMBEDDING_STORE.updateCard(card, existing ? {[card.id]: existing} : {});
						result.embedded++;
					}
					errCount = 0;
				}
			} catch (err) {
				console.warn(`${card.id} failed: ${String(err)}`);
				result.failed++;
				result.failures.push(`${card.id}: ${String(err)}`);
				errCount++;
				if (errCount > TOO_MANY_ERRORS) throw new Error(`Received ${errCount} failures in a row so quitting (last: ${String(err)})`);
			}
			result.processed++;
			lastProcessedID = card.id;
		}
	} finally {
		//The touches collected so far land even when the page aborts.
		for (const ids of chunked(toTouch, UNCHANGED_PAYLOAD_BATCH)) {
			await EMBEDDING_STORE._qdrant.setPayload(QDRANT_COLLECTION_NAME, {points: ids, payload: {last_updated: Date.now()}});
		}
	}
	result.nextCursor = nextCursorFor(lastProcessedID, result.processed, cards.length, pageSize);
	console.log(`Reindex page: ${result.processed} of ${cards.length} cards (touched ${result.touched}, reused ${result.reused}, embedded ${result.embedded}, failed ${result.failed}) in ${Math.round((Date.now() - startedAt) / 1000)}s; next cursor ${result.nextCursor || 'none'}`);
	return result;
};

export const cleanupOldEmbeddings = async (versionsToDelete: EmbeddingVersion[]) : Promise<void> => {
	if (!EMBEDDING_STORE) {
		console.warn('Qdrant not enabled, skipping');
		return;
	}

	console.log(`Cleaning up embedding versions: ${versionsToDelete.join(', ')}`);

	const client = EMBEDDING_STORE._qdrant;

	for (const version of versionsToDelete) {
		console.log(`Deleting embeddings for version ${version}...`);

		try {
			const result = await client.delete(QDRANT_COLLECTION_NAME, {
				filter: {
					must: [{
						key: PAYLOAD_VERSION_KEY,
						match: {
							value: version
						}
					}]
				}
			});

			console.log(`Successfully deleted embeddings for version ${version}, operation: ${result.operation_id}`);
		} catch (error) {
			console.error(`Failed to delete embeddings for version ${version}:`, error);
			throw error;
		}
	}

	console.log('Done cleaning up old embeddings');
};

//Higher cosineSimilarity means more similar
const cosineSimilarity = (a : EmbeddingVector, b : EmbeddingVector) : number => {
	if (a.length != b.length) throw new Error(`Vectors are different lengths: ${a.length} and ${b.length}`);
	let dot = 0;
	let magA = 0;
	let magB = 0;
	for (let i = 0; i < a.length; i++) {
		dot += a[i] * b[i];
		magA += a[i] * a[i];
		magB += b[i] * b[i];
	}
	magA = Math.sqrt(magA);
	magB = Math.sqrt(magB);
	return dot / (magA * magB);
};

const MAXIMUM_SEMANTIC_SORT_CARDS = 500;

const POSITION_WEIGHT = 0.5; // Adjust this to balance between similarity and original order

const calculateScore = (
	cardIndex: number,
	insertIndex: number,
	newOrder: CardID[],
	vectors: Record<CardID, EmbeddingVector>,
	originalOrder: CardID[]
): number => {
	const card = originalOrder[cardIndex];
	const cardVector = vectors[card];
  
	//A neighbour with no vector (no embedding, or not readable by the caller
	//— see semanticSort) contributes nothing. It used to be passed to
	//cosineSimilarity as undefined and throw, so a vectorless card followed
	//by one with a vector failed the whole call — and the failure itself said
	//which of the ids had embeddings.
	let similarityScore = 0;
	if (insertIndex > 0) {
		const prevVector = vectors[newOrder[insertIndex - 1]];
		if (prevVector) similarityScore += cosineSimilarity(cardVector, prevVector);
	}
	if (insertIndex < newOrder.length) {
		const nextVector = vectors[newOrder[insertIndex]];
		if (nextVector) similarityScore += cosineSimilarity(cardVector, nextVector);
	}
  
	const positionScore = Math.abs(cardIndex - insertIndex);
  
	return similarityScore - POSITION_WEIGHT * positionScore;
};

//The I/O half of the similarity visibility check (shared/query-similarity.ts
//holds the decisions): one field-masked getAll for the named cards.
const readCardVisibility : CardVisibilityReader = async (cardIDs) => {
	const result = new Map<CardID, CardVisibilityFields>();
	if (!cardIDs.length) return result;
	const refs = cardIDs.map(cardID => db.collection(CARDS_COLLECTION).doc(cardID));
	const snapshots = await db.getAll(...refs, {fieldMask: [...CARD_VISIBILITY_FIELD_MASK]});
	for (const snapshot of snapshots) {
		if (snapshot.exists) result.set(snapshot.id, snapshot.data() as CardVisibilityFields);
	}
	return result;
};

const similarityViewer = async (uid : string | undefined) : Promise<SimilarityViewer> => ({
	uid: uid || '',
	permissions: uid ? (await userPermissions(uid)) as Record<string, unknown> | null : null
});

//Card ids (and slugs) are [a-zA-Z0-9_-]. Anything else cannot name a card,
//and a '/' would make doc() throw — an internal error rather than an answer.
const LEGAL_CARD_ID = /^[a-zA-Z0-9_-]+$/;

//Reorders the given cards so that similar ones sit together (the bulk-import
//dialog's export order).
//
//VISIBILITY (#796): it takes any caller and any ids, and an embedding places
//a card next to what it is about — so a card the caller may not read is
//treated exactly as a card with no embedding (left where it falls, compared
//with nothing). Otherwise naming an unpublished id would say what it is
//about, and whether it exists, as similarCards' source gate refuses to.
export const semanticSort = async (request: CallableRequest<SemanticSortRequestData>): Promise<SemanticSortResponseData> => {
	if (!EMBEDDING_STORE) {
		throw new Error('No embedding store');
	}
	const cards : unknown = request.data?.cards;
	if (!Array.isArray(cards) || !cards.every(cardID => typeof cardID === 'string' && LEGAL_CARD_ID.test(cardID))) {
		throw new HttpsError('invalid-argument', 'cards must be a list of card ids');
	}
	const originalOrder : CardID[] = [...cards];

	if (originalOrder.length < 2) return { cards: originalOrder, swaps: 0 };

	if (originalOrder.length > MAXIMUM_SEMANTIC_SORT_CARDS) throw new Error(`Too many cards: ${originalOrder.length}`);

	const [allVectors, visible] = await Promise.all([
		EMBEDDING_STORE.getExistingPointsVectors(originalOrder),
		similarityViewer(request.auth?.uid).then(viewer => cardIDsVisibleToViewer(originalOrder, viewer, readCardVisibility))
	]);
	const vectors : Record<CardID, EmbeddingVector> = visible ? Object.fromEntries(Object.entries(allVectors).filter(([cardID]) => visible.has(cardID))) : allVectors;

	const newOrder: CardID[] = [];
	let swaps = 0;

	for (let i = 0; i < originalOrder.length; i++) {
		const card = originalOrder[i];
		if (!vectors[card]) {
			console.warn(`No embedding for ${card}`);
			newOrder.push(card);
			continue;
		}

		let bestScore = -Infinity;
		let bestIndex = 0;

		for (let j = 0; j <= newOrder.length; j++) {
			const score = calculateScore(i, j, newOrder, vectors, originalOrder);
			if (score > bestScore) {
				bestScore = score;
				bestIndex = j;
			}
		}

		newOrder.splice(bestIndex, 0, card);
		if (bestIndex !== newOrder.length - 1) swaps++;
	}

	console.log(`Made ${swaps} insertions over ${originalOrder.length} cards`);

	return { cards: newOrder, swaps };
};

//How many milliseconds of slop do we allow for last_updated check? This gets
//across that the server and client times might be out of sync. If this is too
//big, then the common case of 'create-a-card' (which gets a generic embedding
//for '') and then 'edit and paste' will erronously report that the old
//embedding is current, which will give a faux, generic embedding similiarity
//even after the card is edited (until the client refetches). We can set this
//quite small because the timestamps we're preparing all come from Google
//Servers (never a user's client machine), and we can assume their time is
//extremely accurate.
const LAST_UPDATED_EPISLON = 500;

//Cards similar to a key card: a published card's similar-cards block, the
//similar-cards filter, and (with live content) the editor's.
//
//WHO MAY CALL: anyone for a stored embedding — readers visiting a published
//card included. Handing live content (data.card) pays for an embedding call,
//so that needs AI permission.
//
//WHAT IT RETURNS (#796): only cards the caller may read, by the same filter
//similarCardsForQuery applies (filterSimilarityToViewer). Qdrant holds an
//embedding for every card, published or not, so unfiltered this handed any
//caller the ids and scores of unpublished neighbours. For the stored
//embedding the SOURCE card must be readable too, checked before anything
//about its point is reported: otherwise naming an unpublished id would tell
//a reader which published cards are near it (what it is about), and the
//error codes would say it exists and when it was edited. A caller who cannot
//read it is told exactly what a caller naming a missing card is.
//
//COST: a caller who may read every unpublished card pays nothing extra.
//Anyone else pays one masked read for the source card (either path) and one
//per distinct neighbour, at most DEFAULT_SIMLIAR_POINTS_LIMIT (500), per call — the
//trade-off #796 weighed against storing `published` in Qdrant.
export const similarCards = async (request : CallableRequest<SimilarCardsRequestData>) : Promise<SimilarCardsResponseData> => {
	const data = request.data;
	if (!EMBEDDING_STORE) {
		throw new Error('No embedding store');
	}

	if (!data || typeof data.card_id !== 'string' || !LEGAL_CARD_ID.test(data.card_id)) {
		return {
			success: false,
			code: 'unknown',
			error: 'card_id must be a card id'
		};
	}

	const viewer = await similarityViewer(request.auth?.uid);

	let vector : EmbeddingVector | null = null;

	if (data.card) {
		//We will hit the openai endpoint, so verify we're allowed.
		try {
			await throwIfUserMayNotUseAI(request.auth?.uid);
		} catch(err) {
			return {
				success: false,
				code: 'insufficient-permissions',
				error: String(err)
			};
		}

		if (data.card.id != data.card_id) {
			return {
				success: false,
				code: 'unknown',
				error: `Card.id was ${data.card.id} which did not match card_id: ${data.card_id}`
			};
		}

		const content = textContentForEmbeddingForCard(data.card);
		const embedding = await embeddingForContent(content);
		vector = embedding.vector;

	} else {
		//We'll use the embeddeding that is already stored. The visibility read
		//runs alongside the point fetch, but is ANSWERED first: nothing about
		//the point (missing, stale, its timestamp) may reach a caller who may
		//not read the card.
		const [point, mayRead] = await Promise.all([
			EMBEDDING_STORE.getExistingPoint(data.card_id, {includeVector: true, includePayload: ['last_updated']}),
			viewerMayReadCard(viewer, data.card_id, readCardVisibility)
		]);
		if (!point || !mayRead) {
			return {
				success: false,
				code: 'no-embedding',
				error: `Could not find embedding for ${data.card_id}`
			};
		}

		if (data.last_updated !== undefined) {
			const point_last_updated = point.payload?.last_updated;
			if (!point_last_updated) {
				return {
					success: false,
					code: 'unknown',
					error: 'Point didn\'t have last_updated as expected'
				};
			}
			if (!(point_last_updated >= data.last_updated - LAST_UPDATED_EPISLON)) {
				//Point is less current than epsilon
				return {
					success: false,
					code: 'stale-embedding',
					error: `Embedding has timestamp of ${point_last_updated} but card last_updated is ${data.last_updated}`
				};
			}
		}
	
		//TODO: allow passing a custom limit (validate it)
	
		if (!point.vector) {
			return {
				success: false,
				code: 'unknown',
				error: 'Point did not include vector as expected'
			};
		}

		vector = point.vector;
	}

	if (!vector) {
		return {
			success: false,
			code: 'unknown',
			error: 'vector was empty'
		};
	}

	//The source is excluded from its own neighbours only when the caller may
	//read it. Excluding an unreadable id would shift the window by one when
	//it is among the neighbours — on the live-content path (no source gate:
	//the content is the caller's own) an oracle for "is unpublished card X
	//near this text". Left in, the filter drops it like any other.
	const sourceReadable = data.card ? await viewerMayReadCard(viewer, data.card_id, readCardVisibility) : true;
	const points = await EMBEDDING_STORE.similarPoints(sourceReadable ? data.card_id : null, vector);

	return {
		success: true,
		cards: await filterSimilarityToViewer(points, viewer, readCardVisibility)
	};
};

//Cards similar to a free-text query (#685). The find dialog's "similar to"
//mode and the similar-to-query filter call this.
//
//WHO MAY CALL: a signed-in user with AI permission (admin or remoteAI), the
//same gate similarCards applies when it is handed live card content — both
//pay for an embedding call, which a stored-vector lookup does not.
//
//WHAT IT RETURNS: only cards the caller may read under the cards read rule,
//by the same filter as similarCards (filterSimilarityToViewer): this callable
//is reachable with any text, so it must not be a probe for what unpublished
//cards are about. A caller who may read every unpublished card skips the
//check; anyone else pays one masked document read per neighbour, at most
//QUERY_SIMILARITY_RESULT_LIMIT. A point whose card no longer exists is dropped
//by the same read.
export const similarCardsForQuery = async (request : CallableRequest<SimilarCardsForQueryRequestData>) : Promise<SimilarCardsForQueryResponseData> => {
	if (!EMBEDDING_STORE) {
		return {
			success: false,
			code: 'qdrant-disabled',
			error: 'Qdrant isn\'t enabled'
		};
	}

	const uid = request.auth?.uid;
	try {
		await throwIfUserMayNotUseAI(uid);
	} catch(err) {
		return {
			success: false,
			code: 'insufficient-permissions',
			error: String(err)
		};
	}
	//throwIfUserMayNotUseAI threw without one.
	if (!uid) throw new Error('No uid');

	const validation = validateQuerySimilarityRequest(request.data, Object.keys(CARD_TYPE_CONFIGURATION), DEFAULT_CARD_TYPE);
	if (!validation.ok) {
		return {
			success: false,
			code: 'invalid-argument',
			error: validation.error
		};
	}

	const now = Timestamp.now();
	const fauxCard : EmbeddableCard = {
		id: '',
		title: '',
		body: escapeQueryForCardBody(validation.query),
		card_type: validation.cardType as EmbeddableCard['card_type'],
		//The admin Timestamp lacks the shared type's toJSON; the extraction
		//pipeline reads only toDate()/seconds (toDate above).
		created: now as unknown as EmbeddableCard['created']
	};
	const content = textContentForEmbeddingForCard(fauxCard);
	const embedding = await embeddingForContent(content);
	const points = await EMBEDDING_STORE.similarPoints(null, embedding.vector, QUERY_SIMILARITY_RESULT_LIMIT);

	return {
		success: true,
		cards: await filterSimilarityToViewer(points, await similarityViewer(uid), readCardVisibility)
	};
};
