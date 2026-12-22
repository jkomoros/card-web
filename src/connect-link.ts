//THE EXPORT TOOL'S BROWSER LOGIN: the link it opens, and the one place the
//page may send the user's credential (contract: docs/export-tool-login.md).
//
//    card-web-export login
//      → opens https://<site>/connect?port=<port>&state=<state>
//      → the user, signed in, presses Allow on connect-view
//      → a top-level form POST to http://127.0.0.1:<port>/callback
//        carrying `state` and `key` (or `error=access_denied` on Cancel)
//
//The credential never appears on screen, on the clipboard, or in a URL. The
//destination is not configurable: only the PORT comes from the link, and the
//host is always loopback, so a crafted link can at worst send the credential
//to another program on the user's own machine — and only after they press
//Allow on a page that names their account.

export const CONNECT_LOOPBACK_HOST = '127.0.0.1';

export const CONNECT_CALLBACK_PATH = '/callback';

//Below 1024 are privileged ports no user-run CLI binds.
const MIN_PORT = 1024;
const MAX_PORT = 65535;

//The CLI's anti-forgery nonce: 32 random bytes is 43 base64url characters.
//Checked here only for shape, so a mangled link fails with a sentence; whether
//it is the RIGHT nonce only the CLI that minted it can tell.
const STATE_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

export type ConnectLink = {
	port : number,
	state : string,
};

//pageExtra is whatever followed /connect in the URL, query included
//(actions/app.ts loadPage appends the query to it). Null for anything that is
//not exactly a well-formed link from the tool.
export const parseConnectLink = (pageExtra : string) : ConnectLink | null => {
	const queryStart = pageExtra.indexOf('?');
	if (queryStart < 0) return null;
	//Anything between /connect and the query (a trailing slash aside) means
	//this is not the tool's link.
	const path = pageExtra.slice(0, queryStart);
	if (path !== '' && path !== '/') return null;
	const params = new URLSearchParams(pageExtra.slice(queryStart + 1));
	const portText = params.get('port') || '';
	const state = params.get('state') || '';
	if (!/^[0-9]{1,5}$/.test(portText)) return null;
	const port = Number(portText);
	if (port < MIN_PORT || port > MAX_PORT) return null;
	if (!STATE_PATTERN.test(state)) return null;
	return {port, state};
};

export const connectCallbackURL = (port : number) : string => `http://${CONNECT_LOOPBACK_HOST}:${port}${CONNECT_CALLBACK_PATH}`;
