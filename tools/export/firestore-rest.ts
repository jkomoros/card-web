//A minimal Firestore REST (v1) reader: enough to run the export with a
//user's own ID token, so the export needs neither firebase-admin nor the
//client SDK (and bundles into one dependency-free file).
//
//Decoding deliberately reproduces what firebase-admin's doc.data() returns
//(see @google-cloud/firestore build/src/serializer.js decodeValue), so the one
//serializeCard produces byte-identical NDJSON for both credential paths.

export type RestValue = {
	nullValue?: null,
	booleanValue?: boolean,
	integerValue?: string,
	doubleValue?: number | string,
	timestampValue?: string,
	stringValue?: string,
	bytesValue?: string,
	referenceValue?: string,
	geoPointValue?: { latitude?: number, longitude?: number },
	arrayValue?: { values?: RestValue[] },
	mapValue?: { fields?: Record<string, RestValue> },
};

export type RestDocument = {
	name: string,
	fields?: Record<string, RestValue>,
	createTime?: string,
	updateTime?: string,
};

//Mirrors firebase-admin's Timestamp closely enough that everything this
//codebase does with one behaves identically: the same own enumerable fields
//(so JSON.stringify of a nested timestamp matches), the same toDate rounding
//(Math.round of nanos to ms — NOT truncation), the same toMillis (floor).
export class RestTimestamp {
	readonly _seconds: number;
	readonly _nanoseconds: number;
	constructor(seconds: number, nanoseconds: number) {
		this._seconds = seconds;
		this._nanoseconds = nanoseconds;
	}
	get seconds(): number { return this._seconds; }
	get nanoseconds(): number { return this._nanoseconds; }
	toDate(): Date {
		return new Date(this._seconds * 1000 + Math.round(this._nanoseconds / 1e6));
	}
	toMillis(): number {
		return this._seconds * 1000 + Math.floor(this._nanoseconds / 1e6);
	}
	isEqual(other: { seconds: number, nanoseconds: number }): boolean {
		return this._seconds === other.seconds && this._nanoseconds === other.nanoseconds;
	}
	//RFC 3339 with full nanosecond precision, for use as a REST value.
	toRFC3339(): string {
		const base = new Date(this._seconds * 1000).toISOString().replace(/\.\d{3}Z$/, '');
		return `${base}.${String(this._nanoseconds).padStart(9, '0')}Z`;
	}
	compare(other: RestTimestamp): number {
		if (this._seconds !== other._seconds) return this._seconds < other._seconds ? -1 : 1;
		if (this._nanoseconds !== other._nanoseconds) return this._nanoseconds < other._nanoseconds ? -1 : 1;
		return 0;
	}
}

//Parses an RFC 3339 timestamp, as Firestore REST emits it (UTC, 0-9
//fractional digits), into seconds + nanoseconds without losing precision.
export const parseRFC3339 = (value: string): RestTimestamp => {
	const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
	if (!match) throw new Error(`Unparseable timestamp ${JSON.stringify(value)}`);
	const [, whole, fraction, zone] = match;
	const millis = Date.parse(whole + zone);
	if (isNaN(millis)) throw new Error(`Unparseable timestamp ${JSON.stringify(value)}`);
	const seconds = Math.floor(millis / 1000);
	const nanoseconds = fraction ? parseInt(fraction.padEnd(9, '0'), 10) : 0;
	return new RestTimestamp(seconds, nanoseconds);
};

//firebase-admin's GeoPoint: own fields _latitude/_longitude.
export class RestGeoPoint {
	readonly _latitude: number;
	readonly _longitude: number;
	constructor(latitude: number, longitude: number) {
		this._latitude = latitude;
		this._longitude = longitude;
	}
	get latitude(): number { return this._latitude; }
	get longitude(): number { return this._longitude; }
}

export const decodeValue = (value: RestValue): unknown => {
	if ('stringValue' in value) return value.stringValue;
	if ('booleanValue' in value) return value.booleanValue;
	//firebase-admin (without useBigInt) returns Number(integerValue).
	if ('integerValue' in value) return Number(value.integerValue);
	//REST encodes NaN / ±Infinity as strings.
	if ('doubleValue' in value) return Number(value.doubleValue);
	if ('timestampValue' in value) return parseRFC3339(value.timestampValue as string);
	if ('nullValue' in value) return null;
	if ('arrayValue' in value) return (value.arrayValue?.values || []).map(decodeValue);
	if ('mapValue' in value) return decodeFields(value.mapValue?.fields || {});
	//firebase-admin returns a Buffer; REST carries base64.
	if ('bytesValue' in value) return Buffer.from(value.bytesValue as string, 'base64');
	if ('geoPointValue' in value) return new RestGeoPoint(value.geoPointValue?.latitude || 0, value.geoPointValue?.longitude || 0);
	//firebase-admin returns a DocumentReference here, whose serialization
	//drags in the whole client; cards never hold one. Keep the path, and say
	//so loudly if it ever shows up in a parity check.
	if ('referenceValue' in value) return value.referenceValue;
	throw new Error('Cannot decode Firestore REST value: ' + JSON.stringify(value));
};

export const decodeFields = (fields: Record<string, RestValue>): Record<string, unknown> => {
	const result: Record<string, unknown> = {};
	for (const key of Object.keys(fields)) {
		result[key] = decodeValue(fields[key]);
	}
	return result;
};

export const documentID = (doc: RestDocument): string => {
	const parts = doc.name.split('/');
	return parts[parts.length - 1];
};

//The same in-memory object firebase-admin's `{...doc.data(), id: doc.id}`
//produces.
export const decodeDocument = <T = Record<string, unknown>>(doc: RestDocument): T => {
	return { ...decodeFields(doc.fields || {}), id: documentID(doc) } as unknown as T;
};

//--- Structured queries ---

export type FieldFilterOp = 'EQUAL' | 'ARRAY_CONTAINS' | 'GREATER_THAN' | 'GREATER_THAN_OR_EQUAL';

export type FieldFilter = {
	fieldFilter: {
		field: { fieldPath: string },
		op: FieldFilterOp,
		value: RestValue,
	}
};

export type StructuredQuery = {
	from: { collectionId: string }[],
	where?: FieldFilter | { compositeFilter: { op: 'AND', filters: FieldFilter[] } },
	orderBy?: { field: { fieldPath: string }, direction?: 'ASCENDING' | 'DESCENDING' }[],
	startAt?: { values: RestValue[], before?: boolean },
	limit?: number,
	select?: { fields: { fieldPath: string }[] },
};

export const fieldFilter = (fieldPath: string, op: FieldFilterOp, value: RestValue): FieldFilter => ({
	fieldFilter: { field: { fieldPath }, op, value },
});

export const buildQuery = (collectionId: string, filters: FieldFilter[]): StructuredQuery => {
	const query: StructuredQuery = { from: [{ collectionId }] };
	if (filters.length === 1) query.where = filters[0];
	else if (filters.length > 1) query.where = { compositeFilter: { op: 'AND', filters } };
	return query;
};

export const queryFilters = (query: StructuredQuery): FieldFilter[] => {
	if (!query.where) return [];
	if ('fieldFilter' in query.where) return [query.where];
	return query.where.compositeFilter.filters;
};

//--- Transport ---

export class FirestoreRestError extends Error {
	readonly status: number;
	readonly code: string;
	constructor(status: number, code: string, message: string) {
		super(message);
		this.name = 'FirestoreRestError';
		this.status = status;
		this.code = code;
	}
}

export type FetchLike = (url: string, init: { method: string, headers: Record<string, string>, body?: string, signal?: AbortSignal }) => Promise<{
	ok: boolean,
	status: number,
	text(): Promise<string>,
}>;

export interface RetryPolicy {
	//Per attempt, covering the response body too. A scheduled job must never
	//hang: a stuck run holds the state-dir lock and blocks every later run.
	timeoutMs: number;
	//Extra attempts after the first, for network errors, timeouts, 429 and
	//5xx. Other statuses are answers, not accidents, and return at once.
	retries: number;
	sleep: (ms: number) => Promise<void>;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
	timeoutMs: 60 * 1000,
	retries: 3,
	sleep: (ms) => new Promise(resolve => setTimeout(resolve, ms)),
};

export interface TextResponse {
	ok: boolean;
	status: number;
	text: string;
}

const isTransientStatus = (status: number): boolean => status === 429 || status >= 500;

export const fetchText = async (fetchImpl: FetchLike, url: string, init: { method: string, headers: Record<string, string>, body?: string }, policy: RetryPolicy = DEFAULT_RETRY_POLICY): Promise<TextResponse> => {
	for (let attempt = 0; ; attempt++) {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), policy.timeoutMs);
		let result: TextResponse | null = null;
		let failure: Error | null = null;
		try {
			const response = await fetchImpl(url, { ...init, signal: controller.signal });
			result = { ok: response.ok, status: response.status, text: await response.text() };
		} catch (err) {
			failure = controller.signal.aborted ? new Error(`no response within ${Math.round(policy.timeoutMs / 1000)}s`) : err as Error;
		} finally {
			clearTimeout(timer);
		}
		const transient = failure !== null || (result !== null && isTransientStatus(result.status));
		if (!transient || attempt >= policy.retries) {
			if (failure) throw failure;
			return result as TextResponse;
		}
		await policy.sleep(1000 * Math.pow(4, attempt));
	}
};

export interface ReadStats {
	//Documents returned by queries and gets (each is one billed read).
	documentReads: number;
	//Aggregation queries run (each bills one read per up to 1000 index
	//entries counted, minimum one).
	aggregations: number;
	aggregationBilledReads: number;
	queries: number;
}

export const newReadStats = (): ReadStats => ({ documentReads: 0, aggregations: 0, aggregationBilledReads: 0, queries: 0 });

//What the sync engine needs from Firestore. FirestoreRest implements it over
//HTTP; tests implement it in memory.
export interface QueryResult {
	documents: RestDocument[];
	readTime: string;
}

export interface FirestoreReader {
	//Every document matching the query, paging internally, and the server's
	//read time of the first page (RFC 3339).
	runQuery(query: StructuredQuery): Promise<QueryResult>;
	//Exactly one request for the query as given (no paging).
	runQueryPage(query: StructuredQuery): Promise<QueryResult>;
	count(query: StructuredQuery): Promise<number>;
	//null if the document does not exist.
	getDocument(path: string): Promise<RestDocument | null>;
	readonly stats: ReadStats;
}

export interface FirestoreRestOptions {
	projectId: string;
	getIdToken: (forceRefresh?: boolean) => Promise<string>;
	fetch?: FetchLike;
	//e.g. http://127.0.0.1:8080 for the emulator. Default: production.
	baseUrl?: string;
	pageSize?: number;
	retryPolicy?: RetryPolicy;
}

const DEFAULT_PAGE_SIZE = 500;

export class FirestoreRest implements FirestoreReader {
	readonly stats: ReadStats = newReadStats();
	private readonly options: FirestoreRestOptions;
	private readonly fetchImpl: FetchLike;
	private readonly documentsRoot: string;

	constructor(options: FirestoreRestOptions) {
		this.options = options;
		this.fetchImpl = options.fetch || (fetch as unknown as FetchLike);
		const base = options.baseUrl || 'https://firestore.googleapis.com';
		this.documentsRoot = `${base}/v1/projects/${options.projectId}/databases/(default)/documents`;
	}

	private async request(method: string, url: string, body?: unknown): Promise<unknown> {
		for (let attempt = 0; ; attempt++) {
			const token = await this.options.getIdToken(attempt > 0);
			const response = await fetchText(this.fetchImpl, url, {
				method,
				headers: {
					'Authorization': `Bearer ${token}`,
					'Content-Type': 'application/json',
				},
				body: body === undefined ? undefined : JSON.stringify(body),
			}, this.options.retryPolicy);
			const text = response.text;
			if (response.ok) return text ? JSON.parse(text) : null;
			let code = '';
			let message = text;
			try {
				const parsed = JSON.parse(text);
				const error = Array.isArray(parsed) ? parsed[0]?.error : parsed?.error;
				if (error) {
					code = error.status || '';
					message = error.message || text;
				}
			} catch {
				//Not JSON; keep the raw text.
			}
			//An ID token that expired mid-run: refresh once and retry.
			if (response.status === 401 && attempt === 0) continue;
			throw new FirestoreRestError(response.status, code, `Firestore ${method} failed (${response.status} ${code}): ${message}`);
		}
	}

	async getDocument(path: string): Promise<RestDocument | null> {
		try {
			const doc = await this.request('GET', `${this.documentsRoot}/${path}`) as RestDocument;
			this.stats.documentReads++;
			return doc;
		} catch (err) {
			if (err instanceof FirestoreRestError && err.status === 404) {
				//A get of a missing document still bills one read.
				this.stats.documentReads++;
				return null;
			}
			throw err;
		}
	}

	async runQueryPage(query: StructuredQuery): Promise<QueryResult> {
		this.stats.queries++;
		const response = await this.request('POST', `${this.documentsRoot}:runQuery`, { structuredQuery: query }) as { document?: RestDocument, readTime?: string }[];
		const documents: RestDocument[] = [];
		let readTime = '';
		for (const item of response || []) {
			if (item.document) documents.push(item.document);
			if (!readTime && item.readTime) readTime = item.readTime;
		}
		if (!readTime) throw new Error('Firestore query returned no read time');
		this.stats.documentReads += documents.length;
		//An empty result still bills one read.
		if (documents.length === 0) this.stats.documentReads++;
		return { documents, readTime };
	}

	//Pages with a cursor on (explicit orderBy fields..., __name__), which is
	//stable under concurrent writes in the sense that matters here: every
	//document that matches for the whole run is returned exactly once.
	async runQuery(query: StructuredQuery): Promise<QueryResult> {
		const pageSize = this.options.pageSize || DEFAULT_PAGE_SIZE;
		const orderBy = [...(query.orderBy || [])];
		if (!orderBy.some(o => o.field.fieldPath === '__name__')) orderBy.push({ field: { fieldPath: '__name__' }, direction: 'ASCENDING' });
		const all: RestDocument[] = [];
		let firstReadTime = '';
		let cursor: RestValue[] | undefined;
		for (;;) {
			const page: StructuredQuery = { ...query, orderBy, limit: pageSize };
			if (cursor) page.startAt = { values: cursor, before: false };
			const { documents: docs, readTime } = await this.runQueryPage(page);
			if (!firstReadTime) firstReadTime = readTime;
			all.push(...docs);
			if (docs.length < pageSize) break;
			const last = docs[docs.length - 1];
			cursor = orderBy.map(o => {
				if (o.field.fieldPath === '__name__') return { referenceValue: last.name };
				const value = last.fields?.[o.field.fieldPath];
				if (!value) throw new Error(`Cannot page: document ${last.name} lacks ordered field ${o.field.fieldPath}`);
				return value;
			});
		}
		return { documents: all, readTime: firstReadTime };
	}

	async count(query: StructuredQuery): Promise<number> {
		this.stats.aggregations++;
		const response = await this.request('POST', `${this.documentsRoot}:runAggregationQuery`, {
			structuredAggregationQuery: {
				structuredQuery: query,
				aggregations: [{ alias: 'count', count: {} }],
			},
		}) as { result?: { aggregateFields?: { count?: RestValue } } }[];
		for (const item of response || []) {
			const value = item.result?.aggregateFields?.count;
			if (value && 'integerValue' in value) {
				const count = Number(value.integerValue);
				this.stats.aggregationBilledReads += Math.max(1, Math.ceil(count / 1000));
				return count;
			}
		}
		throw new Error('Firestore count returned no result');
	}
}
