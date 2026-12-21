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

### 2. Get your connector key from card-web

1. Open card-web in your browser and sign in.
2. Choose **Connect an export tool**.
3. Copy the key it shows. It is one long line starting with `cwk1.`

Treat the key like a password: anyone who has it can read the cards you can
see. Don't email it or paste it anywhere except the installer.

### 3. Run the installer

In Terminal, run:

```bash
curl -fsSL https://raw.githubusercontent.com/jkomoros/card-web/master/tools/export/install.sh | bash
```

It will:

- say which Node it found: `Using Node v22.3.0 at /usr/local/bin/node`
- download the exporter
- ask: `Key:` — paste the key and press Return. **Nothing appears as you
  paste.** That is on purpose.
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

### 4. Add the folder in Weaver

In Weaver, go to **Connectors → Notes folder** and add the folder the installer
printed (for example `/Users/you/Documents/card-web-notes`).

### Installing without prompts (for an agent)

Everything the installer asks can be given up front. This is the same install,
with nothing typed interactively:

```bash
CARD_WEB_KEY='cwk1.…the whole key…' \
CARD_WEB_OUTPUT_DIR="$HOME/Documents/card-web-notes" \
  bash -c "$(curl -fsSL https://raw.githubusercontent.com/jkomoros/card-web/master/tools/export/install.sh)"
```

Optional: `CARD_WEB_COLLECTION` picks which cards to export. The default is
`everything/bits-and-bobs`, the cards tagged bits-and-bobs that the account
can see. Use `everything` for every card the account can see (needed on a
card-web site that has no bits-and-bobs tag). The installer
exits non-zero, with a one-line reason, if anything is wrong.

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

**The log says `Your card-web connector key no longer works (...)`.**
The key was turned off: you signed out everywhere, an admin revoked it, or the
account changed. Make a new key in card-web (**Connect an export tool**) and
run the installer again. It will offer to replace the key.

**`Node.js was not found` or `is too old`.** Install Node 20 or newer (step 1)
and run the installer again.

**You updated or removed Node** (or switched versions with a version manager).
The schedule runs the exact Node the installer found. Run the installer again
so it picks up the current one. Your key and folder are kept.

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
your key and its cache are gone.` Your notes folder is not deleted. Remove it
yourself if you want it gone. Then also remove the folder from Weaver.

---

## For the card-web owner

### Revoking a key

A connector key is a Firebase refresh token for one user. To kill every key a
user has minted:

```bash
npx tsx tools/revoke-sessions.ts --uid <uid> --dev    # or --prod
```

This signs that user out of card-web **everywhere** (every browser and
device), and they can sign in again whenever they like. Sessions already open
keep working until their current ID token expires, within the hour. The
exporter does a fresh token exchange on every run, so its next run fails at
once with exit code 3 and the "no longer works" message. The user then needs a
new key.

### Releasing a new version of the exporter

The installer downloads a pinned GitHub Release. To publish one:

```bash
git tag export-v1.0.0 && git push origin export-v1.0.0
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
- CLI:
  `card-web-export --key-file F --collection URL --state-dir D [--ndjson F] [--markdown D] [--full] [--full-refresh-days N]`.
  Exit codes: 0 ok, 2 usage, 3 the key is dead, 1 anything else. Build it
  locally with `npm run build:export` (it writes
  `dist-export/card-web-export.cjs`).
- Markdown is `npm run mount`'s format (`tools/export/markdown.ts`), written
  to `<folder>/cards/<id>.md`. Images are not exported, so image links in
  notes point at files that aren't there.
