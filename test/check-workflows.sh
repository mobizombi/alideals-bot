#!/usr/bin/env bash
# Tests scripts/check-workflows.rb on throwaway files. Touches nothing in the repo.
set -euo pipefail
cd "$(dirname "$0")/.."
T=$(mktemp -d "${TMPDIR:-/tmp}/wfcheck.XXXXXX") || exit 1
trap 'rm -rf "$T"' EXIT
fail=0
expect() { # expect <ok|bad> <label>
  if ruby scripts/check-workflows.rb "$T" >/dev/null 2>&1; then got=ok; else got=bad; fi
  if [ "$got" = "$1" ]; then echo "pass  $2"; else echo "FAIL  $2 (got $got)"; fail=1; fi
}
cp .github/workflows/post.yml "$T/post.yml"; expect ok "current post.yml"
# The exact line that stopped posting on 30 Dec 2026: an unquoted colon in a step name.
sed 's/- name: "Finish: check consumer news workflow"/- name: Finish: check consumer news workflow/' .github/workflows/post.yml > "$T/post.yml"
cmp -s .github/workflows/post.yml "$T/post.yml" && { echo "FAIL  the 30 Dec line is no longer in post.yml; update this test"; fail=1; }
expect bad "30 Dec unquoted colon"
printf 'on: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - name: nothing\n' > "$T/post.yml"; expect bad "step without run or uses"
printf 'on: push\njobs:\n  a:\n    steps:\n      - run: true\n' > "$T/post.yml"; expect bad "job without runs-on"
printf 'jobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - run: "true"\n' > "$T/post.yml"; expect bad "no trigger"
printf 'on: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - run: "true"\n' > "$T/post.yml"; expect ok "minimal workflow"
exit $fail
