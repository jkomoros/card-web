# Export tool browser login: contract v1

How `card-web-export` (in `tools/export`) gets a credential for the person
using it, with nothing ever shown, copied or pasted. The web half is
`src/components/connect-view.ts` and `src/connect-link.ts`. The CLI half
lives in `tools/export`.

## Why this shape

The tool reads cards **as the person**, under the same Firestore rules as the
web app: with viewUnpublished, everything they can see; without it, published
cards only. Granting someone more is unchanged: they sign in to the app once,
an admin finds their uid in the Firebase console, and grants it on
`/permissions`.

An earlier design showed a copyable "connector key". The owner rejected it,
because a credential that people handle ends up in chats, screenshots,
clipboard managers and git repositories. In this flow the credential goes
straight from the browser to the tool on the same machine.

## The flow

1. **The CLI** binds an HTTP server on `127.0.0.1` on an ephemeral port. It
   makes `state` = 32 random bytes, base64url (43 characters), then opens and
   prints:

   ```
   https://<site>/connect.html?port=<port>&state=<state>
   ```

   `/connect.html` is the door. The app's router treats it as the connect
   page and leaves the address alone, so a reload comes back through it (see
   "Other tabs and cached copies of the app"). `/connect` itself also works,
   in any browser already running a build that has it.

   The default `<site>` is the deployment's own domain. It is `http://` for
   `localhost`. The URL holds no secret.

2. **The page** (`/connect`) accepts the link only if all of these hold:
   - `port` is an integer from 1024 to 65535;
   - `state` matches `^[A-Za-z0-9_-]{32,128}$`;
   - nothing else is in the path.

   Otherwise it says the link isn't working and offers nothing. It also
   refuses to work inside a frame (clickjacking).

   The person must be signed in with a non-anonymous account; the page offers
   Sign in if not. It then names the account (its email), says which cards the
   tool will be able to export, shows the credential warning, and offers
   **Cancel** and **Allow**.

3. **Allow** reads the credential from Firebase Auth at the click. If Auth's
   account is not the one the page named, it refuses. Otherwise it submits a
   hidden form by top-level navigation:

   ```
   POST http://127.0.0.1:<port>/callback
   Content-Type: application/x-www-form-urlencoded

   state=<state>&key=<cwk1 key>
   ```

   **Cancel** posts `state=<state>&error=access_denied` instead.

   `key` is the `cwk1.` encoding from `shared/connector-key.ts`, now purely a
   wire format between the page and the CLI. Two other designs were rejected:
   - **A `fetch()`:** Chrome's Local Network Access gates subresource
     requests from a public site to loopback.
   - **A GET:** it would put the refresh token in browser history.

   The destination host is fixed at `127.0.0.1`. Only the port comes from the
   link.

4. **The CLI** accepts only `POST /callback`:
   - It compares `state` in constant time, and accepts it only once.
   - It decodes `key` with `decodeConnectorKey`.
   - It stores the credential privately: the macOS Keychain, or a file with
     mode 0600.
   - On success it answers `303 See Other` to a GET page on the same server
     that says "Connected. You can close this tab and return to the
     terminal." This is Post/Redirect/GET: it drops the POST body, which holds
     the credential, from the tab's history entry, so a reload or Back cannot
     send it again.
   - On `error`, or on a wrong `state`, it answers with a sentence saying so.
     A wrong `state` gets `400`.
   - It then shuts the server down, and also gives up after 15 minutes (long
     enough for someone who must find the tab and sign in; the state is
     single-use, so the window adds little risk).

   Before answering, the CLI verifies the key with one token exchange.
   So "Connected" means the key works and has been saved; a key that fails
   verification gets `400` with the reason.

   Other requests:
   - a non-POST gets `405`;
   - a body that isn't a form gets `415`;
   - a body over 64 KB gets `413`;
   - any other path gets `404`;
   - a `Host` header other than exactly `127.0.0.1:<port>` gets `400`.

   The key is never logged.

   The listener sees `Origin: null` and no `Referer`. That is how a top-level
   form POST from https to loopback arrives in Chromium. So `state` is the only
   CSRF defence: the CLI must not rely on `Origin`.

   One case the page cannot cover: if nothing is listening on the port (the
   tool was closed), the tab shows a connection error, and its history entry
   still holds the POST body. A reload would send it to whatever has bound the
   port since. Only code already running on the user's own machine can do that.

## Other tabs and cached copies of the app

- **Compendium already open in another tab.** This is the usual case, and
  it makes the /connect tab a non-owner of the corpus. The ownership gate's
  "open in another tab" overlay is skipped on /connect: the page needs only
  the Auth credential, and that overlay's "Use this tab" would take the
  corpus away from the tab that has the saves. The tab stays fenced and
  network-inert underneath. A non-owner tab holds no permissions, so the page
  does not tailor its scope sentence to them.
- **A browser whose service worker still has an app from before /connect
  existed.** This is every existing user's first login after the deploy, so
  the CLI opens `/connect.html`, not `/connect`:
  - That worker answers every app navigation, `/connect` included, with its
    own precached app, which shows a 404. Its entry stub has a stable name
    and is served cache-first too. It happened to the owner on DEV.
  - Its `navigateFallbackDenylist` passes root-level dotted paths to the
    network (in production since #753). So `/connect.html` reaches Hosting,
    which serves `build/connect.html` (`tools/build-connect-shell.cjs`).
  - That file is `index.html` with one change: it loads the entry stub under
    a URL no worker precached (a `?shell=` query), so the stub's
    content-hashed chunk comes from this build.
  - Hosting serves it `no-cache`.
  - The address stays `/connect.html` (the router maps it to the connect
    page). A reload therefore comes back through the door, which matters for
    a redirect sign-in returning, or F5. Under the old worker, rewriting the
    address to `/connect` had brought the 404 back on any reload.
  - Checked on DEV with a real Chromium profile holding the previous build's
    worker, which stayed in control with the new one waiting:
    `/connect.html` showed the Connect page on the first visit, with no
    reload.

## What it does not change

The credential is a long-lived Firebase refresh token, the same as before.
Signing out in the browser does not revoke it. Revocation means an admin
disables the user in the Firebase console, or calls the Admin SDK's
`revokeRefreshTokens`. card-web has no in-app control for this yet.
