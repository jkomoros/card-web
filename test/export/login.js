/*eslint-env node, mocha*/

//`card-web-export login`: the loopback listener the connect page posts the
//sign-in back to. Everything here goes over real sockets: a real HTTP
//listener, requests shaped the way a browser's top-level form POST is
//(http.request, so Host and Content-Type are exactly what a browser sends),
//and a fake securetoken service on another port for the verification
//exchange. The last test stands in for card-web's /connect page end to end
//and then runs an export with the key file the login saved.

import assert from 'assert';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';

import {
	parseLoginArgs,
	normalizeSite,
	connectURL,
	defaultKeyFile,
	statesMatch,
	newState,
	DEFAULT_SITE,
	DEFAULT_LOGIN_TIMEOUT_MS,
	startListener,
} from '../../lib/tools/export/login.js';

import {
	run,
} from '../../lib/tools/export/cli.js';

import {
	encodeConnectorKey,
} from '../../lib/shared/connector-key.js';

const REFRESH_TOKEN = 'refresh-token-SECRET-1234567890';
const KEY = encodeConnectorKey({ v: 1, apiKey: 'API', projectId: 'p', siteDomain: 'example.cards', refreshToken: REFRESH_TOKEN, uid: 'u1', email: 'e@example.com' });
const FAST = { timeoutMs: 2000, retries: 0, sleep: async () => {} };

//--- helpers ---

const listen = (handler) => new Promise(resolve => {
	const server = http.createServer(handler);
	server.listen(0, '127.0.0.1', () => resolve(server));
});

const closeServer = (server) => new Promise(resolve => {
	server.closeAllConnections();
	server.close(() => resolve());
});

//A fake securetoken.googleapis.com. `behaviour(body)` returns [status, json]
//(or a promise of one).
const fakeSecureToken = async (behaviour) => {
	const calls = [];
	const server = await listen((req, res) => {
		let body = '';
		req.on('data', c => body += c);
		req.on('end', async () => {
			const params = new URLSearchParams(body);
			calls.push({ url: req.url, refreshToken: params.get('refresh_token'), referer: req.headers.referer });
			const [status, json] = await behaviour(params);
			res.writeHead(status, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify(json));
		});
	});
	return { server, calls, endpoint: `http://127.0.0.1:${server.address().port}` };
};

const ok = () => [200, { id_token: 'ID', refresh_token: REFRESH_TOKEN, user_id: 'u1', expires_in: '3600' }];

//A request the way a browser sends it. `form` is an object or a raw string.
//Like a browser, it follows a 303 with a GET (unless follow is false); the
//result then carries `redirect` (the 303's status and Location) and the
//final page.
const request = async (options) => {
	const first = await requestOnce(options);
	if (first.status !== 303 || options.follow === false) return first;
	const location = new URL(first.headers.location);
	const final = await requestOnce({ port: Number(location.port), method: 'GET', pathname: location.pathname, host: location.host, origin: undefined });
	return { ...final, redirect: { status: first.status, location: first.headers.location, text: first.text } };
};

const requestOnce = ({ port, method = 'POST', pathname = '/callback', form, contentType = 'application/x-www-form-urlencoded', host, origin = 'null' }) => new Promise((resolve, reject) => {
	const body = form === undefined ? '' : typeof form === 'string' ? form : new URLSearchParams(form).toString();
	const req = http.request({
		host: '127.0.0.1',
		port,
		method,
		path: pathname,
		headers: {
			Host: host || `127.0.0.1:${port}`,
			...(origin ? { Origin: origin } : {}),
			...(method === 'POST' ? { 'Content-Type': contentType, 'Content-Length': Buffer.byteLength(body) } : {}),
		},
	}, res => {
		let text = '';
		res.on('data', c => text += c);
		res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
	});
	req.on('error', reject);
	req.end(body);
});

//Runs `card-web-export login` (through the real CLI entry) and hands the
//listener to `drive` once it is up. Resolves with the exit code, the log and
//what drive returned.
const login = async ({ endpoint, keyFile, drive, timeoutMs = 10000, extraArgs = [], openBrowser }) => {
	const logs = [];
	let driven;
	const code = await run(['login', '--site', 'example.cards', '--key-file', keyFile, ...extraArgs], {
		env: { CARD_WEB_EXPORT_SECURETOKEN_URL: endpoint },
		log: m => logs.push(m),
		retryPolicy: FAST,
		loginTimeoutMs: timeoutMs,
		openBrowser: openBrowser || (() => {}),
		onListening: (info) => { driven = drive(info); },
	});
	return { code, logs, driven: await driven };
};

const tmpKeyFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cwe-login-')), 'nested', 'key');

const assertNoSecretsLogged = (logs) => {
	const all = logs.join('\n');
	assert.ok(!all.includes(KEY), 'the key is never logged');
	assert.ok(!all.includes(KEY.slice(5, 40)), 'no fragment of the key is logged');
	assert.ok(!all.includes(REFRESH_TOKEN), 'the refresh token is never logged');
};

const portIsClosed = (port) => new Promise(resolve => {
	const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/callback' });
	req.on('error', err => resolve(err.code === 'ECONNREFUSED'));
	req.on('response', () => resolve(false));
	req.end();
});

//--- tests ---

describe('export: login arguments', () => {

	it('normalizes the site and builds the connect URL', () => {
		assert.strictEqual(normalizeSite('thecompendium.cards'), 'thecompendium.cards');
		assert.strictEqual(normalizeSite('https://Dev-Complexity-Compendium.web.app/'), 'dev-complexity-compendium.web.app');
		assert.strictEqual(normalizeSite('localhost:8088'), 'localhost:8088');
		assert.throws(() => normalizeSite('example.cards/connect'), /host name/);
		assert.throws(() => normalizeSite('evil.com?x=1'), /host name/);
		assert.throws(() => normalizeSite(''), /host name/);
		assert.strictEqual(connectURL('thecompendium.cards', 5123, 'abc_-'), 'https://thecompendium.cards/connect.html?port=5123&state=abc_-');
		assert.strictEqual(connectURL('localhost:8088', 5123, 's'), 'http://localhost:8088/connect.html?port=5123&state=s');
		assert.strictEqual(connectURL('127.0.0.1:8088', 5123, 's'), 'http://127.0.0.1:8088/connect.html?port=5123&state=s');
	});

	it('defaults to the production site and the installer\'s key file', () => {
		const args = parseLoginArgs([], { HOME: '/Users/mary' });
		assert.strictEqual(args.site, DEFAULT_SITE);
		assert.strictEqual(DEFAULT_SITE, 'thecompendium.cards');
		assert.strictEqual(defaultKeyFile({ HOME: '/Users/mary' }, 'darwin'), '/Users/mary/Library/Application Support/card-web-export/key');
		assert.strictEqual(defaultKeyFile({ HOME: '/home/m' }, 'linux'), '/home/m/.config/card-web-export/key');
		assert.strictEqual(defaultKeyFile({ HOME: '/Users/mary', CARD_WEB_EXPORT_HOME: '/tmp/x' }, 'darwin'), '/tmp/x/key');
		assert.strictEqual(parseLoginArgs(['--key-file', 'k', '--no-browser', '--site', 'localhost:8088'], {}).openBrowser, false);
		assert.throws(() => parseLoginArgs(['--bogus'], {}), /Unknown argument/);
		assert.throws(() => parseLoginArgs(['--site'], {}), /needs a value/);
	});

	it('makes a 43-character base64url state and compares states exactly', () => {
		const state = newState();
		assert.match(state, /^[A-Za-z0-9_-]{43}$/);
		assert.notStrictEqual(newState(), state);
		assert.ok(statesMatch(state, state));
		assert.ok(!statesMatch(state, state.slice(0, -1)));
		assert.ok(!statesMatch(state, state + 'x'));
		assert.ok(!statesMatch(state, ''));
		assert.ok(!statesMatch(state, undefined));
	});

	it('prints login help to stdout and exits 2 on bad login arguments', async () => {
		const printed = [];
		assert.strictEqual(await run(['login', '--help'], { env: {}, log: () => assert.fail('help goes to stdout'), print: m => printed.push(m) }), 0);
		assert.match(printed[0], /^Usage: card-web-export login/);
		const logs = [];
		assert.strictEqual(await run(['login', '--site', 'a/b'], { env: {}, log: m => logs.push(m) }), 2);
		assert.match(logs[0], /--site must be a host name/);
	});
});

describe('export: login listener', function() {
	this.timeout(20000);

	let secure;
	afterEach(async () => {
		if (secure) await closeServer(secure.server);
		secure = null;
	});

	it('saves a verified key, mode 0600, answers Connected, and stops listening', async () => {
		secure = await fakeSecureToken(ok);
		const keyFile = tmpKeyFile();
		let opened = '';
		const { code, logs, driven } = await login({
			endpoint: secure.endpoint,
			keyFile,
			openBrowser: url => opened = url,
			drive: async ({ port, state, url }) => {
				assert.strictEqual(url, `https://example.cards/connect.html?port=${port}&state=${state}`);
				return { port, res: await request({ port, form: { state, key: KEY } }) };
			},
		});
		assert.strictEqual(code, 0, logs.join('\n'));
		assert.match(opened, /^https:\/\/example\.cards\/connect\.html\?port=\d+&state=[A-Za-z0-9_-]{43}$/);
		assert.strictEqual(driven.res.redirect.status, 303, 'Post/Redirect/GET: a reload must not re-send the key');
		assert.strictEqual(driven.res.redirect.location, `http://127.0.0.1:${driven.port}/done`);
		assert.strictEqual(driven.res.redirect.text, '');
		assert.strictEqual(driven.res.status, 200);
		assert.match(driven.res.text, /Connected\. You can close this tab and return to the terminal\./);
		assert.match(driven.res.headers['content-type'], /^text\/html/);
		assert.strictEqual(driven.res.headers['access-control-allow-origin'], undefined, 'a top-level form POST needs no CORS header');
		assert.strictEqual(driven.res.headers['access-control-allow-private-network'], undefined);
		assert.strictEqual(fs.readFileSync(keyFile, 'utf-8'), KEY + '\n');
		assert.strictEqual(fs.statSync(keyFile).mode & 0o777, 0o600);
		assert.strictEqual(fs.statSync(path.dirname(keyFile)).mode & 0o777, 0o700);
		assert.deepStrictEqual(fs.readdirSync(path.dirname(keyFile)), ['key'], 'no temp file left behind');
		assert.strictEqual(secure.calls.length, 1, 'verified with exactly one token exchange');
		assert.strictEqual(secure.calls[0].refreshToken, REFRESH_TOKEN);
		assert.strictEqual(secure.calls[0].referer, 'https://example.cards/');
		assert.match(logs.at(-1), /Signed in to example\.cards as e@example\.com/);
		assertNoSecretsLogged(logs);
		assert.ok(await portIsClosed(driven.port), 'the listener is gone');
	});

	it('replaces an existing, more open key file with a 0600 one', async () => {
		secure = await fakeSecureToken(ok);
		const keyFile = tmpKeyFile();
		fs.mkdirSync(path.dirname(keyFile), { recursive: true });
		fs.writeFileSync(keyFile, 'cwk1.old\n', { mode: 0o644 });
		fs.chmodSync(keyFile, 0o644);
		const { code } = await login({ endpoint: secure.endpoint, keyFile, drive: ({ port, state }) => request({ port, form: { state, key: KEY } }) });
		assert.strictEqual(code, 0);
		assert.strictEqual(fs.readFileSync(keyFile, 'utf-8'), KEY + '\n');
		assert.strictEqual(fs.statSync(keyFile).mode & 0o777, 0o600);
	});

	it('refuses a wrong state with 400 and keeps waiting for the right one', async () => {
		secure = await fakeSecureToken(ok);
		const keyFile = tmpKeyFile();
		const { code, driven } = await login({
			endpoint: secure.endpoint,
			keyFile,
			drive: async ({ port, state }) => {
				const wrong = await request({ port, form: { state: state.slice(0, -1) + (state.endsWith('A') ? 'B' : 'A'), key: KEY } });
				const missing = await request({ port, form: { key: KEY } });
				const doubled = await request({ port, form: `state=${state}&state=${state}&key=${encodeURIComponent(KEY)}` });
				const right = await request({ port, form: { state, key: KEY } });
				return { wrong, missing, doubled, right };
			},
		});
		assert.strictEqual(driven.wrong.status, 400);
		assert.match(driven.wrong.text, /not the one the terminal is waiting for/);
		assert.strictEqual(driven.missing.status, 400);
		assert.strictEqual(driven.doubled.status, 400);
		assert.strictEqual(driven.right.redirect.status, 303);
		assert.strictEqual(driven.right.status, 200);
		assert.strictEqual(code, 0);
		assert.strictEqual(secure.calls.length, 1, 'refused requests never reach the token service');
	});

	it('uses the state once: a second post while the first is verifying is refused', async () => {
		let release;
		const gate = new Promise(resolve => release = resolve);
		secure = await fakeSecureToken(async () => { await gate; return ok(); });
		const keyFile = tmpKeyFile();
		const { code, driven } = await login({
			endpoint: secure.endpoint,
			keyFile,
			drive: async ({ port, state }) => {
				const first = request({ port, form: { state, key: KEY } });
				//Let the first reach the token service before the replay.
				while (secure.calls.length === 0) await new Promise(r => setTimeout(r, 5));
				const replay = await request({ port, form: { state, key: KEY } });
				release();
				return { first: await first, replay };
			},
		});
		assert.strictEqual(code, 0);
		assert.strictEqual(driven.replay.status, 400);
		assert.strictEqual(driven.first.redirect.status, 303);
		assert.strictEqual(driven.first.status, 200);
		assert.strictEqual(secure.calls.length, 1);
	});

	it('answers only POST /callback, with a form body, addressed to 127.0.0.1', async () => {
		secure = await fakeSecureToken(ok);
		const keyFile = tmpKeyFile();
		const { code, driven } = await login({
			endpoint: secure.endpoint,
			keyFile,
			drive: async ({ port, state }) => {
				const results = {
					get: await request({ port, method: 'GET' }),
					getWithQuery: await request({ port, method: 'GET', pathname: `/callback?state=${state}&key=${encodeURIComponent(KEY)}` }),
					root: await request({ port, pathname: '/', form: { state, key: KEY } }),
					doneBeforeSuccess: await request({ port, method: 'GET', pathname: '/done' }),
					json: await request({ port, form: JSON.stringify({ state, key: KEY }), contentType: 'application/json' }),
					rebound: await request({ port, form: { state, key: KEY }, host: `evil.example:${port}` }),
					localhostName: await request({ port, form: { state, key: KEY }, host: `localhost:${port}` }),
					huge: await request({ port, form: 'x='.padEnd(70 * 1024, 'y') }),
				};
				results.right = await request({ port, form: { state, key: KEY } });
				return results;
			},
		});
		assert.strictEqual(driven.get.status, 405);
		assert.strictEqual(driven.get.headers.allow, 'POST');
		assert.strictEqual(driven.getWithQuery.status, 405);
		assert.strictEqual(driven.root.status, 404);
		assert.strictEqual(driven.doneBeforeSuccess.status, 404, '/done exists only once signed in');
		assert.strictEqual(driven.json.status, 415);
		assert.strictEqual(driven.rebound.status, 400);
		assert.strictEqual(driven.localhostName.status, 400);
		assert.strictEqual(driven.huge.status, 413);
		assert.strictEqual(driven.right.redirect.status, 303, 'none of those spent the state');
		assert.strictEqual(code, 0);
	});

	it('Cancel (error=access_denied) saves nothing, says so, and exits 1', async () => {
		secure = await fakeSecureToken(ok);
		const keyFile = tmpKeyFile();
		const { code, logs, driven } = await login({
			endpoint: secure.endpoint,
			keyFile,
			drive: async ({ port, state }) => ({ port, res: await request({ port, form: { state, error: 'access_denied' } }) }),
		});
		assert.strictEqual(code, 1);
		assert.strictEqual(driven.res.status, 200);
		assert.match(driven.res.text, /You chose Cancel/);
		assert.match(logs.at(-1), /Not signed in: You chose Cancel in the browser/);
		assert.ok(!fs.existsSync(keyFile));
		assert.strictEqual(secure.calls.length, 0);
		assert.ok(await portIsClosed(driven.port));
	});

	it('refuses a malformed key with 400, saves nothing, and exits 1', async () => {
		secure = await fakeSecureToken(ok);
		const keyFile = tmpKeyFile();
		const { code, logs, driven } = await login({
			endpoint: secure.endpoint,
			keyFile,
			drive: async ({ port, state }) => request({ port, form: { state, key: 'cwk1.bm90IGpzb24' } }),
		});
		assert.strictEqual(code, 1);
		assert.strictEqual(driven.status, 400);
		assert.match(logs.at(-1), /Not signed in: Connector key does not contain valid JSON/);
		assert.ok(!fs.existsSync(keyFile));
		assert.strictEqual(secure.calls.length, 0);
	});

	it('refuses a key the token service rejects, or one for another user, and saves nothing', async () => {
		for (const [behaviour, expected] of [
			[() => [400, { error: { message: 'TOKEN_EXPIRED' } }], /refused the sign-in \(TOKEN_EXPIRED\)/],
			[() => [200, { id_token: 'ID', refresh_token: 'R', user_id: 'someone-else' }], /signs in as someone-else/],
		]) {
			secure = await fakeSecureToken(behaviour);
			const keyFile = tmpKeyFile();
			const { code, logs, driven } = await login({ endpoint: secure.endpoint, keyFile, drive: ({ port, state }) => request({ port, form: { state, key: KEY } }) });
			assert.strictEqual(code, 1);
			assert.strictEqual(driven.status, 400);
			assert.match(driven.text, /could not use this sign-in/);
			assert.match(logs.at(-1), expected);
			assert.ok(!fs.existsSync(keyFile));
			assertNoSecretsLogged(logs);
			await closeServer(secure.server);
			secure = null;
		}
	});

	it('a tab closed during verification still ends the login, with the key saved and reported', async () => {
		let release;
		const gate = new Promise(resolve => release = resolve);
		secure = await fakeSecureToken(async () => { await gate; return ok(); });
		const keyFile = tmpKeyFile();
		const started = Date.now();
		const { code, logs } = await login({
			endpoint: secure.endpoint,
			keyFile,
			drive: async ({ port, state }) => {
				const body = new URLSearchParams({ state, key: KEY }).toString();
				const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/callback', headers: { Host: `127.0.0.1:${port}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) } });
				req.on('error', () => {});
				req.end(body);
				while (secure.calls.length === 0) await new Promise(r => setTimeout(r, 5));
				req.destroy();
				//Let the listener see the tab go before verification answers.
				await new Promise(r => setTimeout(r, 50));
				release();
			},
		});
		assert.strictEqual(code, 0, logs.join('\n'));
		assert.ok(Date.now() - started < 3000, 'ended as soon as verification did, not after the /done grace period');
		assert.strictEqual(fs.readFileSync(keyFile, 'utf-8'), KEY + '\n');
		assert.match(logs.at(-1), /Signed in to example\.cards/);
	});

	it('a tab closed while a refused key is verified ends at once, with the real reason', async () => {
		secure = await fakeSecureToken(async () => { await new Promise(r => setTimeout(r, 300)); return [400, { error: { message: 'TOKEN_EXPIRED' } }]; });
		const keyFile = tmpKeyFile();
		const started = Date.now();
		const { code, logs } = await login({
			endpoint: secure.endpoint,
			keyFile,
			timeoutMs: 5000,
			drive: async ({ port, state }) => {
				const body = new URLSearchParams({ state, key: KEY }).toString();
				const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/callback', headers: { Host: `127.0.0.1:${port}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) } });
				req.on('error', () => {});
				req.end(body);
				while (secure.calls.length === 0) await new Promise(r => setTimeout(r, 5));
				req.destroy();
			},
		});
		assert.strictEqual(code, 1);
		assert.ok(Date.now() - started < 2500, `ended when verification did, not at the deadline (${Date.now() - started} ms)`);
		assert.match(logs.at(-1), /Not signed in: card-web refused the sign-in \(TOKEN_EXPIRED\)/);
		assert.ok(!fs.existsSync(keyFile));
	});

	it('stopping after the key is saved (waiting for /done) still reports signed in', async () => {
		const saved = [];
		const listener = await startListener({ state: 'S'.repeat(43), timeoutMs: 10000, accept: async (key) => { saved.push(key); } });
		const res = await request({ port: listener.port, form: { state: 'S'.repeat(43), key: KEY }, follow: false });
		assert.strictEqual(res.status, 303);
		listener.abort();
		const outcome = await listener.outcome;
		assert.strictEqual(outcome.ok, true, 'the key is saved, so it is signed in');
		assert.deepStrictEqual(saved, [KEY]);
		assert.ok(await portIsClosed(listener.port));
	});

	it('the command exits promptly when stopped while verification hangs', async function() {
		//Through the real entry point, as a separate process: a pending
		//token request must not keep it alive once the outcome is decided.
		const hanging = await listen(() => { /* never answers */ });
		const keyFile = tmpKeyFile();
		const { spawn } = await import('child_process');
		const child = spawn(process.execPath, [new URL('../../lib/tools/export/main.js', import.meta.url).pathname, 'login', '--no-browser', '--site', 'example.cards', '--key-file', keyFile], {
			env: { ...process.env, CARD_WEB_EXPORT_SECURETOKEN_URL: `http://127.0.0.1:${hanging.address().port}` },
			stdio: ['ignore', 'ignore', 'pipe'],
		});
		let stderr = '';
		const url = await new Promise((resolve, reject) => {
			child.stderr.on('data', c => {
				stderr += c;
				const m = /https:\/\/example\.cards\/connect\.html\?port=(\d+)&state=([A-Za-z0-9_-]+)/.exec(stderr);
				if (m) resolve(m);
			});
			child.on('exit', () => reject(new Error('exited early: ' + stderr)));
		});
		request({ port: Number(url[1]), form: { state: url[2], key: KEY } }).catch(() => {});
		//Wait until the verification request is in flight, then stop.
		await new Promise(r => setTimeout(r, 500));
		const started = Date.now();
		child.kill('SIGINT');
		const exitCode = await new Promise(resolve => child.on('exit', code => resolve(code)));
		const tookMs = Date.now() - started;
		await closeServer(hanging);
		assert.strictEqual(exitCode, 1, stderr);
		assert.ok(tookMs < 3000, `exited in ${tookMs} ms`);
		assert.match(stderr, /Not signed in: Stopped before the browser answered/);
		assert.ok(!fs.existsSync(keyFile));
	});

	it('a timeout during verification saves nothing, matching what it reports', async () => {
		let release;
		const gate = new Promise(resolve => release = resolve);
		secure = await fakeSecureToken(async () => { await gate; return ok(); });
		const keyFile = tmpKeyFile();
		const { code, logs, driven } = await login({
			endpoint: secure.endpoint,
			keyFile,
			timeoutMs: 500,
			drive: async ({ port, state }) => {
				const pending = request({ port, form: { state, key: KEY } }).catch(err => ({ error: err.code }));
				while (secure.calls.length === 0) await new Promise(r => setTimeout(r, 5));
				return pending;
			},
		});
		assert.strictEqual(code, 1);
		assert.match(logs.at(-1), /Not signed in: card-web's sign-in service did not answer within \d+ seconds, so nothing was saved\./);
		//The verification answers only now, after the deadline.
		release();
		await new Promise(r => setTimeout(r, 200));
		assert.ok(!fs.existsSync(keyFile), 'nothing saved after reporting not signed in');
		assert.ok(driven.error || driven.status !== 200);
	});

	it('an error other than access_denied is reported as an error, and refusal text is escaped', async () => {
		secure = await fakeSecureToken(ok);
		let keyFile = tmpKeyFile();
		let result = await login({ endpoint: secure.endpoint, keyFile, drive: ({ port, state }) => request({ port, form: { state, error: 'server_error' } }) });
		assert.strictEqual(result.code, 1);
		assert.match(result.logs.at(-1), /The connect page reported an error/);
		await closeServer(secure.server);
		secure = await fakeSecureToken(() => [400, { error: { message: '<script>alert(1)</script>' } }]);
		keyFile = tmpKeyFile();
		result = await login({ endpoint: secure.endpoint, keyFile, drive: ({ port, state }) => request({ port, form: { state, key: KEY } }) });
		assert.strictEqual(result.code, 1);
		assert.ok(!result.driven.text.includes('<script>'), 'reflected error text is escaped');
		assert.match(result.driven.text, /&lt;script&gt;/);
	});

	it('waits 15 minutes by default, and says so', async () => {
		assert.strictEqual(DEFAULT_LOGIN_TIMEOUT_MS, 15 * 60 * 1000);
		secure = await fakeSecureToken(ok);
		const logs = [];
		//No loginTimeoutMs: the default applies. Answer at once so the test is quick.
		const code = await run(['login', '--site', 'example.cards', '--key-file', tmpKeyFile()], {
			env: { CARD_WEB_EXPORT_SECURETOKEN_URL: secure.endpoint },
			log: m => logs.push(m),
			retryPolicy: FAST,
			openBrowser: () => {},
			onListening: ({ port, state }) => { request({ port, form: { state, key: KEY } }); },
		});
		assert.strictEqual(code, 0);
		assert.match(logs[0], /Waiting up to 15 minutes\.\.\.$/);
		const printed = [];
		await run(['login', '--help'], { env: {}, print: m => printed.push(m) });
		assert.match(printed[0], /Waits up to 15 minutes\./);
	});

	it('gives up after the timeout, saving nothing', async () => {
		secure = await fakeSecureToken(ok);
		const keyFile = tmpKeyFile();
		const started = Date.now();
		const { code, logs, driven } = await login({ endpoint: secure.endpoint, keyFile, timeoutMs: 300, drive: async ({ port }) => port });
		assert.strictEqual(code, 1);
		assert.ok(Date.now() - started < 5000);
		assert.match(logs.at(-1), /Not signed in: No answer from the browser within 0 seconds\. To try again, run `card-web-export login` again \(or re-run the installer\) for a new link\./);
		assert.ok(!fs.existsSync(keyFile));
		assert.ok(await portIsClosed(driven));
	});

	it('opens the address with CARD_WEB_OPEN_CMD (the real launch path, as install.sh tests use it)', async () => {
		secure = await fakeSecureToken(ok);
		const keyFile = tmpKeyFile();
		const dir = path.dirname(path.dirname(keyFile));
		const opener = path.join(dir, 'opener');
		//A stand-in browser: a separate process given the URL as its one
		//argument, posting the key back like the connect page.
		fs.writeFileSync(opener, `#!${process.execPath}
const url = new URL(process.argv[2]);
fetch('http://127.0.0.1:' + url.searchParams.get('port') + '/callback', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ state: url.searchParams.get('state'), key: ${JSON.stringify(KEY)} }) });
`, { mode: 0o755 });
		const logs = [];
		const code = await run(['login', '--site', 'example.cards', '--key-file', keyFile], {
			env: { CARD_WEB_EXPORT_SECURETOKEN_URL: secure.endpoint, CARD_WEB_OPEN_CMD: opener },
			log: m => logs.push(m),
			retryPolicy: FAST,
			loginTimeoutMs: 10000,
		});
		assert.strictEqual(code, 0, logs.join('\n'));
		assert.strictEqual(fs.readFileSync(keyFile, 'utf-8'), KEY + '\n');
	});

	it('--no-browser only prints the address', async () => {
		secure = await fakeSecureToken(ok);
		const keyFile = tmpKeyFile();
		const { code, logs } = await login({
			endpoint: secure.endpoint,
			keyFile,
			extraArgs: ['--no-browser'],
			openBrowser: () => assert.fail('must not open a browser'),
			drive: ({ port, state }) => request({ port, form: { state, key: KEY } }),
		});
		assert.strictEqual(code, 0);
		assert.match(logs[0], /open this address in your browser:\n\n {2}https:\/\/example\.cards\/connect\.html\?port=\d+&state=/);
	});
});

describe('export: login end to end with a stand-in connect page', function() {
	this.timeout(20000);

	it('the connect page form-posts the key back; the export then signs in with the saved file', async () => {
		const secure = await fakeSecureToken(ok);
		//Stands in for card-web's /connect: on Allow it renders an
		//auto-submitting form targeting the CLI's callback, as the real page
		//does (contract v1, step 3).
		const connectPage = await listen((req, res) => {
			const url = new URL(req.url, 'http://x');
			assert.strictEqual(url.pathname, '/connect.html');
			const port = url.searchParams.get('port');
			const state = url.searchParams.get('state');
			const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
			res.writeHead(200, { 'Content-Type': 'text/html' });
			res.end(`<form method="post" action="http://127.0.0.1:${esc(port)}/callback"><input type="hidden" name="state" value="${esc(state)}"><input type="hidden" name="key" value="${esc(KEY)}"></form><script>document.forms[0].submit()</script>`);
		});
		const site = `localhost:${connectPage.address().port}`;
		const keyFile = tmpKeyFile();
		const logs = [];
		let submitted;
		//The "browser": loads the page the CLI opened, and submits its form
		//the way a browser does a form POST.
		const browser = async (openedURL) => {
			const html = await (await fetch(openedURL)).text();
			const action = /action="([^"]+)"/.exec(html)[1].replace(/&amp;/g, '&');
			const fields = {};
			for (const [, name, value] of html.matchAll(/name="([^"]+)" value="([^"]*)"/g)) fields[name] = value.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
			const target = new URL(action);
			submitted = await request({ port: Number(target.port), pathname: target.pathname, form: fields, origin: `http://${site}` });
		};
		let browsing;
		const code = await run(['login', '--site', site, '--key-file', keyFile], {
			env: { CARD_WEB_EXPORT_SECURETOKEN_URL: secure.endpoint },
			log: m => logs.push(m),
			retryPolicy: FAST,
			loginTimeoutMs: 10000,
			openBrowser: url => { browsing = browser(url); },
		});
		await browsing;
		assert.strictEqual(code, 0, logs.join('\n'));
		assert.strictEqual(submitted.redirect.status, 303);
		assert.strictEqual(submitted.status, 200);
		assert.match(submitted.text, /Connected/);
		assertNoSecretsLogged(logs);

		//The exporter reads that file unchanged: its first act is the token
		//exchange with the key's refresh token. (A dead answer keeps this
		//short; the export path itself is covered in test.js.)
		const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cwe-login-state-'));
		const exportLogs = [];
		const before = secure.calls.length;
		const exportCode = await (async () => {
			const original = globalThis.fetch;
			globalThis.fetch = async (url, init) => {
				const body = new URLSearchParams(init.body);
				secure.calls.push({ url, refreshToken: body.get('refresh_token') });
				return { ok: false, status: 400, text: async () => JSON.stringify({ error: { message: 'USER_DISABLED' } }) };
			};
			try {
				return await run(['--key-file', keyFile, '--collection', 'everything', '--state-dir', stateDir, '--ndjson', path.join(stateDir, 'o.ndjson')], { env: {}, log: m => exportLogs.push(m), retryPolicy: FAST });
			} finally {
				globalThis.fetch = original;
			}
		})();
		assert.strictEqual(secure.calls[before].refreshToken, REFRESH_TOKEN, 'the export used the key the login saved');
		assert.strictEqual(exportCode, 3);
		assert.deepStrictEqual(exportLogs, ['Your card-web sign-in for card-web-export no longer works (USER_DISABLED). Run `card-web-export login` (or re-run the installer) to sign in again.']);
		await closeServer(connectPage);
		await closeServer(secure.server);
	});
});
