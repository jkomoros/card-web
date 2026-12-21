/*eslint-env node*/
//Guards that the server run.js measures is the one it spawned (#773).
//
//run.js serves build/ on a fixed port and then waits for *a* server to answer
//there. If something already held the port, the spawn lost the bind, the wait
//succeeded against the squatter, and the whole acceptance run measured that
//other server — a stale wds from another worktree serving master, twice. The
//result looked plausible; it surfaced, if at all, minutes later as a confusing
//service-worker artifact mismatch.
//
//Two checks, because each misses a case the other catches:
//  - assertPortFree, before spawning: names the port and the holder, in the
//    common case, before minutes of seeding.
//  - verifyServedNonce, after the server answers: proves the answering server
//    serves THIS run's root directory. Covers the race: something binding
//    between the check and the spawn, which spans the whole seeding phase.
import net from 'net';
import {execFileSync} from 'child_process';

//wds asked for `localhost` binds the wildcard (`::`, dual-stack), and a
//listener on a SPECIFIC address coexists with that bind and wins connections
//to its address (measured: a squatter on 127.0.0.1 or ::1 leaves wds starting
//cleanly and answers that address itself). `localhost` resolves to both, so
//either can be the address the harness ends up talking to; both are probed.
const LOOPBACKS = ['127.0.0.1', '::1'];

const acceptsConnection = (host, port, timeoutMs) => new Promise(resolve => {
	const socket = net.connect({host, port});
	const done = (result) => { socket.destroy(); resolve(result); };
	socket.setTimeout(timeoutMs, () => done(false));
	socket.once('connect', () => done(true));
	//ECONNREFUSED: nothing there. EADDRNOTAVAIL / ENETUNREACH: this machine has
	//no such loopback (IPv6 disabled), so nothing can be listening on it either.
	socket.once('error', () => done(false));
});

//Best effort: the PID is what makes the message actionable, but lsof is not
//guaranteed to exist, and its absence must not turn a clear refusal into a
//crash.
const holderDescription = (port) => {
	try {
		const out = execFileSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN'], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']});
		const lines = out.trim().split('\n').slice(1).filter(Boolean);
		if (lines.length) return lines.map(line => {
			const [command, pid] = line.split(/\s+/);
			return `${command} (pid ${pid})`;
		}).filter((value, index, all) => all.indexOf(value) === index).join(', ');
	} catch { /* lsof absent or found nothing */ }
	return 'an unidentified process';
};

export const assertPortFree = async (port, {timeoutMs = 1000} = {}) => {
	const held = [];
	for (const host of LOOPBACKS) {
		if (await acceptsConnection(host, port, timeoutMs)) held.push(host);
	}
	if (!held.length) return;
	throw new Error(`port ${port} is already in use on ${held.join(' and ')} by ${holderDescription(port)}. ` +
		'The harness would measure that server instead of the build under test. ' +
		`Stop it (lsof -ti :${port} | xargs kill) and re-run.`);
};

//The nonce is a file only this run wrote, under the root this run's server
//serves. A server that returns it is serving this directory; any other server
//(another worktree's build, master's checkout) returns a 404 or someone else's
//bytes. Reading it back over HTTP is the check, so it holds for whatever
//answers — not just for what we believe we spawned.
export const verifyServedNonce = async (baseURL, nonceName, nonce) => {
	let body = '';
	let status = 0;
	try {
		const response = await fetch(new URL(nonceName, baseURL));
		status = response.status;
		body = response.ok ? (await response.text()).trim() : '';
	} catch (err) {
		throw new Error(`could not fetch the run nonce from ${baseURL}: ${err.message}`);
	}
	if (body !== nonce) {
		const port = new URL(baseURL).port;
		throw new Error(`the server answering at ${baseURL} is not the one this run spawned ` +
			`(GET /${nonceName} returned ${status}${status === 200 ? ' with a different nonce' : ''}). ` +
			`Port ${port} is held by ${holderDescription(port)}.`);
	}
};
