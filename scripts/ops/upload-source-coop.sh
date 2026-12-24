#!/bin/bash
# Upload one file to Source Cooperative as a new object (documents/operations.md). Each upload needs the owner's go.
#
#   STATE=<directory of its own> upload-source-coop.sh <file> <key>          the bucket is BUCKET (default smartmaps)
#
# Refuses a key that holds an object: published files are not overwritten. Multipart in 64 MiB parts, three at a time; run the same command
# again to resume. Credentials are the profile's (AWS_PROFILE, default source-coop: `source-coop login`); when they expire it waits.
set -uo pipefail
FILE=${1:?file}; KEY=${2:?key}; : "${STATE:?a directory for the upload state}"
BUCKET=${BUCKET:-smartmaps}; PART=${PART:-$((64 * 1024 * 1024))}; LOGIN_WAIT=${LOGIN_WAIT:-60}
export AWS_PROFILE=${AWS_PROFILE:-source-coop} AWS_MAX_ATTEMPTS=${AWS_MAX_ATTEMPTS:-3}
[ -f "$FILE" ] || { echo "no file $FILE" >&2; exit 2; }
mkdir -p "$STATE" || exit 2
SIZE=$(wc -c < "$FILE" | tr -d ' '); N=$(((SIZE + PART - 1) / PART))
log() { echo "$(date '+%F %T') $*" | tee -a "$STATE/upload.log"; }
awsx() { local i; for i in 1 2 3 4 5 6 7 8; do aws "$@" && return 0; sleep $((i * 10)); done; return 1; }
waitcreds() { until source-coop creds > /dev/null 2>&1; do log "credentials expired: waiting for source-coop login"; sleep "$LOGIN_WAIT"; done; }
waitcreds
# Only a clear "not found" lets the upload start: any other answer (no access, a network error) stops it.
if head=$(aws s3api head-object --bucket "$BUCKET" --key "$KEY" 2>&1); then log "refused: s3://$BUCKET/$KEY exists; choose a new key"; exit 1; fi
case "$head" in *"(404)"* | *"Not Found"* | *NoSuchKey*) ;; *) log "cannot tell whether s3://$BUCKET/$KEY exists: $head"; exit 1 ;; esac
what="$BUCKET $KEY $SIZE $PART $(ls -lT "$FILE" 2>/dev/null | awk '{print $6, $7, $8, $9}' || true)"
if [ -s "$STATE/upload-id" ]; then
  [ "$(cat "$STATE/what")" = "$what" ] || { log "refused: $STATE holds the state of another file or key"; exit 1; }
else
  : > "$STATE/parts.done"; echo "$what" > "$STATE/what"
  awsx s3api create-multipart-upload --bucket "$BUCKET" --key "$KEY" --query UploadId --output text > "$STATE/upload-id" || { rm -f "$STATE/upload-id"; exit 1; }
fi
ID=$(cat "$STATE/upload-id"); log "upload id $ID, $N parts of $PART B, $SIZE B"
one() {
  local n=$1 tmp="$STATE/part-$1" i etag
  dd if="$FILE" of="$tmp" bs="$PART" skip=$((n - 1)) count=1 2> /dev/null
  for i in 1 2 3 4 5 6 7 8 9 10; do
    waitcreds
    etag=$(aws s3api upload-part --bucket "$BUCKET" --key "$KEY" --upload-id "$ID" --part-number "$n" --body "$tmp" --query ETag --output text 2>> "$STATE/upload.err") && [ -n "$etag" ] && { rm -f "$tmp"; echo "$n $etag" >> "$STATE/parts.done"; return 0; }
    log "part $n attempt $i failed"; sleep $((i * 15))
  done
  rm -f "$tmp"; log "part $n gave up"; return 1
}
export -f one log waitcreds
export STATE FILE BUCKET KEY PART ID LOGIN_WAIT
seq 1 "$N" | grep -vxFf <(awk '{print $1}' "$STATE/parts.done") | xargs -P 3 -I{} bash -c 'one {}'
have=$(awk '{print $1}' "$STATE/parts.done" | sort -u | wc -l | tr -d ' ')
log "parts done: $have of $N"
[ "$have" = "$N" ] || exit 1
python3 -I -c '
import json, sys
parts = dict(line.split() for line in open(sys.argv[1]))
json.dump({"Parts": [{"PartNumber": int(n), "ETag": parts[n]} for n in sorted(parts, key=int)]}, open(sys.argv[2], "w"))' "$STATE/parts.done" "$STATE/parts.json" || exit 1
awsx s3api complete-multipart-upload --bucket "$BUCKET" --key "$KEY" --upload-id "$ID" --multipart-upload "file://$STATE/parts.json" && log "completed" || { log "complete failed"; exit 1; }
