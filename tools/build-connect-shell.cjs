/*eslint-env node*/

//THE EXPORT TOOL'S DOOR: build/connect.html, the URL `card-web-export login`
//opens (docs/export-tool-login.md).
//
//Why not just /connect: a browser that visited Compendium before a deploy
//runs its service worker's PREVIOUS precached app on the first visit after
//it. That worker answers every app navigation with its own index.html, whose
//entry stub (lib/src/components/card-web-app-entry.js, deliberately a stable
//name) it also serves cache-first. So the first /connect after #800 reaches
//a browser ran an app with no such route, and showed a 404 until a reload.
//It happened to the owner on DEV, and would happen to every existing user's
//first login on prod. No code inside the app can fix that: the old app is
//the one running.
//
//What the old worker DOES let through:
//  - /connect.html: its navigateFallbackDenylist passes root-level dotted
//    paths to the network (in production since #753), and Hosting serves
//    this real file;
//  - the entry stub under a URL it never precached (a query string), and
//    then the content-hashed chunk the stub imports, which a new build names
//    afresh.
//So this file is index.html with one change: the entry is loaded under a
//fresh URL. The address stays /connect.html, which the app's router treats
//as its connect page (PAGE_CONNECT_DOOR in src/actions/app.ts), so every
//reload, including a redirect sign-in coming back, returns through this door.
//An earlier version rewrote the address to /connect; the adversarial review
//showed a reload then landed on the old app's 404. It is the same app and the
//same page, not a second implementation: sign-in, the account check and the
//form POST are all connect-view's.

const fs = require('fs');
const path = require('path');

const ENTRY_TAG = '<script type="module" src="lib/src/components/card-web-app-entry.js"></script>';

const SHELL_SCRIPT = `<script type="module">
      //build/connect.html (tools/build-connect-shell.cjs). A URL no service
      //worker precached, so a browser still on a previous deploy's worker
      //runs THIS build. The stub is one import line; the chunk it imports is
      //content-hashed and caches as usual.
      import('/lib/src/components/card-web-app-entry.js?shell=' + Date.now());
    </script>`;

const connectShellFrom = (indexHtml) => {
	const count = indexHtml.split(ENTRY_TAG).length - 1;
	if (count !== 1) throw new Error(`build-connect-shell: expected exactly one app entry tag in index.html, found ${count}: ${ENTRY_TAG}`);
	return indexHtml.replace(ENTRY_TAG, SHELL_SCRIPT);
};

module.exports = {connectShellFrom, ENTRY_TAG};

if (require.main === module) {
	const dir = process.argv[2] || 'build';
	const index = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
	fs.writeFileSync(path.join(dir, 'connect.html'), connectShellFrom(index));
	console.log(`Wrote ${path.join(dir, 'connect.html')}`);
}
