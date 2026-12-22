//`card-web-export login`: sign in through the browser instead of copying a
//key around.
//
//The CLI listens on 127.0.0.1 (an ephemeral port) and opens
//https://<site>/connect.html?port=<port>&state=<state>. That page makes the user
//sign in to card-web and choose Allow or Cancel; either way it does a
//top-level form POST back to http://127.0.0.1:<port>/callback with `state`
//and either `key` (the cwk1 connector key) or `error=access_denied`. The CLI
//checks the state, verifies the key with one token exchange, saves it to the
//key file (0600, atomically), answers 303 to GET /done (Post/Redirect/GET: a
//reload of the tab must not re-send the POST body, which holds the key) and
//stops listening. The key never appears on screen, in a clipboard or in a
//log.
//
//Why a top-level form POST and not fetch(): a navigation to a loopback
//address is not subject to CORS or to Chrome's Private Network Access
//preflight, and 127.0.0.1 is a potentially-trustworthy origin, so an https
//page may submit to it without a mixed-content block. The listener therefore
//sends no Access-Control-* or Private-Network headers. The callback arrives
//with `Origin: null` and no Referer, so there is no Origin check either.
//
//The state (32 random bytes) is the whole of the trust boundary: any local
//process can reach the port, and any web page can submit a form to it, but
//only the page the CLI itself opened knows the state. It is compared in
//constant time and used once.

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { spawn } from 'child_process';

import {
	ConnectorKeyPayload,
	decodeConnectorKey,
} from '../../shared/connector-key.js';

import {
	KeyDeadError,
	exchangeRefreshToken,
} from './auth.js';

import {
	RetryPolicy,
} from './firestore-rest.js';

import {
	writeFileAtomic,
} from './writers.js';

export const DEFAULT_SITE = 'thecompendium.cards';
//Long enough for someone who has to find the tab, sign in to Google and
//read the page (or whose agent ran the installer for them). The state is
//random and single-use, so a longer window adds little risk.
export const DEFAULT_LOGIN_TIMEOUT_MS = 15 * 60 * 1000;
//A form with a state and a key is well under 4 KB; refuse to buffer more.
const MAX_BODY_BYTES = 64 * 1024;
//After the 303, how long to keep serving /done before stopping anyway (the
//tab may have been closed).
const DONE_GRACE_MS = 10 * 1000;

export const LOGIN_USAGE = `Usage: card-web-export login [--site <host>] [--key-file <file>] [--no-browser]

Signs this computer in to card-web. Opens your browser at card-web's connect
page; sign in there and choose Allow. The sign-in is saved to the key file,
which card-web-export --key-file then reads.

  --site <host>      the card-web site (default ${DEFAULT_SITE})
  --key-file <file>  where to save the sign-in (default: the installer's,
                     ~/Library/Application Support/card-web-export/key)
  --no-browser       only print the address to open, don't open a browser

Waits up to 15 minutes. Exit codes: 0 signed in, 2 usage, 1 anything else
(including Cancel in the browser, or no answer in time).`;

export interface LoginArgs {
	site: string;
	keyFile: string;
	openBrowser: boolean;
	help: boolean;
}

export class LoginUsageError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'LoginUsageError';
	}
}

//`thecompendium.cards`, `localhost:8088`. A pasted `https://host/` is
//accepted and reduced to the host; anything with a path or query is not.
export const normalizeSite = (input: string): string => {
	let site = (input || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
	site = site.toLowerCase();
	if (!/^[a-z0-9.-]+(:\d{1,5})?$/.test(site) || site.startsWith('.') || site.startsWith('-')) {
		throw new LoginUsageError(`--site must be a host name like ${DEFAULT_SITE}, got ${JSON.stringify(input)}`);
	}
	return site;
};

const isLoopbackHost = (site: string): boolean => {
	const host = site.replace(/:\d+$/, '');
	return host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost');
};

//connect.html, not the /connect route: the service worker of an older
//deploy sends root-level .html paths to the network, so a browser holding a
//cached older app still loads the current page on its first visit (#800).
export const connectURL = (site: string, port: number, state: string): string =>
	`${isLoopbackHost(site) ? 'http' : 'https'}://${site}/connect.html?port=${port}&state=${encodeURIComponent(state)}`;

//The installer's key file. CARD_WEB_EXPORT_HOME moves it, as it does for
//install.sh.
export const defaultKeyFile = (env: Record<string, string | undefined>, platform: string = process.platform): string => {
	if (env.CARD_WEB_EXPORT_HOME) return path.join(env.CARD_WEB_EXPORT_HOME, 'key');
	const home = env.HOME || os.homedir();
	if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'card-web-export', 'key');
	return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'card-web-export', 'key');
};

export const parseLoginArgs = (argv: string[], env: Record<string, string | undefined>): LoginArgs => {
	const result: LoginArgs = { site: DEFAULT_SITE, keyFile: '', openBrowser: true, help: false };
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === '--help' || arg === '-h') {
			result.help = true;
		} else if (arg === '--no-browser') {
			result.openBrowser = false;
		} else if (arg === '--site' || arg === '--key-file') {
			if (i + 1 >= argv.length) throw new LoginUsageError(`${arg} needs a value`);
			const value = argv[++i];
			if (arg === '--site') result.site = value;
			else result.keyFile = value;
		} else {
			throw new LoginUsageError(`Unknown argument: ${arg}`);
		}
	}
	result.site = normalizeSite(result.site);
	if (!result.keyFile) result.keyFile = defaultKeyFile(env);
	return result;
};

export const newState = (): string => crypto.randomBytes(32).toString('base64url');

export const statesMatch = (expected: string, given: string): boolean => {
	const a = Buffer.from(expected, 'utf-8');
	const b = Buffer.from(typeof given === 'string' ? given : '', 'utf-8');
	if (a.length !== b.length) return false;
	return crypto.timingSafeEqual(a, b);
};

//--- The listener ---

export type LoginOutcome =
	| { ok: true, payload: ConnectorKeyPayload }
	| { ok: false, reason: 'denied' | 'timeout' | 'bad-key' | 'unverified' | 'aborted', message: string };

export interface ListenerOptions {
	state: string;
	timeoutMs: number;
	//Throws to refuse the key (its message is shown in the terminal, never
	//the key). Resolves once the key is checked and saved. Must not save once
	//isLive() is false: the login timed out or was stopped meanwhile, and
	//has already been reported as not signed in.
	accept: (key: string, payload: ConnectorKeyPayload, isLive: () => boolean) => Promise<void>;
}

export interface Listener {
	port: number;
	outcome: Promise<LoginOutcome>;
	//Stops listening early (Ctrl-C).
	abort: () => void;
}

const page = (title: string, body: string): string => `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;max-width:32em;margin:15vh auto;padding:0 1em;line-height:1.5}</style>
</head><body><h1>${title}</h1><p>${body}</p></body></html>
`;

const PAGE_CONNECTED = page('Connected', 'Connected. You can close this tab and return to the terminal.');
const PAGE_CANCELLED = page('Not connected', 'You chose Cancel, so nothing was connected. You can close this tab.');
const PAGE_BAD_STATE = page('Not connected', 'This sign-in link is not the one the terminal is waiting for, or it was already used. Run <code>card-web-export login</code> again.');
const pageRefused = (why: string) => page('Not connected', `card-web-export could not use this sign-in: ${why} Return to the terminal for details.`);

const describeDuration = (ms: number): string => ms >= 60000 ? `${Math.round(ms / 60000)} minutes` : `${Math.round(ms / 1000)} seconds`;

const escapeHTML = (text: string): string => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c] as string));

export const startListener = (options: ListenerOptions): Promise<Listener> => new Promise((resolveListener, rejectListener) => {
	let settled = false;
	//Set once a request with the right state arrives: the state is spent
	//from that moment, even while its key is still being verified.
	let spent = false;
	let resolveOutcome: (outcome: LoginOutcome) => void = () => {};
	const outcome = new Promise<LoginOutcome>(resolve => resolveOutcome = resolve);
	let timer: NodeJS.Timeout | null = null;
	let graceTimer: NodeJS.Timeout | null = null;
	//Once signed in: what GET /done shows, and the outcome it completes.
	let succeeded: LoginOutcome | null = null;
	//A key is being verified (for an honest timeout message).
	let verifying = false;
	let port = 0;

	const finish = (result: LoginOutcome) => {
		if (settled) return;
		settled = true;
		if (timer) clearTimeout(timer);
		if (graceTimer) clearTimeout(graceTimer);
		server.close();
		//Browsers keep connections alive: without this the process lingers
		//until they time out.
		server.closeAllConnections();
		resolveOutcome(result);
	};

	const send = (res: http.ServerResponse, status: number, body: string, contentType = 'text/html; charset=utf-8', after?: () => void) => {
		res.writeHead(status, {
			'Content-Type': contentType,
			'Content-Length': Buffer.byteLength(body),
			'Cache-Control': 'no-store',
			'Referrer-Policy': 'no-referrer',
			'X-Content-Type-Options': 'nosniff',
			'Content-Security-Policy': 'default-src \'none\'; style-src \'unsafe-inline\'',
			'Connection': 'close',
		});
		res.end(body, after);
	};

	//Answers, then stops with `result` once the answer is written, or once
	//the browser has gone (closed tab): either way, never hang.
	const answerAndFinish = (res: http.ServerResponse, status: number, body: string, result: LoginOutcome) => {
		res.on('close', () => finish(result));
		send(res, status, body, undefined, () => finish(result));
	};

	const server = http.createServer((req, res) => {
		const url = new URL(req.url || '/', 'http://127.0.0.1');
		//A page that DNS-rebinds its own name to 127.0.0.1 would arrive with
		//its own Host. The page the CLI opened navigates to the literal
		//address.
		if (req.headers.host !== `127.0.0.1:${port}`) {
			send(res, 400, 'Bad request\n', 'text/plain; charset=utf-8');
			return;
		}
		if (url.pathname === '/done' && succeeded) {
			if (req.method !== 'GET') {
				res.setHeader('Allow', 'GET');
				send(res, 405, 'Method not allowed\n', 'text/plain; charset=utf-8');
				return;
			}
			answerAndFinish(res, 200, PAGE_CONNECTED, succeeded);
			return;
		}
		if (url.pathname !== '/callback') {
			send(res, 404, 'Not found\n', 'text/plain; charset=utf-8');
			return;
		}
		if (req.method !== 'POST') {
			res.setHeader('Allow', 'POST');
			send(res, 405, 'Method not allowed\n', 'text/plain; charset=utf-8');
			return;
		}
		const contentType = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
		if (contentType !== 'application/x-www-form-urlencoded') {
			send(res, 415, 'Unsupported media type\n', 'text/plain; charset=utf-8');
			return;
		}
		const chunks: Buffer[] = [];
		let size = 0;
		let tooLarge = false;
		req.on('data', (chunk: Buffer) => {
			if (tooLarge) return;
			size += chunk.length;
			if (size > MAX_BODY_BYTES) {
				tooLarge = true;
				send(res, 413, 'Too large\n', 'text/plain; charset=utf-8', () => req.destroy());
				return;
			}
			chunks.push(chunk);
		});
		req.on('end', () => {
			if (tooLarge) return;
			const form = new URLSearchParams(Buffer.concat(chunks).toString('utf-8'));
			const states = form.getAll('state');
			if (spent || settled || states.length !== 1 || !statesMatch(options.state, states[0])) {
				send(res, 400, PAGE_BAD_STATE);
				return;
			}
			spent = true;
			const keys = form.getAll('key');
			const errors = form.getAll('error');
			if (errors.length) {
				const denied = errors.length === 1 && errors[0] === 'access_denied';
				answerAndFinish(res, 200, PAGE_CANCELLED, {
					ok: false,
					reason: 'denied',
					message: denied ? 'You chose Cancel in the browser, so nothing was connected.' : 'The connect page reported an error, so nothing was connected.',
				});
				return;
			}
			let payload: ConnectorKeyPayload;
			try {
				if (keys.length !== 1) throw new Error('The connect page sent no key.');
				payload = decodeConnectorKey(keys[0]);
			} catch (err) {
				const message = (err as Error).message;
				answerAndFinish(res, 400, pageRefused(escapeHTML(message)), { ok: false, reason: 'bad-key', message });
				return;
			}
			//Keep the browser waiting for the truth: "Connected" only once
			//the key is verified and saved. The overall deadline keeps
			//running: a verification that never answers still ends.
			//If the tab goes away meanwhile, nobody will read the answer:
			//finish as soon as the verification does, with its real outcome.
			let browserGone = false;
			res.on('close', () => { browserGone = true; });
			verifying = true;
			options.accept(keys[0].trim(), payload, () => !settled).then(() => {
				verifying = false;
				if (settled) return;
				succeeded = { ok: true, payload };
				if (timer) clearTimeout(timer);
				const result = succeeded;
				if (browserGone) {
					finish(result);
					return;
				}
				graceTimer = setTimeout(() => finish(result), DONE_GRACE_MS);
				res.writeHead(303, {
					'Location': `http://127.0.0.1:${port}/done`,
					'Content-Length': 0,
					'Cache-Control': 'no-store',
					'Referrer-Policy': 'no-referrer',
					'Connection': 'close',
				});
				res.end();
			}, err => {
				verifying = false;
				const message = (err as Error).message || String(err);
				if (settled) return;
				const result: LoginOutcome = { ok: false, reason: 'unverified', message };
				if (browserGone) {
					finish(result);
					return;
				}
				answerAndFinish(res, 400, pageRefused(escapeHTML(message)), result);
			});
		});
	});

	server.on('error', err => {
		if (!port) rejectListener(err);
	});
	server.listen(0, '127.0.0.1', () => {
		const address = server.address();
		port = typeof address === 'object' && address ? address.port : 0;
		timer = setTimeout(() => finish({
			ok: false,
			reason: 'timeout',
			message: verifying
				? `card-web's sign-in service did not answer within ${describeDuration(options.timeoutMs)}, so nothing was saved.`
				: `No answer from the browser within ${describeDuration(options.timeoutMs)}.`,
		}), options.timeoutMs);
		resolveListener({
			port,
			outcome,
			//Once the key is saved (waiting out the /done grace), stopping
			//changes nothing: it is signed in, and says so.
			abort: () => finish(succeeded || { ok: false, reason: 'aborted', message: 'Stopped before the browser answered.' }),
		});
	});
});

//--- The command ---

export interface LoginEnvironment {
	env: Record<string, string | undefined>;
	log?: (message: string) => void;
	print?: (message: string) => void;
	retryPolicy?: RetryPolicy;
	//Opens the URL in the user's browser. Default: $CARD_WEB_OPEN_CMD, else
	//`open` on macOS, `xdg-open` elsewhere; failures are ignored (the URL is
	//printed anyway).
	openBrowser?: (url: string) => void;
	loginTimeoutMs?: number;
	//Called once the listener is up (tests drive the callback from here).
	onListening?: (info: { port: number, state: string, url: string }) => void;
}

//CARD_WEB_OPEN_CMD names another program to open the URL with: a path or
//command name with no arguments (it is run without a shell, and gets the URL
//as its one argument). A stand-in browser in tests of install.sh, say.
const defaultOpenBrowser = (url: string, env: Record<string, string | undefined>): void => {
	const command = env.CARD_WEB_OPEN_CMD || (process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? '' : 'xdg-open');
	if (!command) return;
	try {
		const child = spawn(command, [url], { stdio: 'ignore', detached: true });
		child.on('error', () => { /* no browser opener: the URL is printed */ });
		child.unref();
	} catch {
		//The URL is printed; the user can open it.
	}
};

export const runLogin = async (argv: string[], environment: LoginEnvironment): Promise<number> => {
	const log = environment.log || ((message: string) => console.error(message));
	let args: LoginArgs;
	try {
		args = parseLoginArgs(argv, environment.env);
	} catch (err) {
		if (!(err instanceof LoginUsageError)) throw err;
		log(`Error: ${err.message}\n\n${LOGIN_USAGE}`);
		return 2;
	}
	if (args.help) {
		(environment.print || ((message: string) => console.log(message)))(LOGIN_USAGE);
		return 0;
	}

	const state = newState();
	const accept = async (key: string, payload: ConnectorKeyPayload, isLive: () => boolean): Promise<void> => {
		let exchanged;
		try {
			exchanged = await exchangeRefreshToken({
				apiKey: payload.apiKey,
				refreshToken: payload.refreshToken,
				siteDomain: payload.siteDomain,
				endpoint: environment.env.CARD_WEB_EXPORT_SECURETOKEN_URL,
				retryPolicy: environment.retryPolicy,
			});
		} catch (err) {
			if (err instanceof KeyDeadError) throw new Error(`card-web refused the sign-in (${err.reason}).`);
			throw err;
		}
		if (exchanged.uid !== payload.uid) throw new Error(`The sign-in says it is for user ${payload.uid}, but signs in as ${exchanged.uid}.`);
		//Timed out or stopped while verifying: already reported as not
		//signed in, so save nothing.
		if (!isLive()) throw new Error('Stopped before the sign-in was saved.');
		fs.mkdirSync(path.dirname(path.resolve(args.keyFile)), { recursive: true, mode: 0o700 });
		writeFileAtomic(args.keyFile, key + '\n', 0o600);
	};

	let listener: Listener;
	try {
		listener = await startListener({ state, timeoutMs: environment.loginTimeoutMs || DEFAULT_LOGIN_TIMEOUT_MS, accept });
	} catch (err) {
		log(`Error: could not listen on 127.0.0.1: ${(err as Error).message}`);
		return 1;
	}
	const url = connectURL(args.site, listener.port, state);
	const onSignal = () => listener.abort();
	process.once('SIGINT', onSignal);
	process.once('SIGTERM', onSignal);
	try {
		log(`To sign in, open this address in your browser${args.openBrowser ? ' (opening it now)' : ''}:\n\n  ${url}\n\nThen sign in to card-web and choose Allow. If the page says 404, or asks you to use this tab instead of another, reload it (Cmd-Shift-R), or press Reload on its "Update ready" banner. Waiting up to ${describeDuration(environment.loginTimeoutMs || DEFAULT_LOGIN_TIMEOUT_MS)}...`);
		if (environment.onListening) environment.onListening({ port: listener.port, state, url });
		if (args.openBrowser) (environment.openBrowser || (u => defaultOpenBrowser(u, environment.env)))(url);
		const result = await listener.outcome;
		if (result.ok) {
			log(`Signed in to ${args.site} as ${result.payload.email || result.payload.uid}. Saved to ${args.keyFile}`);
			return 0;
		}
		//The link is spent either way: say exactly how to get a new one.
		const again = result.reason === 'timeout' || result.reason === 'aborted' ? ' To try again, run `card-web-export login` again (or re-run the installer) for a new link.' : '';
		log(`Not signed in: ${result.message}${again}`);
		return 1;
	} finally {
		process.removeListener('SIGINT', onSignal);
		process.removeListener('SIGTERM', onSignal);
	}
};
