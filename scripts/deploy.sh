#!/usr/bin/env bash
# Build and publish dist/ to the gh-pages branch (GitHub Pages serves that branch).
# Every deploy is one commit on gh-pages plus an immutable tag `deploy-<version>-<sha>`,
# so any previous release can be restored with scripts/rollback.sh.
#
#   REPO_URL=https://github.com/<owner>/<repo> scripts/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

: "${REPO_URL:?set REPO_URL to the public repository URL}"
VERSION=$(node -p "require('./package.json').version")
SRC_SHA=$(git rev-parse --short HEAD)
TAG="deploy-${VERSION}-${SRC_SHA}"

if [ -n "$(git status --porcelain -- src index.html public package.json)" ]; then
  echo "Refusing to deploy: uncommitted changes in source." >&2; exit 1
fi

npm run typecheck
npm test
REPO_URL="$REPO_URL" npx vite build
touch dist/.nojekyll

WT=$(mktemp -d)
trap 'git worktree remove --force "$WT" >/dev/null 2>&1 || true' EXIT
git fetch origin gh-pages >/dev/null 2>&1 || true
if git rev-parse --verify -q origin/gh-pages >/dev/null; then
  git worktree add -B gh-pages "$WT" origin/gh-pages
else
  git worktree add --detach "$WT"
  git -C "$WT" checkout --orphan gh-pages
fi
git -C "$WT" rm -rqf --ignore-unmatch .
cp -R dist/. "$WT"/
git -C "$WT" add -A
git -C "$WT" commit -qm "Deploy ${VERSION} from ${SRC_SHA}"
git -C "$WT" tag -f "$TAG"
git push origin gh-pages "refs/tags/${TAG}"
echo "Deployed ${TAG}"
