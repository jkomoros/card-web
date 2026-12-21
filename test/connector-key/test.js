/*eslint-env node, mocha*/

//The connector key is a contract between the in-app dialog that mints it and
//the export tool that consumes it. These pin its wire format, not just that
//encode and decode agree with each other (a symmetric bug would pass that).

import assert from 'assert';

import {
	CONNECTOR_KEY_PREFIX,
	encodeConnectorKey,
	decodeConnectorKey,
} from '../../lib/shared/connector-key.js';

const PAYLOAD = {
	v: 1,
	apiKey: 'AIzaFakeKey-_123',
	projectId: 'dev-complexity-compendium',
	siteDomain: 'example.cards',
	refreshToken: 'AMf-vBx_refresh/token+with=odd chars',
	uid: 'uid123',
	email: 'mary@example.com',
};

const b64url = (text) => Buffer.from(text, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

describe('connector key', () => {

	it('encodes as cwk1. + unpadded base64url of the JSON with keys in contract order', () => {
		const key = encodeConnectorKey(PAYLOAD);
		assert.strictEqual(CONNECTOR_KEY_PREFIX, 'cwk1.');
		assert.strictEqual(key, 'cwk1.' + b64url(JSON.stringify(PAYLOAD)));
		assert.ok(!key.includes('='), 'no padding');
		assert.ok(!/[+/]/.test(key.slice(5)), 'url-safe alphabet');
	});

	it('is canonical regardless of the caller\'s key order', () => {
		const shuffled = { email: PAYLOAD.email, uid: PAYLOAD.uid, refreshToken: PAYLOAD.refreshToken, siteDomain: PAYLOAD.siteDomain, projectId: PAYLOAD.projectId, apiKey: PAYLOAD.apiKey, v: 1 };
		assert.strictEqual(encodeConnectorKey(shuffled), encodeConnectorKey(PAYLOAD));
	});

	it('round-trips, including non-ASCII', () => {
		const payload = { ...PAYLOAD, email: 'märy+🎉@example.com' };
		assert.deepStrictEqual(decodeConnectorKey(encodeConnectorKey(payload)), payload);
	});

	it('decodes a key built independently (Node Buffer, not this module)', () => {
		assert.deepStrictEqual(decodeConnectorKey('cwk1.' + b64url(JSON.stringify(PAYLOAD))), PAYLOAD);
	});

	it('accepts surrounding whitespace and padded base64url', () => {
		const padded = 'cwk1.' + Buffer.from(JSON.stringify(PAYLOAD)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
		assert.deepStrictEqual(decodeConnectorKey('  ' + padded + '\n'), PAYLOAD);
	});

	it('allows an empty email but not an empty credential', () => {
		assert.strictEqual(decodeConnectorKey(encodeConnectorKey({ ...PAYLOAD, email: '' })).email, '');
		for (const field of ['apiKey', 'projectId', 'refreshToken', 'uid']) {
			const raw = 'cwk1.' + b64url(JSON.stringify({ ...PAYLOAD, [field]: '' }));
			assert.throws(() => decodeConnectorKey(raw), new RegExp(field));
		}
	});

	const rejects = {
		'wrong prefix': 'cwk2.' + b64url(JSON.stringify(PAYLOAD)),
		'no prefix': b64url(JSON.stringify(PAYLOAD)),
		'bad base64': 'cwk1.!!!not-base64!!!',
		'impossible base64 length': 'cwk1.abcde',
		'not JSON': 'cwk1.' + b64url('hello'),
		'JSON array': 'cwk1.' + b64url('[1,2]'),
		'version 2': 'cwk1.' + b64url(JSON.stringify({ ...PAYLOAD, v: 2 })),
		'version as string': 'cwk1.' + b64url(JSON.stringify({ ...PAYLOAD, v: '1' })),
		'missing uid': 'cwk1.' + b64url(JSON.stringify({ ...PAYLOAD, uid: undefined })),
		'numeric apiKey': 'cwk1.' + b64url(JSON.stringify({ ...PAYLOAD, apiKey: 5 })),
		'invalid UTF-8': 'cwk1.' + Buffer.from([0xff, 0xfe, 0x7b]).toString('base64').replace(/=+$/, ''),
	};
	for (const [label, key] of Object.entries(rejects)) {
		it(`rejects ${label}`, () => {
			assert.throws(() => decodeConnectorKey(key), Error);
		});
	}

	it('never echoes the refresh token in an error', () => {
		const raw = 'cwk1.' + b64url(JSON.stringify({ ...PAYLOAD, v: 9 }));
		try {
			decodeConnectorKey(raw);
			assert.fail('should throw');
		} catch (err) {
			assert.ok(!err.message.includes(PAYLOAD.refreshToken));
		}
	});

	it('refuses to encode an invalid payload', () => {
		assert.throws(() => encodeConnectorKey({ ...PAYLOAD, uid: '' }), /uid/);
	});
});
