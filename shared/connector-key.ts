//The connector key: the wire format of the credential that lets an export
//tool read the cards a user's own account can see, without an admin
//credential.
//
//Format: `cwk1.` + base64url(JSON.stringify(payload)), no padding, with the
//payload's keys in the order of ConnectorKeyPayload below. card-web's /connect
//page encodes it and posts it straight to the export tool on 127.0.0.1; it is
//never shown to anyone to copy (docs/export-tool-login.md). tools/export
//(card-web-export) decodes it. Both sides import this module, so it must
//stay dependency-free and run unchanged in Node 20 and the browser.
//
//The key carries a Firebase refresh token: it is a credential. Never log it.

export const CONNECTOR_KEY_PREFIX = 'cwk1.';

export type ConnectorKeyPayload = {
	v: 1,
	//The web API key of the Firebase project (public; identifies the project
	//to securetoken.googleapis.com).
	apiKey: string,
	projectId: string,
	//The site the key was minted on, e.g. `thecompendium.cards`. Sent as the
	//Referer on token exchange, for projects whose API key is
	//referrer-restricted.
	siteDomain: string,
	refreshToken: string,
	uid: string,
	email: string,
};

const STRING_FIELDS = ['apiKey', 'projectId', 'siteDomain', 'refreshToken', 'uid', 'email'] as const;

//Fields that must not be empty. email may legitimately be '' (an auth
//provider without one).
const NON_EMPTY_FIELDS : ReadonlyArray<typeof STRING_FIELDS[number]> = ['apiKey', 'projectId', 'refreshToken', 'uid'];

const utf8ToBase64Url = (text: string): string => {
	const bytes = new TextEncoder().encode(text);
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const base64UrlToUtf8 = (encoded: string): string => {
	if (!/^[A-Za-z0-9_-]*={0,2}$/.test(encoded)) throw new Error('Connector key is not valid base64url');
	let b64 = encoded.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/');
	if (b64.length % 4 === 1) throw new Error('Connector key is not valid base64url');
	while (b64.length % 4) b64 += '=';
	let binary: string;
	try {
		binary = atob(b64);
	} catch {
		throw new Error('Connector key is not valid base64url');
	}
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	try {
		return new TextDecoder('utf-8', {fatal: true}).decode(bytes);
	} catch {
		throw new Error('Connector key is not valid UTF-8');
	}
};

export const encodeConnectorKey = (payload: ConnectorKeyPayload): string => {
	//Rebuild in canonical key order so two keys for the same payload are
	//byte-identical regardless of how the caller built the object.
	const canonical : ConnectorKeyPayload = {
		v: 1,
		apiKey: payload.apiKey,
		projectId: payload.projectId,
		siteDomain: payload.siteDomain,
		refreshToken: payload.refreshToken,
		uid: payload.uid,
		email: payload.email,
	};
	validatePayload(canonical);
	return CONNECTOR_KEY_PREFIX + utf8ToBase64Url(JSON.stringify(canonical));
};

const validatePayload = (payload: unknown): ConnectorKeyPayload => {
	if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Connector key payload is not an object');
	const record = payload as Record<string, unknown>;
	if (record.v !== 1) throw new Error(`Connector key has unsupported version ${JSON.stringify(record.v)}`);
	for (const field of STRING_FIELDS) {
		if (typeof record[field] !== 'string') throw new Error(`Connector key is missing ${field}`);
	}
	for (const field of NON_EMPTY_FIELDS) {
		if (!record[field]) throw new Error(`Connector key has an empty ${field}`);
	}
	return {
		v: 1,
		apiKey: record.apiKey as string,
		projectId: record.projectId as string,
		siteDomain: record.siteDomain as string,
		refreshToken: record.refreshToken as string,
		uid: record.uid as string,
		email: record.email as string,
	};
};

//Throws an Error (never including the key's contents) on a wrong prefix, bad
//base64, bad JSON, wrong version, or a missing/non-string field. Surrounding
//whitespace (a trailing newline from a key file, a pasted space) is ignored.
export const decodeConnectorKey = (key: string): ConnectorKeyPayload => {
	if (typeof key !== 'string') throw new Error('Connector key is not a string');
	const trimmed = key.trim();
	if (!trimmed.startsWith(CONNECTOR_KEY_PREFIX)) throw new Error(`Connector key does not start with ${CONNECTOR_KEY_PREFIX}`);
	const json = base64UrlToUtf8(trimmed.slice(CONNECTOR_KEY_PREFIX.length));
	let parsed: unknown;
	try {
		parsed = JSON.parse(json);
	} catch {
		throw new Error('Connector key does not contain valid JSON');
	}
	return validatePayload(parsed);
};
