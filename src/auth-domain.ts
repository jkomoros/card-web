//Which origin the Firebase Auth helper (/__/auth/handler and /__/auth/iframe)
//is loaded from (#790).
//
//The SDK bootstraps sign-in through an iframe and, for the redirect flow,
//a full-page trip through `https://<authDomain>/__/auth/handler`. When that
//origin is not the page's own, Chrome 115+, Safari 16.1+ and Firefox
//partition the helper's storage away from the page: the pending-redirect
//state is invisible on return, getRedirectResult() resolves null, and the
//user silently stays anonymous behind a sign-in button that looks dead.
//Prod is exactly that shape — the app is served from thecompendium.cards,
//authDomain is complexity-compendium.firebaseapp.com.
//
//Firebase's fix for an app on Firebase Hosting ("Option 1" of
//https://firebase.google.com/docs/auth/web/redirect-best-practices) is to make
//authDomain the domain that serves the app. Hosting already serves the
//reserved /__/auth/* helpers on every domain of the site, custom domains
//included, ahead of firebase.json's `**` rewrite (verified by GET against
//thecompendium.cards/__/auth/handler), so no hosting change is needed.
//
//WHY A LIST OF HOSTS, AND NOT "always use location.host": authDomain is used by
//the POPUP flow too. A host whose `https://<host>/__/auth/handler` is not in
//the OAuth client's authorized redirect URIs fails EVERY Google sign-in with
//redirect_uri_mismatch, popup included. Only the owner can register that URI
//(Google Cloud console), so a host takes its own origin only once config
//names it — deploying this code changes nothing until then, and the console
//step can never be skipped by an unrelated release. Hosts NOT listed
//(localhost, the emulator, an unregistered web.app) keep the configured
//authDomain exactly as before.
//
//WHY THE HOSTNAME, NOT THE HOST: the list is matched against
//location.hostname (no port), but the returned authDomain is location.host,
//so a listed host served on a non-default port still points at itself.

import {
	FirebaseOptions
} from 'firebase/app';

export type PageLocation = {
	hostname : string;
	host : string;
};

export const firebaseOptionsForLocation = (options : FirebaseOptions, location : PageLocation | null | undefined, sameOriginAuthHosts : readonly string[]) : FirebaseOptions => {
	if (!location || !location.hostname) return options;
	const hostname = location.hostname.toLowerCase();
	if (!sameOriginAuthHosts.some(host => host.toLowerCase() === hostname)) return options;
	if (options.authDomain === location.host) return options;
	return {...options, authDomain: location.host};
};

//A config entry must be a bare hostname: it is compared to location.hostname,
//and a scheme, path or port would make it silently never match — which looks,
//from the outside, exactly like the fix not being deployed.
export const SAME_ORIGIN_AUTH_HOST_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

export const invalidSameOriginAuthHosts = (hosts : unknown) : string[] => {
	if (hosts === undefined) return [];
	if (!Array.isArray(hosts)) return [String(hosts)];
	return hosts.filter(host => typeof host !== 'string' || !SAME_ORIGIN_AUTH_HOST_PATTERN.test(host)).map(host => String(host));
};
