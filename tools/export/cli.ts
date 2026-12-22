//card-web-export: export the cards a connector key's account can see, as
//NDJSON (the format of tools/dump.ts) and/or a folder of markdown (the format
//of `npm run mount`). Built into one dependency-free file by
//`npm run build:export`; see tools/export/README.md.
//
//Exit codes: 0 ok; 2 usage; 3 the sign-in is dead (run `card-web-export
//login` again); 1 anything else.
//
//`card-web-export login` (login.ts) signs in through the browser and saves
//the key file this reads.

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

import {
	ConnectorKeyPayload,
	decodeConnectorKey,
} from '../../shared/connector-key.js';

import {
	PERMISSIONS_COLLECTION,
} from '../../shared/collection-constants.js';

import {
	EXIT_KEY_DEAD,
	KeyDeadError,
	exchangeRefreshToken,
} from './auth.js';

import {
	FirestoreRest,
	RetryPolicy,
	decodeFields,
} from './firestore-rest.js';

import {
	ParsedCollection,
	UnsupportedFiltersError,
	normalizeCollectionURL,
	parseCollectionFilters,
} from './collection.js';

import {
	ScopeError,
	SyncCache,
	cardsForOutput,
	effectiveCollection,
	resolveReadScope,
	syncCollection,
	syncTagIndex,
} from './sync.js';

import {
	TagIndex,
	buildManifest,
} from './serialize.js';

import {
	runLogin,
} from './login.js';

import {
	writeFileAtomic,
	writeMarkdownDir,
	writeNdjson,
} from './writers.js';

export const EXIT_OK = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;

const DEFAULT_FULL_REFRESH_DAYS = 7;
const OVERLAP_MS = 5 * 60 * 1000;

const USAGE = `Usage: card-web-export login [--site <host>] [--key-file <file>]
       card-web-export --collection <url> --state-dir <dir> (--ndjson <file> | --markdown <dir>)... --key-file <file>

\`login\` signs this computer in to card-web through your browser and saves
the sign-in to a key file (see \`card-web-export login --help\`).

An export writes every card in the collection that the signed-in account can
see. The sign-in is read from --key-file. Each run reads only what changed
since the last one (the state dir holds the cache), and always writes the
complete set.

  --collection <url>       e.g. everything/bits-and-bobs  (supported filters:
                           published, unpublished, type-<name>, <tag>)
  --state-dir <dir>        where the cache and the refreshed key live
  --ndjson <file>          write NDJSON (same format as tools/dump.ts)
  --markdown <dir>         write <dir>/cards/<id>.md; files of cards that
                           left the collection are deleted
  --full                   ignore the cache and re-read everything
  --full-refresh-days <n>  re-read everything at least this often (default ${DEFAULT_FULL_REFRESH_DAYS};
                           0 = never) to refresh counters that edits don't bump

Exit codes: 0 ok, 2 usage, 3 the sign-in no longer works (run login again),
1 other failure.`;

export interface CLIArgs {
	keyFile: string;
	collection: string;
	stateDir: string;
	ndjson: string;
	markdown: string;
	full: boolean;
	fullRefreshDays: number;
	help: boolean;
}

export class UsageError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'UsageError';
	}
}

export const parseArgs = (argv: string[]): CLIArgs => {
	const result: CLIArgs = {
		keyFile: '',
		collection: '',
		stateDir: '',
		ndjson: '',
		markdown: '',
		full: false,
		fullRefreshDays: DEFAULT_FULL_REFRESH_DAYS,
		help: false,
	};
	const valued: Record<string, (value: string) => void> = {
		'--key-file': v => result.keyFile = v,
		'--collection': v => result.collection = v,
		'--state-dir': v => result.stateDir = v,
		'--ndjson': v => result.ndjson = v,
		'--markdown': v => result.markdown = v,
		'--full-refresh-days': v => {
			const n = Number(v);
			if (!Number.isFinite(n) || n < 0) throw new UsageError(`--full-refresh-days must be a non-negative number, got ${v}`);
			result.fullRefreshDays = n;
		},
	};
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === '--help' || arg === '-h') {
			result.help = true;
		} else if (arg === '--full') {
			result.full = true;
		} else if (valued[arg]) {
			if (i + 1 >= argv.length) throw new UsageError(`${arg} needs a value`);
			valued[arg](argv[++i]);
		} else {
			throw new UsageError(`Unknown argument: ${arg}`);
		}
	}
	if (result.help) return result;
	if (!result.collection) throw new UsageError('--collection is required');
	if (!result.stateDir) throw new UsageError('--state-dir is required');
	if (!result.ndjson && !result.markdown) throw new UsageError('at least one of --ndjson or --markdown is required');
	return result;
};

//--- State dir ---

const CREDENTIALS_FILE = 'credentials.json';
const CACHE_FILE = 'cache.json';
const LOCK_FILE = 'lock';

interface StoredCredentials {
	uid: string;
	//sha256 of the refresh token in the key this rotation descends from: a
	//new key (a new login: a different token) supersedes what is stored.
	keyTokenHash: string;
	refreshToken: string;
}

const sha256 = (text: string): string => crypto.createHash('sha256').update(text).digest('hex');

const readJSON = <T>(filePath: string): T | null => {
	try {
		return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
	} catch {
		return null;
	}
};

//The refresh token to use: the most recently rotated one descending from
//this key, else the key's own.
export const refreshTokenToUse = (stored: StoredCredentials | null, key: ConnectorKeyPayload): string => {
	if (stored && stored.uid === key.uid && stored.keyTokenHash === sha256(key.refreshToken) && stored.refreshToken) return stored.refreshToken;
	return key.refreshToken;
};

//A lock older than this is stale whatever its PID says: every request has a
//timeout, so no live run gets near it, and a PID can be reused by an
//unrelated process after a run was killed.
const STALE_LOCK_MS = 3 * 60 * 60 * 1000;

const acquireLock = (stateDir: string): () => void => {
	const lockPath = path.join(stateDir, LOCK_FILE);
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			const fd = fs.openSync(lockPath, 'wx', 0o600);
			fs.writeSync(fd, String(process.pid));
			fs.closeSync(fd);
			const release = () => {
				try { fs.unlinkSync(lockPath); } catch { /* already gone */ }
			};
			//launchd sends SIGTERM at logout/shutdown, and Node skips `finally`
			//on a signal: release the lock on the way out.
			const onSignal = (signal: NodeJS.Signals) => {
				release();
				process.exit(signal === 'SIGINT' ? 130 : 143);
			};
			process.once('SIGTERM', onSignal);
			process.once('SIGINT', onSignal);
			return () => {
				process.removeListener('SIGTERM', onSignal);
				process.removeListener('SIGINT', onSignal);
				release();
			};
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
			let pid = 0;
			let ageMs = 0;
			try {
				pid = Number(fs.readFileSync(lockPath, 'utf-8'));
				ageMs = Date.now() - fs.statSync(lockPath).mtimeMs;
			} catch {
				//Vanished between open and read: just retry.
				continue;
			}
			let alive = false;
			if (pid > 0 && ageMs < STALE_LOCK_MS) {
				try {
					process.kill(pid, 0);
					alive = true;
				} catch (killErr) {
					alive = (killErr as NodeJS.ErrnoException).code === 'EPERM';
				}
			}
			if (alive) throw new Error(`Another card-web-export (pid ${pid}) is running with this state dir.`);
			fs.unlinkSync(lockPath);
		}
	}
	throw new Error('Could not acquire the state dir lock.');
};

//--- Main ---

export interface RunEnvironment {
	env: Record<string, string | undefined>;
	now?: () => Date;
	//Diagnostics and the run summary (stderr by default).
	log?: (message: string) => void;
	//--help (stdout by default).
	print?: (message: string) => void;
	retryPolicy?: RetryPolicy;
	//For `login` (see LoginEnvironment).
	openBrowser?: (url: string) => void;
	loginTimeoutMs?: number;
	onListening?: (info: { port: number, state: string, url: string }) => void;
}

const readKey = (args: CLIArgs, env: Record<string, string | undefined>): ConnectorKeyPayload => {
	let raw = '';
	if (args.keyFile) {
		try {
			raw = fs.readFileSync(args.keyFile, 'utf-8');
		} catch (err) {
			throw new UsageError(`Could not read the key file ${args.keyFile}: ${(err as Error).message}`);
		}
	} else if (env.CARD_WEB_KEY) {
		raw = env.CARD_WEB_KEY;
	} else {
		throw new UsageError('No sign-in: run `card-web-export login`, then pass the key file it saved with --key-file');
	}
	try {
		return decodeConnectorKey(raw);
	} catch (err) {
		throw new UsageError(`That is not a card-web sign-in (run \`card-web-export login\` again): ${(err as Error).message}`);
	}
};

export const run = async (argv: string[], environment: RunEnvironment): Promise<number> => {
	const log = environment.log || ((message: string) => console.error(message));
	const now = environment.now || (() => new Date());
	if (argv[0] === 'login') return runLogin(argv.slice(1), environment);
	let args: CLIArgs;
	try {
		args = parseArgs(argv);
	} catch (err) {
		if (!(err instanceof UsageError)) throw err;
		log(`Error: ${err.message}\n\n${USAGE}`);
		return EXIT_USAGE;
	}
	if (args.help) {
		(environment.print || ((message: string) => console.log(message)))(USAGE);
		return EXIT_OK;
	}

	let release: (() => void) | null = null;
	try {
		const key = readKey(args, environment.env);
		fs.mkdirSync(args.stateDir, { recursive: true, mode: 0o700 });
		release = acquireLock(args.stateDir);

		const credentialsPath = path.join(args.stateDir, CREDENTIALS_FILE);
		const stored = readJSON<StoredCredentials>(credentialsPath);
		const exchanged = await exchangeRefreshToken({
			apiKey: key.apiKey,
			refreshToken: refreshTokenToUse(stored, key),
			siteDomain: key.siteDomain,
			endpoint: environment.env.CARD_WEB_EXPORT_SECURETOKEN_URL,
			retryPolicy: environment.retryPolicy,
		});
		if (exchanged.uid !== key.uid) throw new Error(`The key says it is for user ${key.uid}, but signs in as ${exchanged.uid}.`);
		//Persist a rotated token before anything else can fail.
		const credentials: StoredCredentials = { uid: key.uid, keyTokenHash: sha256(key.refreshToken), refreshToken: exchanged.refreshToken };
		writeFileAtomic(credentialsPath, JSON.stringify(credentials), 0o600);

		let idToken = exchanged.idToken;
		let idTokenAt = Date.now();
		const getIdToken = async (forceRefresh?: boolean): Promise<string> => {
			//ID tokens last an hour; a long full read can outlive one.
			if (forceRefresh || Date.now() - idTokenAt > 45 * 60 * 1000) {
				const again = await exchangeRefreshToken({
					apiKey: key.apiKey,
					refreshToken: credentials.refreshToken,
					siteDomain: key.siteDomain,
					endpoint: environment.env.CARD_WEB_EXPORT_SECURETOKEN_URL,
					retryPolicy: environment.retryPolicy,
				});
				idToken = again.idToken;
				idTokenAt = Date.now();
				if (again.refreshToken !== credentials.refreshToken) {
					credentials.refreshToken = again.refreshToken;
					writeFileAtomic(credentialsPath, JSON.stringify(credentials), 0o600);
				}
			}
			return idToken;
		};

		const reader = new FirestoreRest({
			projectId: key.projectId,
			getIdToken,
			baseUrl: environment.env.CARD_WEB_EXPORT_FIRESTORE_URL,
			retryPolicy: environment.retryPolicy,
		});

		const permissionsDoc = await reader.getDocument(`${PERMISSIONS_COLLECTION}/${key.uid}`);
		const scope = await resolveReadScope(reader, permissionsDoc ? decodeFields(permissionsDoc.fields || {}) : null);

		const cachePath = path.join(args.stateDir, CACHE_FILE);
		const previous = args.full ? null : readJSON<SyncCache>(cachePath);
		const sameProject = previous && previous.signature && (() => {
			try {
				return JSON.parse(previous.signature).projectId === key.projectId;
			} catch {
				return false;
			}
		})();

		let { tagIndex, relisted } = await syncTagIndex(reader, sameProject && previous ? previous.tagIDs : null);
		let parsed: ParsedCollection;
		try {
			parsed = parseCollectionFilters(args.collection, new Set(tagIndex.values()));
		} catch (err) {
			if (!(err instanceof UnsupportedFiltersError) || relisted) throw err;
			//Maybe a tag created since the cached list: re-list and retry.
			({ tagIndex, relisted } = await syncTagIndex(reader, null));
			parsed = parseCollectionFilters(args.collection, new Set(tagIndex.values()));
		}
		const effective = effectiveCollection(parsed, scope);

		const signature = JSON.stringify({
			projectId: key.projectId,
			uid: key.uid,
			collection: normalizeCollectionURL(args.collection),
			scope,
			parsed: effective,
		});

		const result = await syncCollection(reader, previous, {
			scope,
			parsed: effective,
			tagIndex,
			signature,
			now: now(),
			overlapMs: OVERLAP_MS,
			fullRefreshMs: args.fullRefreshDays * 24 * 60 * 60 * 1000,
			log,
		});

		let cards = cardsForOutput(result.cache, effective, tagIndex);
		const referenced = new Set<string>();
		for (const card of cards) for (const tag of card.tags || []) referenced.add(tag);
		const unknown = [...referenced].filter(id => !tagIndex.has(id));
		if (unknown.length && !relisted) {
			({ tagIndex } = await syncTagIndex(reader, [...tagIndex.keys()], unknown));
			cards = cardsForOutput(result.cache, effective, tagIndex);
		}
		result.cache.tagIDs = [...tagIndex.keys()];

		if (args.ndjson) {
			writeNdjson(args.ndjson, buildManifest(args.collection, key.projectId, cards.length, tagIndex, now()), cards);
		}
		let markdownSummary = '';
		if (args.markdown) {
			const written = writeMarkdownDir(args.markdown, cards, tagIndex as TagIndex);
			markdownSummary = ` markdown: ${written.written} written, ${written.unchanged} unchanged, ${written.deleted} deleted.`;
		}
		//A quiet delta changes nothing worth persisting: keeping the older
		//watermark only widens the next delta's bound, which still returns
		//only cards that really changed. Skipping the write saves rewriting a
		//cache that can be hundreds of MB, every hour.
		const quiet = result.mode === 'delta' && result.changed === 0 && result.removed === 0
			&& previous !== null && JSON.stringify(previous.tagIDs) === JSON.stringify(result.cache.tagIDs);
		if (!quiet) writeFileAtomic(cachePath, JSON.stringify(result.cache), 0o600);

		const stats = reader.stats;
		log(`${now().toISOString()} card-web-export: ${cards.length} cards (${scope === 'all' ? 'published and unpublished' : 'published only'}); ${result.mode}${result.fullReason ? ` (${result.fullReason})` : ''}; ${result.changed} changed, ${result.removed} removed; reads: ${stats.documentReads} documents in ${stats.queries} queries, ${stats.aggregations} counts (~${stats.aggregationBilledReads} billed).${markdownSummary}`);
		return EXIT_OK;
	} catch (err) {
		if (err instanceof KeyDeadError) {
			log(err.message);
			return EXIT_KEY_DEAD;
		}
		if (err instanceof UsageError) {
			log(`Error: ${err.message}`);
			return EXIT_USAGE;
		}
		if (err instanceof UnsupportedFiltersError || err instanceof ScopeError) {
			log(`Error: ${err.message}`);
			return EXIT_FAILURE;
		}
		log(`Error: ${(err as Error).message || err}`);
		return EXIT_FAILURE;
	} finally {
		if (release) release();
	}
};
