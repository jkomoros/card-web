//WHERE THE APP GETS THE CREDENTIAL IT HANDS THE EXPORT TOOL (the cwk1 wire
//format is shared/connector-key.ts; the one caller is connect-view.ts, which
//posts it to the tool on loopback — docs/export-tool-login.md). It is never
//displayed.
//
//Read from Firebase Auth at the moment it is asked for, never stored: not in
//Redux (whose state is inspectable and, in places, persisted), not on a
//component property. Every caller gets a fresh read, so nothing is handed over
//for an account that has since signed out.

import {
	encodeConnectorKey,
	ConnectorKeyPayload
} from '../shared/connector-key.js';

import {
	auth,
	firebaseAppOptions,
	DEV_MODE
} from './firebase.js';

import {
	SITE_DOMAIN
} from './config.GENERATED.SECRET.js';

//Only what buildConnectorKeyPayload reads off a firebase User, so a test can
//hand it a plain object and get the product's own validation.
export type ConnectorKeyUser = {
	uid : string,
	isAnonymous : boolean,
	email : string | null,
	refreshToken : string,
};

export type ConnectorKeyEnvironment = {
	apiKey? : string,
	projectId? : string,
	//The deployment's own domain from config, and the host the page is on.
	configuredSiteDomain : string,
	locationHost : string,
	devMode : boolean,
};

//The domain the exporter should treat as this deployment's home.
//
//SITE_DOMAIN is generated from the PROD block of the config only
//(tools/config.ts reads config.prod), so on a dev deployment it names the
//PRODUCTION site while the key's projectId names the dev project — a key
//that points at two different deployments. In dev mode the page's own host is
//the only honest answer; in prod, the configured canonical domain, falling
//back to the page's host when a deployment configures none.
export const connectorKeySiteDomain = (environment : ConnectorKeyEnvironment) : string => {
	if (environment.devMode) return environment.locationHost;
	return environment.configuredSiteDomain || environment.locationHost;
};

//Null when there is no key to give: nobody signed in, an anonymous session
//(whose account is per-device and has nothing an export could not get
//anonymously), or an app missing the options a tool needs to reach it.
export const buildConnectorKeyPayload = (user : ConnectorKeyUser | null, environment : ConnectorKeyEnvironment) : ConnectorKeyPayload | null => {
	if (!user || user.isAnonymous) return null;
	if (!user.uid || !user.refreshToken) return null;
	if (!environment.apiKey || !environment.projectId) return null;
	return {
		v: 1,
		apiKey: environment.apiKey,
		projectId: environment.projectId,
		siteDomain: connectorKeySiteDomain(environment),
		refreshToken: user.refreshToken,
		uid: user.uid,
		email: user.email || '',
	};
};

export const currentConnectorKeyEnvironment = () : ConnectorKeyEnvironment => {
	const options = firebaseAppOptions();
	return {
		apiKey: options.apiKey,
		projectId: options.projectId,
		configuredSiteDomain: SITE_DOMAIN,
		locationHost: window.location.host,
		devMode: DEV_MODE,
	};
};

//The key for whoever Firebase Auth says is signed in right now, or null.
export const currentConnectorKey = () : string | null => {
	const payload = buildConnectorKeyPayload(auth.currentUser, currentConnectorKeyEnvironment());
	return payload ? encodeConnectorKey(payload) : null;
};
