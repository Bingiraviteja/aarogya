#!/bin/sh
# Copy the voice backend (~/Projects/aarogya-voice) into voice-agent/. Re-run whenever it changes, then redeploy.
# Copied: server (session, memory, records, doctor's side, listening, interpreter), prompt, kb (clinical guides and
# the medicine-name list), plugins (nearby), and the two browser audio files the Talk screen loads.
# NOT copied: data. People's memory and records live in $DATA_DIR/voice (the app server tells the voice code through
# AAROGYA_VOICE_DATA), so a sync never touches them.
set -e
SRC="${VOICE_SRC:-$HOME/Projects/aarogya-voice}"
APP="$(cd "$(dirname "$0")/.." && pwd)"
DST="$APP/voice-agent"
mkdir -p "$DST"
for d in server prompt kb plugins; do mkdir -p "$DST/$d"; rsync -a --delete "$SRC/$d/" "$DST/$d/"; done
cp "$SRC/web/worklets.js" "$APP/web/public/audio-worklets.js"
cp "$SRC/web/mic-cleaner.js" "$APP/web/public/mic-cleaner.js"
rm -f "$APP/web/src/voice/worklets.js"
echo "synced $(date -u +%FT%TZ) from $(echo "$SRC" | sed "s|^$HOME|~|") ($(cd "$SRC" && git rev-parse --short HEAD 2>/dev/null || echo 'no git')$(cd "$SRC" && git diff --quiet 2>/dev/null || echo ', with uncommitted changes'))" > "$DST/SYNCED.txt"
cat "$DST/SYNCED.txt"
