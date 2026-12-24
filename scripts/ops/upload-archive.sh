#!/bin/bash
# Replace a PMTiles archive served from a host reached by ssh (documents/operations.md). Each upload and swap needs the owner's go.
#
#   REMOTE=<ssh host> REMOTE_DIR=<directory> upload-archive.sh check  <name>                      files and free space, read only
#   ...                                       upload-archive.sh upload <file> <name> <tag>        to .<name>.pmtiles.new.<tag>, size and SHA-256 compared
#   ...                                       upload-archive.sh swap   <name> <tag> <rollback copy of what is served now> <the file uploaded>
#
# The host's own address and directory are not kept in the repository. SSH and SCP can be replaced for tests.
set -euo pipefail
: "${REMOTE:?}" "${REMOTE_DIR:?}"
SSH=${SSH:-ssh -o BatchMode=yes}
SCP=${SCP:-scp -q -o BatchMode=yes -o ServerAliveInterval=30}
size_of() { wc -c < "$1" | tr -d ' '; }
cmd=${1:?check|upload|swap}
case "$cmd" in
  check)
    name=${2:?name}
    $SSH "$REMOTE" "ls -la '$REMOTE_DIR' | grep -- '$name' || true; df -h '$REMOTE_DIR' | tail -1"
    ;;
  upload)
    file=${2:?file}; name=${3:?name}; tag=${4:?tag}
    tmp="$REMOTE_DIR/.$name.pmtiles.new.$tag"
    want=$(size_of "$file"); sum=$(shasum -a 256 "$file" | cut -d' ' -f1)
    echo "$(date '+%F %T') upload start: $want B, SHA-256 $sum"
    $SCP "$file" "$REMOTE:$tmp" || { $SSH "$REMOTE" "rm -f '$tmp'"; echo "upload failed; the partial copy is removed" >&2; exit 1; }
    echo "$(date '+%F %T') upload done"
    got=$($SSH "$REMOTE" "stat -c %s '$tmp'; sha256sum '$tmp' | cut -d' ' -f1" | tr '\n' ' ')
    [ "$got" = "$want $sum " ] || { $SSH "$REMOTE" "rm -f '$tmp'"; echo "MISMATCH on the host: $got; the copy is removed"; exit 1; }
    echo "$(date '+%F %T') the host's copy equals the local file; not yet served (swap)"
    ;;
  swap)
    name=${2:?name}; tag=${3:?tag}; rollback=${4:?rollback copy}; new=${5:?the file uploaded}
    tmp="$REMOTE_DIR/.$name.pmtiles.new.$tag"; live="$REMOTE_DIR/$name.pmtiles"
    old=$(size_of "$rollback")
    # the served file is overwritten only if a local copy of the same bytes exists and the new one is there, whole
    r=$($SSH "$REMOTE" "sha256sum '$live' | cut -d' ' -f1; sha256sum '$tmp' | cut -d' ' -f1")
    [ "$r" = "$(shasum -a 256 "$rollback" | cut -d' ' -f1)
$(shasum -a 256 "$new" | cut -d' ' -f1)" ] || { echo "refused: the rollback copy ($old B) is not what is served, or the host's new file is not $new"; exit 1; }
    # one atomic rename over the served file: removing it first left readers 404 answers, which caches keep (NOTES.md 2026-12-06)
    $SSH "$REMOTE" "set -e; mv -f '$tmp' '$live'; test ! -e '$tmp'; ls -l '$live'"
    echo "$(date '+%F %T') swapped; verify with scripts/ops/verify-served.py, then pin a new ?v="
    ;;
  *) echo "unknown command $cmd"; exit 2 ;;
esac
