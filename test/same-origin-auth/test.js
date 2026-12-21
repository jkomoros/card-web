/*eslint-env node, mocha, es2022*/

//SAME-ORIGIN AUTH HELPER (#790). On a host config names, the Firebase Auth
//helper must load from the page's own origin, so redirect sign-in survives
//browser storage partitioning; on every other host, authDomain is untouched,
//because an unregistered authDomain breaks the popup flow too.
//
//Three layers, each the one a regression would actually slip through:
// - the pure rule (lib/src/auth-domain.js);
// - generation: config -> src/config.GENERATED.SECRET.ts, run for real in a
//   scratch directory, since a key the generator drops is indistinguishable
//   in prod from the fix never having shipped;
// - the seam: src/firebase.ts must initialize the app it signs in with
//   through the rule, for the mode it actually runs in.

import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

const REPO = path.resolve(new URL('../..', import.meta.url).pathname);

const PROD_OPTIONS = Object.freeze({apiKey: 'k', authDomain: 'proj.firebaseapp.com', projectId: 'proj'});

let firebaseOptionsForLocation;
let invalidSameOriginAuthHosts;

before(async () => {
	({firebaseOptionsForLocation, invalidSameOriginAuthHosts} = await import('../../lib/src/auth-domain.js'));
});

describe('firebaseOptionsForLocation', () => {
	it('uses the page origin as authDomain on a listed host', () => {
		const result = firebaseOptionsForLocation(PROD_OPTIONS, {hostname: 'thecompendium.cards', host: 'thecompendium.cards'}, ['thecompendium.cards']);
		assert.strictEqual(result.authDomain, 'thecompendium.cards');
		//Nothing else in the config moves: Firebase's guidance is explicit that
		//only authDomain changes.
		assert.deepStrictEqual({...result, authDomain: PROD_OPTIONS.authDomain}, PROD_OPTIONS);
	});

	it('leaves authDomain alone on a host that is not listed', () => {
		for (const location of [
			{hostname: 'proj.web.app', host: 'proj.web.app'},
			{hostname: 'localhost', host: 'localhost:8081'},
			{hostname: 'evil-thecompendium.cards', host: 'evil-thecompendium.cards'},
			{hostname: 'cards', host: 'cards'},
		]) {
			assert.strictEqual(firebaseOptionsForLocation(PROD_OPTIONS, location, ['thecompendium.cards']), PROD_OPTIONS, location.hostname);
		}
	});

	it('changes nothing when no host is listed — the shipped default', () => {
		assert.strictEqual(firebaseOptionsForLocation(PROD_OPTIONS, {hostname: 'thecompendium.cards', host: 'thecompendium.cards'}, []), PROD_OPTIONS);
	});

	it('matches the hostname but keeps the port in authDomain', () => {
		const result = firebaseOptionsForLocation(PROD_OPTIONS, {hostname: 'staging.example.com', host: 'staging.example.com:8443'}, ['staging.example.com']);
		assert.strictEqual(result.authDomain, 'staging.example.com:8443');
	});

	it('matches case-insensitively, as hostnames are', () => {
		const result = firebaseOptionsForLocation(PROD_OPTIONS, {hostname: 'thecompendium.cards', host: 'thecompendium.cards'}, ['TheCompendium.Cards']);
		assert.strictEqual(result.authDomain, 'thecompendium.cards');
	});

	it('tolerates having no location (non-window contexts)', () => {
		assert.strictEqual(firebaseOptionsForLocation(PROD_OPTIONS, undefined, ['thecompendium.cards']), PROD_OPTIONS);
		assert.strictEqual(firebaseOptionsForLocation(PROD_OPTIONS, {hostname: '', host: ''}, ['thecompendium.cards']), PROD_OPTIONS);
	});

	it('does not mutate the generated config object', () => {
		const options = {...PROD_OPTIONS};
		firebaseOptionsForLocation(options, {hostname: 'thecompendium.cards', host: 'thecompendium.cards'}, ['thecompendium.cards']);
		assert.strictEqual(options.authDomain, 'proj.firebaseapp.com');
	});
});

describe('invalidSameOriginAuthHosts', () => {
	it('accepts bare hostnames and an absent key', () => {
		assert.deepStrictEqual(invalidSameOriginAuthHosts(undefined), []);
		assert.deepStrictEqual(invalidSameOriginAuthHosts(['thecompendium.cards', 'dev-complexity-compendium.web.app']), []);
	});

	it('rejects what would silently never match location.hostname', () => {
		assert.deepStrictEqual(invalidSameOriginAuthHosts([
			'https://thecompendium.cards',
			'thecompendium.cards/',
			'thecompendium.cards:443',
			'localhost',
			'',
			7,
		]), ['https://thecompendium.cards', 'thecompendium.cards/', 'thecompendium.cards:443', 'localhost', '', '7']);
		assert.deepStrictEqual(invalidSameOriginAuthHosts('thecompendium.cards'), ['thecompendium.cards']);
	});
});

describe('config generation', function() {
	this.timeout(60000);

	const generate = (config) => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'same-origin-auth-'));
		for (const file of ['index.TEMPLATE.html', 'firestore.TEMPLATE.rules']) fs.copyFileSync(path.join(REPO, file), path.join(dir, file));
		fs.mkdirSync(path.join(dir, 'src'));
		fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config));
		const result = spawnSync(path.join(REPO, 'node_modules/.bin/tsx'), [path.join(REPO, 'tools/config.ts')], {
			cwd: dir,
			env: {...process.env, CARD_WEB_CONFIG_FILE: 'config.json'},
			encoding: 'utf8'
		});
		const generatedPath = path.join(dir, 'src/config.GENERATED.SECRET.ts');
		const generated = fs.existsSync(generatedPath) ? fs.readFileSync(generatedPath, 'utf8') : null;
		fs.rmSync(dir, {recursive: true, force: true});
		return {result, generated};
	};

	const baseConfig = () => JSON.parse(fs.readFileSync(path.join(REPO, 'config.SAMPLE.json'), 'utf8'));

	const exported = (generated, name) => {
		const match = generated.match(new RegExp(`export const ${name} : readonly string\\[\\] = (.*);\\n`));
		assert.ok(match, `${name} is not exported by the generated config`);
		return JSON.parse(match[1].split('\'').join('"'));
	};

	it('exports an empty list per mode when nothing is configured', () => {
		const {result, generated} = generate(baseConfig());
		assert.strictEqual(result.status, 0, result.stderr);
		assert.deepStrictEqual(exported(generated, 'FIREBASE_PROD_SAME_ORIGIN_AUTH_HOSTS'), []);
		assert.deepStrictEqual(exported(generated, 'FIREBASE_DEV_SAME_ORIGIN_AUTH_HOSTS'), []);
	});

	it('lets dev inherit base hosts like every other key', () => {
		const config = baseConfig();
		config.base.same_origin_auth_hosts = ['thecompendium.cards'];
		config.dev = {firebase: {...config.base.firebase, projectId: 'dev-proj'}};
		const {result, generated} = generate(config);
		assert.strictEqual(result.status, 0, result.stderr);
		assert.deepStrictEqual(exported(generated, 'FIREBASE_DEV_SAME_ORIGIN_AUTH_HOSTS'), ['thecompendium.cards']);
	});

	it('exports each mode its own hosts when dev overrides', () => {
		const config = baseConfig();
		config.base.same_origin_auth_hosts = ['thecompendium.cards'];
		config.dev = {...(config.dev || {}), same_origin_auth_hosts: ['dev-proj.web.app']};
		const {result, generated} = generate(config);
		assert.strictEqual(result.status, 0, result.stderr);
		assert.deepStrictEqual(exported(generated, 'FIREBASE_PROD_SAME_ORIGIN_AUTH_HOSTS'), ['thecompendium.cards']);
		assert.deepStrictEqual(exported(generated, 'FIREBASE_DEV_SAME_ORIGIN_AUTH_HOSTS'), ['dev-proj.web.app']);
	});

	it('refuses a malformed host instead of shipping a rule that never matches', () => {
		const config = baseConfig();
		config.base.same_origin_auth_hosts = ['https://thecompendium.cards'];
		const {result, generated} = generate(config);
		assert.notStrictEqual(result.status, 0);
		assert.match(result.stderr, /same_origin_auth_hosts/);
		assert.strictEqual(generated, null);
	});
});

describe('the app initializes Firebase through the rule', () => {
	//A source pin, because src/firebase.ts runs its side effects on import
	//against window and the real config: what matters is that the options
	//handed to initializeApp are the ones the rule produced, for the same mode
	//that chose the project.
	const source = fs.readFileSync(path.join(REPO, 'src/firebase.ts'), 'utf8');

	it('passes the mode-matched config and host list through firebaseOptionsForLocation', () => {
		assert.match(source, /firebaseOptionsForLocation\(\s*DEV_MODE \? FIREBASE_DEV_CONFIG : FIREBASE_PROD_CONFIG,\s*window\.location,\s*DEV_MODE \? FIREBASE_DEV_SAME_ORIGIN_AUTH_HOSTS : FIREBASE_PROD_SAME_ORIGIN_AUTH_HOSTS\s*\)/);
	});

	it('initializes the app from that result', () => {
		const baseConfigLine = source.match(/const baseConfig = ([\s\S]*?);\n/);
		assert.ok(baseConfigLine && /firebaseOptionsForLocation/.test(baseConfigLine[1]), 'baseConfig is not produced by firebaseOptionsForLocation');
		assert.match(source, /const config = emulatorTarget \? \{\.\.\.baseConfig, projectId: PERF_EMULATOR_PROJECT_ID\} : baseConfig;/);
		assert.match(source, /initializeApp\(config\)/);
	});
});
