//Turns a connector key's refresh token into a short-lived Firebase ID token.
//
//Every run exchanges afresh (an ID token is never cached across runs), so a
//key the user or an admin revoked stops working on the very next run instead
//of up to an hour later.

import {
	FetchLike,
	RetryPolicy,
	fetchText,
} from './firestore-rest.js';

//Exit code for "the sign-in is dead; the user must sign in again". Distinct from
//every other failure so a scheduler (or an agent) can tell "fix your key"
//from "something broke".
export const EXIT_KEY_DEAD = 3;

//securetoken.googleapis.com error messages that mean the refresh token can
//never work again. Matched by prefix: the service sometimes appends detail
//("TOKEN_EXPIRED : ...").
export const DEAD_KEY_REASONS = ['TOKEN_EXPIRED', 'USER_DISABLED', 'USER_NOT_FOUND', 'INVALID_REFRESH_TOKEN'] as const;

export const keyDeadMessage = (reason: string): string =>
	`Your card-web sign-in for card-web-export no longer works (${reason}). Run \`card-web-export login\` (or re-run the installer) to sign in again.`;

export class KeyDeadError extends Error {
	readonly reason: string;
	constructor(reason: string) {
		super(keyDeadMessage(reason));
		this.name = 'KeyDeadError';
		this.reason = reason;
	}
}

export class TokenExchangeError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'TokenExchangeError';
	}
}

//The dead-key reason an error message names, or '' if it names none.
export const deadKeyReason = (message: string): string => {
	const trimmed = (message || '').trim();
	for (const reason of DEAD_KEY_REASONS) {
		if (trimmed.startsWith(reason)) return reason;
	}
	return '';
};

export interface TokenExchangeResult {
	idToken: string;
	//securetoken may rotate the refresh token: persist whatever comes back.
	refreshToken: string;
	uid: string;
	expiresInSeconds: number;
}

export interface TokenExchangeOptions {
	apiKey: string;
	refreshToken: string;
	siteDomain?: string;
	fetch?: FetchLike;
	//Default: https://securetoken.googleapis.com. The Auth emulator serves
	//the same path under http://host/securetoken.googleapis.com.
	endpoint?: string;
	retryPolicy?: RetryPolicy;
}

export const exchangeRefreshToken = async (options: TokenExchangeOptions): Promise<TokenExchangeResult> => {
	const fetchImpl = options.fetch || (fetch as unknown as FetchLike);
	const endpoint = options.endpoint || 'https://securetoken.googleapis.com';
	const headers: Record<string, string> = {
		'Content-Type': 'application/x-www-form-urlencoded',
	};
	//Harmless when the API key is unrestricted; required if it is
	//HTTP-referrer-restricted to the site that minted the key.
	if (options.siteDomain) headers['Referer'] = `https://${options.siteDomain}/`;
	const body = `grant_type=refresh_token&refresh_token=${encodeURIComponent(options.refreshToken)}`;
	let response;
	try {
		response = await fetchText(fetchImpl, `${endpoint}/v1/token?key=${encodeURIComponent(options.apiKey)}`, { method: 'POST', headers, body }, options.retryPolicy);
	} catch (err) {
		throw new TokenExchangeError(`Could not reach the sign-in service: ${(err as Error).message}`);
	}
	const text = response.text;
	let parsed: Record<string, unknown> = {};
	try {
		parsed = JSON.parse(text);
	} catch {
		//Fall through with the raw text below.
	}
	if (!response.ok) {
		const error = parsed.error as { message?: string } | undefined;
		const message = error?.message || text;
		const reason = deadKeyReason(message);
		if (reason) throw new KeyDeadError(reason);
		//Never echo the request (it holds the refresh token); the response
		//message is safe.
		throw new TokenExchangeError(`Sign-in service refused the key (${response.status}): ${message}`);
	}
	const idToken = parsed.id_token;
	const refreshToken = parsed.refresh_token;
	const uid = parsed.user_id;
	if (typeof idToken !== 'string' || typeof uid !== 'string') throw new TokenExchangeError('Sign-in service returned no ID token');
	return {
		idToken,
		refreshToken: typeof refreshToken === 'string' && refreshToken ? refreshToken : options.refreshToken,
		uid,
		expiresInSeconds: Number(parsed.expires_in) || 3600,
	};
};
