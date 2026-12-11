#!/bin/sh
# Copy the voice agent (built in ~/Projects/aarogya-voice by another session) into voice-agent/.
# The source repo is read-only for us: this only reads it. Re-run whenever the voice agent changes.
set -e
SRC="${VOICE_SRC:-$HOME/Projects/aarogya-voice}"
DST="$(cd "$(dirname "$0")/.." && pwd)/voice-agent"
mkdir -p "$DST/data/users" "$DST/data/sessions"
for d in server prompt kb; do rsync -a --delete "$SRC/$d/" "$DST/$d/"; done
rsync -a --delete "$SRC/kb/build/" "$DST/kb/build/"
cp "$SRC/web/worklets.js" "$(dirname "$DST")/web/src/voice/worklets.js"
touch "$DST/data/users/.keep" "$DST/data/sessions/.keep"
echo "synced $(date -u +%FT%TZ) from $SRC" > "$DST/SYNCED.txt"
cat "$DST/SYNCED.txt"
