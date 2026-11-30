#!/usr/bin/env bash
# Roll GitHub Pages back to a previous deploy tag. The gh-pages branch moves forward with a new
# commit whose tree equals the old release, so history is preserved and the rollback is itself reversible.
#
#   scripts/rollback.sh                 # list deploy tags
#   scripts/rollback.sh deploy-1.0.0-abc1234
set -euo pipefail
cd "$(dirname "$0")/.."
git fetch origin gh-pages --tags >/dev/null
if [ $# -eq 0 ]; then git tag -l 'deploy-*' --sort=-creatordate; exit 0; fi
TARGET="$1"
git rev-parse --verify -q "${TARGET}^{commit}" >/dev/null || { echo "Unknown tag ${TARGET}" >&2; exit 1; }
WT=$(mktemp -d)
trap 'git worktree remove --force "$WT" >/dev/null 2>&1 || true' EXIT
git worktree add -B gh-pages "$WT" origin/gh-pages
git -C "$WT" read-tree -u --reset "${TARGET}^{tree}"
git -C "$WT" commit -qm "Rollback to ${TARGET}"
git push origin gh-pages
echo "gh-pages now serves the tree of ${TARGET}. Pages republishes within ~1 minute."
