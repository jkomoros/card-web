#!/bin/bash
# Installs card-web-export on a Mac: downloads the single-file exporter,
# signs you in to card-web through your browser (you choose Allow there; the
# sign-in is stored privately on this Mac and never shown), and schedules an
# hourly export of your cards into a folder of markdown notes.
#
#   curl -fsSL https://raw.githubusercontent.com/jkomoros/card-web/master/tools/export/install.sh | bash
#
# Safe to run again (to update). It keeps the sign-in it already has; add
# --relogin to sign in again (for example as another account):
#
#   curl -fsSL https://raw.githubusercontent.com/jkomoros/card-web/master/tools/export/install.sh | bash -s -- --relogin
#
# To remove everything:
#
#   curl -fsSL https://raw.githubusercontent.com/jkomoros/card-web/master/tools/export/install.sh | bash -s -- --uninstall
#
# Needs Node 20 or newer already installed. Everything but the sign-in can be
# given up front instead of answering prompts (useful for an agent installing
# on someone's behalf; the person still chooses Allow in their browser):
#   CARD_WEB_OUTPUT_DIR     the notes folder (default ~/Documents/card-web-notes)
#   CARD_WEB_COLLECTION     which cards (default: everything/bits-and-bobs)
#   CARD_WEB_SITE           the card-web site to sign in to (default thecompendium.cards)
#   CARD_WEB_EXPORT_VERSION which release to install (default below)
#   CARD_WEB_OPEN_CMD       program to open the sign-in address with (default
#                           `open`): a program, no arguments; it gets the
#                           address as its one argument
# For automated tests only, CARD_WEB_KEY supplies a sign-in directly instead
# of the browser step.
#
# See tools/export/README.md.

set -euo pipefail

VERSION="${CARD_WEB_EXPORT_VERSION:-export-v1.1.0}"
REPO="jkomoros/card-web"
LABEL="${CARD_WEB_EXPORT_LABEL:-com.card-web.export}"
APP_DIR="${CARD_WEB_EXPORT_HOME:-$HOME/Library/Application Support/card-web-export}"
LOG_FILE="${CARD_WEB_EXPORT_LOG:-$HOME/Library/Logs/card-web-export.log}"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
SITE="${CARD_WEB_SITE:-thecompendium.cards}"
DEFAULT_OUTPUT="$HOME/Documents/card-web-notes"
MIN_NODE_MAJOR=20
# Markdown carries none of the fields that change without bumping `updated`
# (star/thread counts and the like), so the periodic full re-read is only a
# backstop here: monthly, not the CLI's weekly default.
FULL_REFRESH_DAYS=30

say() { printf '%s\n' "$*"; }
fail() { printf 'card-web-export install: %s\n' "$*" >&2; exit 1; }

# Prompts read from the terminal, not stdin: under `curl ... | bash`, stdin is
# this script.
have_tty() { [ -r /dev/tty ] && (: < /dev/tty) 2>/dev/null; }

unload_agent() {
	launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
}

UNINSTALL=0
RELOGIN=0
for arg in "$@"; do
	case "$arg" in
		--uninstall) UNINSTALL=1 ;;
		--relogin) RELOGIN=1 ;;
		*) fail "unknown option $arg (expected --relogin or --uninstall)" ;;
	esac
done

if [ "$UNINSTALL" = 1 ]; then
	unload_agent
	rm -f "$PLIST"
	rm -rf "$APP_DIR"
	rm -f "$LOG_FILE"
	say "card-web-export is uninstalled: the schedule, the exporter, your sign-in and its cache are gone."
	say "Your notes folder was left as it is; delete it yourself if you no longer want it."
	exit 0
fi

[ "$(uname -s)" = "Darwin" ] || fail "this installer is for macOS."

# --- Node ---

NODE_BIN="$(command -v node || true)"
[ -n "$NODE_BIN" ] || fail "Node.js was not found. Install Node 20 or newer first (https://nodejs.org), then run this again."
# launchd runs with a minimal PATH, so the schedule uses this exact path.
NODE_BIN="$(cd "$(dirname "$NODE_BIN")" && pwd -P)/$(basename "$NODE_BIN")"
NODE_MAJOR="$("$NODE_BIN" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
[ "$NODE_MAJOR" -ge "$MIN_NODE_MAJOR" ] 2>/dev/null || fail "Node.js $("$NODE_BIN" --version 2>/dev/null) is too old. Install Node 20 or newer first (https://nodejs.org), then run this again."

say "Using Node $("$NODE_BIN" --version) at $NODE_BIN"

mkdir -p "$APP_DIR"
chmod 700 "$APP_DIR"

# --- The exporter ---

JS="$APP_DIR/card-web-export.cjs"
if [ -n "${CARD_WEB_EXPORT_JS:-}" ]; then
	# A locally built bundle (for testing an unreleased build).
	cp "$CARD_WEB_EXPORT_JS" "$JS.download"
else
	BASE="https://github.com/$REPO/releases/download/$VERSION"
	say "Downloading card-web-export $VERSION..."
	curl -fsSL "$BASE/card-web-export.cjs" -o "$JS.download" || fail "could not download $BASE/card-web-export.cjs"
	curl -fsSL "$BASE/card-web-export.cjs.sha256" -o "$JS.sha256" || fail "could not download the checksum"
	EXPECTED="$(awk '{print $1}' "$JS.sha256")"
	ACTUAL="$(shasum -a 256 "$JS.download" | awk '{print $1}')"
	rm -f "$JS.sha256"
	[ -n "$EXPECTED" ] && [ "$EXPECTED" = "$ACTUAL" ] || { rm -f "$JS.download"; fail "the download is corrupt (checksum mismatch); try again."; }
fi
mv "$JS.download" "$JS"
"$NODE_BIN" "$JS" --help > /dev/null || fail "the downloaded exporter does not run on this Node."

# --- The sign-in ---

KEY_FILE="$APP_DIR/key"
LOGGED_IN=0
# Signs in through the browser: the exporter prints the address it opens,
# then waits (up to 15 minutes) for Allow. stdin is /dev/null so nothing it
# runs can read this script from a `curl | bash` pipe.
login() {
	say ""
	say "Signing in to card-web ($SITE). Your browser will open: sign in there and choose Allow."
	"$NODE_BIN" "$JS" login --site "$SITE" --key-file "$KEY_FILE" < /dev/null || fail "not signed in, so nothing was set up. Run this again to retry."
	LOGGED_IN=1
	# A new sign-in may be another account: start the cache afresh.
	rm -rf "$APP_DIR/state"
}
if [ -n "${CARD_WEB_KEY:-}" ]; then
	# Automated tests supply a sign-in directly.
	KEY="$(printf '%s' "$CARD_WEB_KEY" | tr -d '[:space:]')"
	case "$KEY" in
		cwk1.*) ;;
		*) fail "CARD_WEB_KEY does not look like a card-web sign-in (it should start with cwk1.)." ;;
	esac
	( umask 077; printf '%s\n' "$KEY" > "$KEY_FILE.new" )
	mv "$KEY_FILE.new" "$KEY_FILE"
	chmod 600 "$KEY_FILE"
	rm -rf "$APP_DIR/state"
	LOGGED_IN=1
elif [ "$RELOGIN" = 1 ] || ! grep -q '^cwk1\.' "$KEY_FILE" 2>/dev/null; then
	login
else
	say "Keeping the sign-in already installed (run with --relogin to sign in again)."
fi

# --- The notes folder ---

CONFIG="$APP_DIR/config"
SAVED_OUTPUT=""
SAVED_COLLECTION=""
if [ -f "$CONFIG" ]; then
	SAVED_OUTPUT="$(sed -n 's/^output=//p' "$CONFIG")"
	SAVED_COLLECTION="$(sed -n 's/^collection=//p' "$CONFIG")"
fi
OUTPUT="${CARD_WEB_OUTPUT_DIR:-}"
if [ -z "$OUTPUT" ]; then
	SUGGESTED="${SAVED_OUTPUT:-$DEFAULT_OUTPUT}"
	if have_tty; then
		say ""
		printf 'Folder for your notes [%s]: ' "$SUGGESTED" > /dev/tty
		IFS= read -r OUTPUT < /dev/tty || true
	fi
	OUTPUT="${OUTPUT:-$SUGGESTED}"
fi
case "$OUTPUT" in
	"~") OUTPUT="$HOME" ;;
	"~/"*) OUTPUT="$HOME/${OUTPUT#"~/"}" ;;
esac
mkdir -p "$OUTPUT"
OUTPUT="$(cd "$OUTPUT" && pwd -P)"
COLLECTION="${CARD_WEB_COLLECTION:-${SAVED_COLLECTION:-everything/bits-and-bobs}}"
printf 'output=%s\ncollection=%s\n' "$OUTPUT" "$COLLECTION" > "$CONFIG"

# --- First run, in the foreground, so problems show up now ---

mkdir -p "$(dirname "$LOG_FILE")"
say ""
say "Exporting your cards (collection: $COLLECTION) now. The very first export reads everything, so it can take a minute..."
export_now() {
	set +e
	"$NODE_BIN" "$JS" --key-file "$KEY_FILE" --collection "$COLLECTION" --state-dir "$APP_DIR/state" --markdown "$OUTPUT" --full-refresh-days "$FULL_REFRESH_DAYS" < /dev/null 2>&1 | tee -a "$LOG_FILE"
	STATUS="${PIPESTATUS[0]}"
	set -e
}
export_now
if [ "$STATUS" = "3" ] && [ "$LOGGED_IN" = 0 ]; then
	# The kept sign-in has expired or was revoked: sign in again and retry.
	say ""
	say "The sign-in this Mac had no longer works."
	login
	export_now
fi
if [ "$STATUS" = "3" ]; then
	fail "card-web refused the sign-in. Run this again with --relogin to sign in again."
elif [ "$STATUS" != "0" ]; then
	fail "the export failed (see above, and $LOG_FILE). Nothing was scheduled. If it says the collection's filter is unsupported, set CARD_WEB_COLLECTION (e.g. CARD_WEB_COLLECTION=everything) and run this again."
fi
if [ -z "$(ls -A "$OUTPUT/cards" 2>/dev/null)" ]; then
	say ""
	say "Note: no cards were exported. This account sees no cards in the collection $COLLECTION."
	say "If that is unexpected, run this again with CARD_WEB_COLLECTION set (e.g. CARD_WEB_COLLECTION=everything)."
fi

# --- The hourly schedule ---

xml_escape() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }

mkdir -p "$(dirname "$PLIST")"
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>$(xml_escape "$LABEL")</string>
	<key>ProgramArguments</key>
	<array>
		<string>$(xml_escape "$NODE_BIN")</string>
		<string>$(xml_escape "$JS")</string>
		<string>--key-file</string>
		<string>$(xml_escape "$KEY_FILE")</string>
		<string>--collection</string>
		<string>$(xml_escape "$COLLECTION")</string>
		<string>--state-dir</string>
		<string>$(xml_escape "$APP_DIR/state")</string>
		<string>--markdown</string>
		<string>$(xml_escape "$OUTPUT")</string>
		<string>--full-refresh-days</string>
		<string>$FULL_REFRESH_DAYS</string>
	</array>
	<key>StartInterval</key>
	<integer>3600</integer>
	<key>RunAtLoad</key>
	<true/>
	<key>StandardOutPath</key>
	<string>$(xml_escape "$LOG_FILE")</string>
	<key>StandardErrorPath</key>
	<string>$(xml_escape "$LOG_FILE")</string>
</dict>
</plist>
EOF
plutil -lint "$PLIST" > /dev/null || fail "wrote an invalid schedule file at $PLIST"

unload_agent
launchctl bootstrap "gui/$(id -u)" "$PLIST" || fail "could not schedule the hourly export (launchctl bootstrap failed)."

say ""
say "Done. Your cards are in:"
say "  $OUTPUT/cards"
say "They will update every hour while you are logged in. Log: $LOG_FILE"
say ""
say "Next step: in Weaver, go to Connectors → Notes folder and add this folder:"
say "  $OUTPUT"
