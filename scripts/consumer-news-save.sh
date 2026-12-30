#!/usr/bin/env bash
set -euo pipefail
if [[ -z "$(git status --porcelain data/consumer-news/history.json data/consumer-news/candidates.json data/growth)" ]]; then
  echo "No consumer-news changes to save."
  exit 0
fi
git config user.name "alideals-bot"
git config user.email "bot@users.noreply.github.com"
git add data/consumer-news/history.json data/consumer-news/candidates.json data/growth
git commit -qm "chore: update consumer news [skip ci]"
for attempt in 1 2 3 4 5; do
  if git push -q; then exit 0; fi
  git pull --rebase -q || { git rebase --abort || true; }
  sleep $((attempt * 2))
done
echo "Could not save consumer-news data." >&2
exit 1
