/*eslint-env node*/
//#773: the perf harness measured whatever server already held its port. These
//drive the guard against real squatters — real listening sockets, not stubs —
//because the failure was a real socket answering, and a stubbed one would
//prove only that the stub was consulted.
import assert from 'assert';
import {spawn, spawnSync} from 'child_process';
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';
import {assertPortFree, verifyServedNonce} from './port-guard.js';

const listen = (server, host, port = 0) => new Promise((resolve, reject) => {
	server.once('error', reject);
	server.listen(port, host, () => resolve(server.address().port));
});
const close = (server) => new Promise(resolve => server.close(() => resolve()));

//A free port: bind an ephemeral one, release it, use its number.
const freePort = async () => {
	const server = net.createServer();
	const port = await listen(server, '127.0.0.1');
	await close(server);
	return port;
};

const ipv6Available = async () => {
	const server = net.createServer();
	try { await listen(server, '::1'); await close(server); return true; } catch { return false; }
};

describe('perf harness port guard (#773)', () => {

	describe('assertPortFree', () => {
		it('passes when nothing holds the port', async () => {
			await assertPortFree(await freePort());
		});

		it('refuses a port held on 127.0.0.1, naming the port and the holder', async () => {
			const squatter = net.createServer();
			const port = await listen(squatter, '127.0.0.1');
			try {
				await assert.rejects(assertPortFree(port), (err) => {
					assert.match(err.message, new RegExp(`port ${port} is already in use on 127\\.0\\.0\\.1`));
					//This process is the squatter. Where lsof exists it must be
					//named; only a machine without lsof may fall back.
					const hasLsof = !spawnSync('lsof', ['-v']).error;
					assert.match(err.message, hasLsof ? new RegExp(`pid ${process.pid}\\b`) : /an unidentified process/);
					return true;
				});
			} finally {
				await close(squatter);
			}
		});

		it('refuses a port held only on ::1, the family a browser may try first for localhost', async function () {
			if (!await ipv6Available()) this.skip();
			const squatter = net.createServer();
			const port = await listen(squatter, '::1');
			try {
				await assert.rejects(assertPortFree(port), /already in use on ::1/);
			} finally {
				await close(squatter);
			}
		});

		it('refuses a squatter that accepts the connection but never speaks HTTP', async () => {
			//A wedged process holding the port is as wrong a target as a live one.
			const squatter = net.createServer(socket => socket.on('error', () => {}));
			const port = await listen(squatter, '127.0.0.1');
			try {
				await assert.rejects(assertPortFree(port), /already in use/);
			} finally {
				await close(squatter);
			}
		});
	});

	describe('against the real dev server run.js spawns', function () {
		//The guard's assumptions about @web/dev-server, checked on the real
		//binary: it serves a plain file from --root-dir verbatim, and a wds
		//serving another directory does not produce it. (Measured: wds's
		//--app-index fallback applies only to extensionless paths, so it 404s
		//the .txt nonce. The guard compares bytes rather than trusting a 404,
		//so it would hold if that fallback ever widened — the SPA case below
		//pins that.)
		this.timeout(30000);
		const servers = [];
		const dirs = [];
		const startWds = async (rootDir) => {
			const port = await freePort();
			const wds = spawn(process.execPath, ['node_modules/@web/dev-server/dist/bin.js', '--root-dir', rootDir, '--app-index', path.join(rootDir, 'index.html'), '--port', String(port)], {detached: true, stdio: 'ignore'});
			servers.push(wds);
			const url = `http://localhost:${port}`;
			for (let i = 0; i < 100; i++) {
				try { if ((await fetch(url)).ok) return url; } catch { /* not up yet */ }
				await new Promise(resolve => setTimeout(resolve, 100));
			}
			throw new Error('wds did not come up');
		};
		const makeRoot = (nonceName, nonce) => {
			const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'port-guard-'));
			dirs.push(dir);
			fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>app shell</title>');
			if (nonceName) fs.writeFileSync(path.join(dir, nonceName), nonce);
			return dir;
		};
		after(() => {
			for (const wds of servers) { try { process.kill(-wds.pid, 'SIGTERM'); } catch { /* gone */ } }
			for (const dir of dirs) fs.rmSync(dir, {recursive: true, force: true});
		});

		it('accepts the server serving this run\'s root, and refuses one serving another root', async () => {
			const NAME = 'perf-harness-nonce-wds.txt';
			const ours = await startWds(makeRoot(NAME, 'our-nonce'));
			await verifyServedNonce(ours, NAME, 'our-nonce');
			const theirs = await startWds(makeRoot(null));
			await assert.rejects(verifyServedNonce(theirs, NAME, 'our-nonce'), /not the one this run spawned/);
		});
	});

	describe('run.js wiring', () => {
		//A source pin, because run.js cannot be driven in a unit test (it needs
		//an emulator and a production build), and without one deleting either
		//call leaves every test above green. Measured: it did.
		const source = fs.readFileSync(new URL('./run.js', import.meta.url), 'utf8');

		it('refuses a held port before seeding, and before checking artifacts', () => {
			const check = source.indexOf('await assertPortFree(PORT)');
			assert.ok(check > 0, 'run.js must await assertPortFree(PORT)');
			assert.ok(check < source.indexOf('load-emulator.js'), 'the port check must run before seeding, which takes minutes');
			assert.ok(check < source.indexOf('for (const artifact of'), 'the port check must run before the artifact check, so a busy port is reported first');
		});

		it('verifies the nonce after the server answers and before the browser launches', () => {
			const wait = source.indexOf('await waitForServer(URL)');
			const verify = source.indexOf('await verifyServedNonce(URL, nonceName, nonce)');
			assert.ok(wait > 0 && verify > wait, 'run.js must verify the nonce after waitForServer');
			assert.ok(verify < source.indexOf('chromium.launch('), 'the nonce check must precede any measurement');
			assert.ok(/fs\.writeFileSync\(noncePath, nonce\)/.test(source) && /path\.join\('build', nonceName\)/.test(source),
				'the nonce must be written under build/, the root wds serves');
		});
	});

	describe('verifyServedNonce', () => {
		const NAME = 'perf-harness-nonce-test.txt';
		const serve = async (handler) => {
			const server = http.createServer(handler);
			const port = await listen(server, '127.0.0.1');
			return {server, url: `http://127.0.0.1:${port}`};
		};

		it('passes when the answering server serves this run\'s nonce', async () => {
			const {server, url} = await serve((req, res) => res.end(req.url === '/' + NAME ? 'abc-123\n' : 'nope'));
			try {
				await verifyServedNonce(url, NAME, 'abc-123');
			} finally {
				await close(server);
			}
		});

		it('refuses a server that 404s the nonce (another checkout\'s build/)', async () => {
			const {server, url} = await serve((req, res) => { res.statusCode = 404; res.end(); });
			try {
				await assert.rejects(verifyServedNonce(url, NAME, 'abc-123'), /not the one this run spawned.*returned 404/);
			} finally {
				await close(server);
			}
		});

		it('refuses an SPA server that answers every path with 200 index.html', async () => {
			//The realistic squatter: another wds started with --app-index, which
			//answers an unknown path with the app shell rather than a 404.
			const {server, url} = await serve((req, res) => res.end('<!doctype html><card-web-app></card-web-app>'));
			try {
				await assert.rejects(verifyServedNonce(url, NAME, 'abc-123'), /returned 200 with a different nonce/);
			} finally {
				await close(server);
			}
		});

		it('refuses a concurrent run\'s nonce', async () => {
			const {server, url} = await serve((req, res) => res.end('someone-elses-nonce'));
			try {
				await assert.rejects(verifyServedNonce(url, NAME, 'abc-123'), (err) => {
					assert.match(err.message, /different nonce/);
					//The refusal names who holds the port, as the pre-check does.
					assert.match(err.message, /Port \d+ is held by /);
					return true;
				});
			} finally {
				await close(server);
			}
		});
	});
});
