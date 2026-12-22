# card-web-export

Keeps a folder on your Mac filled with your card-web cards (by default, the
ones tagged bits-and-bobs), one markdown note per card, updated every hour.
Point Weaver at that folder and your cards show up there.

It only ever *reads*, and only cards your own card-web account is allowed to
see. (One gap: if you may see unpublished cards only because you wrote or
co-edit them, rather than by a permission, those unpublished cards are not
exported yet.)

These steps are written so that you can follow them yourself, or hand them to
an AI agent working on your Mac. Every command and the output it should print
are spelled out.

---

## Setting it up (about 5 minutes)

### 1. Make sure Node.js 20 or newer is installed

Open **Terminal** (press ⌘-Space, type `Terminal`, press Return) and run:

```bash
node --version
```

**Expected:** a line like `v20.11.1` or `v22.3.0`. The first number must be 20
or more.

If it says `command not found`, or the number is below 20, install Node first
(from <https://nodejs.org>, the "LTS" download), then close and reopen
Terminal and check again.

### 2. Make sure the Compendium owner has let you in

Sign in to <https://thecompendium.cards> once, with your Google account, and
tell the owner you have. They look up your account and give it permission to
read the cards (see "Letting someone in" below). You only need to do this
once. Without it, the export still works but sees only published cards.

### 3. Run the installer

In Terminal, run:

```bash
curl -fsSL https://raw.githubusercontent.com/jkomoros/card-web/master/tools/export/install.sh | bash
```

It will:

- say which Node it found: `Using Node v22.3.0 at /usr/local/bin/node`
- download the exporter
- say `Signing in to card-web (thecompendium.cards). Your browser will open:
  sign in there and choose Allow.`, print the address it opens (a
  `https://thecompendium.cards/connect.html?...` link), and open it in your
  browser. If no browser window appears, copy that address into your browser
  yourself. If the page says 404, or asks you to use this tab instead of another
  Compendium tab, reload it (⌘⇧R), or press **Reload** on its "Update ready"
  banner: your browser was showing an older copy of card-web.
- in the browser: sign in with your Google account if asked, then choose
  **Allow**. The page then says `Connected. You can close this tab and return
  to the terminal.` Back in Terminal it prints
  `Signed in to thecompendium.cards as you@example.com. Saved to ...`. It waits up to 15
  minutes for you (if that runs out, just run the installer again for a new
  link); choosing **Cancel** stops the install without changing
  anything.
- ask: `Folder for your notes [/Users/you/Documents/card-web-notes]:` — press
  Return to accept, or type another folder
- export your cards once, right away, and print a line like:

  ```
  2026-01-05T17:02:11.123Z card-web-export: 1241 cards (published only); full (no local cache); 1241 changed, 0 removed; reads: ...
  ```

- finish with:

  ```
  Done. Your cards are in:
    /Users/you/Documents/card-web-notes/cards
  They will update every hour while you are logged in. Log: /Users/you/Library/Logs/card-web-export.log

  Next step: in Weaver, go to Connectors → Notes folder and add this folder:
    /Users/you/Documents/card-web-notes
  ```

"published only" means your account sees published cards. If your account may
also see unpublished cards, it says "published and unpublished".

The sign-in is stored only on this Mac, readable only by you
(`~/Library/Application Support/card-web-export/key`). Nothing is shown or
copied anywhere. Don't send that file to anyone: it lets whoever has it read
the cards you can see.

### 4. Add the folder in Weaver

In Weaver, go to **Connectors → Notes folder** and add the folder the installer
printed (for example `/Users/you/Documents/card-web-notes`).

### Installing on someone's behalf (for an agent)

An agent can run every step above. The one step it cannot do is the person's
own: when the browser opens, **they** sign in and choose Allow. Tell them that
is coming before you run the installer. The folder question can be answered
up front:

```bash
CARD_WEB_OUTPUT_DIR="$HOME/Documents/card-web-notes" \
  bash -c "$(curl -fsSL https://raw.githubusercontent.com/jkomoros/card-web/master/tools/export/install.sh)"
```

The installer prints the address it opened; if the person's browser did not
come up, give them that address to open. Optional: `CARD_WEB_COLLECTION` picks
which cards to export. The default is `everything/bits-and-bobs`, the cards
tagged bits-and-bobs that the account can see. Use `everything` for every card
the account can see (needed on a card-web site that has no bits-and-bobs tag).
The installer exits non-zero, with a one-line reason, if anything is wrong.

---

## Checking that it works

1. **The notes are there.** This should print a number above zero:

   ```bash
   ls ~/Documents/card-web-notes/cards | wc -l
   ```

2. **The hourly schedule is loaded.** This should print `state = ...` and
   `last exit code = 0` (or `(never exited)` in the first second or two):

   ```bash
   launchctl print "gui/$(id -u)/com.card-web.export" | grep -E 'state =|last exit code'
   ```

3. **The latest runs succeeded.** The last lines of the log each read
   `card-web-export: N cards ...`:

   ```bash
   tail -5 ~/Library/Logs/card-web-export.log
   ```

   After the first run, a normal hourly run says `delta` and reads only a
   handful of documents. Once a month it says `full (periodic full refresh)`
   and reads everything again. That's expected.

To run an export right now instead of waiting for the hour:

```bash
launchctl kickstart "gui/$(id -u)/com.card-web.export"
```

---

## When something goes wrong

**The log says `Your card-web sign-in for card-web-export no longer works (...)`.**
The sign-in was turned off: you signed out everywhere, an admin revoked it, or
the account changed. Run the installer again: it notices, opens the browser,
and you sign in and choose Allow again. (To sign in again even when nothing is
wrong, for example as another account, add `--relogin`:
`curl -fsSL https://raw.githubusercontent.com/jkomoros/card-web/master/tools/export/install.sh | bash -s -- --relogin`.)

**`Node.js was not found` or `is too old`.** Install Node 20 or newer (step 1)
and run the installer again.

**You updated or removed Node** (or switched versions with a version manager).
The schedule runs the exact Node the installer found. Run the installer again
so it picks up the current one. Your sign-in and folder are kept.

**The log shows `Operation not permitted` writing the notes folder.**
macOS can block background programs from writing inside `Documents`. Either
run the installer again and choose a folder outside `Documents` (for example
`~/card-web-notes`), or give `node` access in **System Settings → Privacy &
Security → Files and Folders**.

**Notes disappear.** That's how the export works: when a card leaves the
collection (deleted, untagged, or unpublished if you only see published
cards), its note is deleted too. Only `*.md` files inside the `cards`
subfolder are ever deleted. Anything else you put in the folder is left alone.

---

## Uninstalling

```bash
curl -fsSL https://raw.githubusercontent.com/jkomoros/card-web/master/tools/export/install.sh | bash -s -- --uninstall
```

**Expected:** `card-web-export is uninstalled: the schedule, the exporter,
your sign-in and its cache are gone.` Your notes folder is not deleted. Remove it
yourself if you want it gone. Then also remove the folder from Weaver.

---

## For the card-web owner

### Letting someone in

The export reads only what the person's own account may read, so to give
someone the unpublished cards too:

1. Ask them to sign in to the Compendium once with their Google account and
   tell you when they have. (That creates their account; there is nothing to
   send you but "done".)
2. In the Firebase console, open the project → **Authentication** →
   **Users**, find their email, and copy the **User UID** next to it.
3. In card-web, open **/permissions**, press **+**, paste the uid, and tick
   **viewUnpublished**.

Their next export (or the installer's first one) says "published and
unpublished".

### Revoking a sign-in

An export sign-in is a Firebase refresh token for one user. To kill every one
a user has:

```bash
npx tsx tools/revoke-sessions.ts --uid <uid> --dev    # or --prod
```

This signs that user out of card-web **everywhere** (every browser and
device), and they can sign in again whenever they like. Sessions already open
keep working until their current ID token expires, within the hour. The
exporter does a fresh token exchange on every run, so its next run fails at
once with exit code 3 and the "no longer works" message. The user then signs in
again (`card-web-export login`, or re-running the installer). To keep them out,
also untick their permissions.

### Releasing a new version of the exporter

The installer downloads a pinned GitHub Release. To publish one:

```bash
git tag export-v1.1.0 && git push origin export-v1.1.0
```

The `export-release` workflow tests the export core, bundles
`card-web-export.cjs` (one file, no dependencies, Node 20+), smoke-tests it in
an empty directory, and attaches it with a `.sha256` to the release. Installs
pick it up only when `VERSION` in `install.sh` names that tag (or someone sets
`CARD_WEB_EXPORT_VERSION`).

### How it works

- `tools/export/` is the export core, shared with `tools/dump.ts`.
  - `dump.ts` reads with the admin SDK and writes the same NDJSON as always.
  - `card-web-export` reads over the Firestore REST API with the user's own ID
    token. The two paths decode into the same in-memory card and serialize
    through the same `serializeCard`, so their NDJSON is byte-identical.
- What a user can see is decided the way the rules decide it. If
  `permissions/{uid}` grants admin, edit, editCard or viewUnpublished, they
  see everything. Otherwise a one-read probe tries an unfiltered query, which
  the rules admit only if user-type permissions grant the same. Failing that,
  they see published cards only.
- Delta sync (`sync.ts`, after `docs/corpus-sync-design.md`):
  - The cache lives in the state dir.
  - The watermark is the server's read time, and each run re-reads a 5-minute
    overlap behind it.
  - Deletions arrive as tombstones for users who may read them.
  - Every run, a `count()` gate compares the server's count to the cache, and
    a full re-read happens only when the two disagree. That's also how a
    published-only reader notices an unpublish.
  - A full re-read also happens periodically, to refresh counters that don't
    bump `updated`: weekly by default (`--full-refresh-days`), monthly under
    install.sh, since markdown carries none of those fields.
  - A steady-state run costs a few document reads plus about one billed read
    per thousand cards counted.
- Sign-in (`card-web-export login [--site HOST] [--key-file F] [--no-browser]`,
  `login.ts`): the CLI listens on 127.0.0.1 at an ephemeral port and opens
  `https://<site>/connect.html?port=<port>&state=<state>` (state: 32 random bytes;
  connect.html rather than the app's /connect route, so a browser holding an
  older cached app still gets the current page).
  That page has the user sign in and choose Allow or Cancel, then does a
  top-level form POST to `http://127.0.0.1:<port>/callback` with `state` and
  either `key` (the `cwk1.` encoding of `shared/connector-key.ts`) or
  `error=access_denied`. The CLI accepts only that POST, checks the state in
  constant time and once, verifies the key with one token exchange, writes it
  to the key file (0600, atomically) and stops. A top-level navigation to a
  loopback address needs no CORS or Private Network Access headers, so none
  are sent. Default site `thecompendium.cards`; default key file the
  installer's.
- Export CLI:
  `card-web-export --key-file F --collection URL --state-dir D [--ndjson F] [--markdown D] [--full] [--full-refresh-days N]`.
  The key file holds one `cwk1.` line (what `login` writes; the loom
  card_web connector reads the same file). `CARD_WEB_KEY` in the environment
  may hold the same string instead, for CI and automated tests.
  Exit codes: 0 ok, 2 usage, 3 the sign-in is dead, 1 anything else. Build it
  locally with `npm run build:export` (it writes
  `dist-export/card-web-export.cjs`).
- Markdown is `npm run mount`'s format (`tools/export/markdown.ts`), written
  to `<folder>/cards/<id>.md`. Images are not exported, so image links in
  notes point at files that aren't there.
