#!/usr/bin/env bash
# Offline test for scripts/relay.sh: stubs gh and sleep, no network.
set -u; cd "$(dirname "$0")/.."; T=$(mktemp -d "${TMPDIR:-/tmp}/relay.XXXXXX") || exit 1; fail=0
export GITHUB_REPOSITORY=o/r GITHUB_REF_NAME=master LOG=$T/log FIX=$T/runs.json GH=$T/gh SLEEP=$T/sleep
cat > $T/gh <<'S'
#!/usr/bin/env bash
if [ "$1 $2" = "run list" ]; then while [ "$1" != -q ]; do shift; done; jq "$2" "$FIX"; else echo "gh ${*: 1}" | sed 's/ -R o\/r --ref master//' >> "$LOG"; fi
S
printf '#!/usr/bin/env bash\necho "sleep $1" >> "$LOG"\n' > $T/sleep; chmod +x $T/gh $T/sleep
ago() { jq -n --arg t "$1" --argjson h "$2" '[{displayTitle:$t,createdAt:((now-$h*3600)|todate)}]'; }
t() { # name, HM, runs, expected log, args...
  local n=$1 hm=$2 want=$4; echo "$3" > $FIX; : > $LOG; shift 4
  HM=$hm scripts/relay.sh "$@" >/dev/null || { echo "FAIL $n (exit)"; fail=1; return; }
  local got; got=$(paste -sd'|' - < $LOG); [ "$got" = "$want" ] && echo "ok   $n" || { echo "FAIL $n: got '$got' want '$want'"; fail=1; }; }
R='gh workflow run post.yml -f mode=relay -f slot='; G='gh workflow run post.yml -f mode=slots'
t 'night run starts the lunch relay'            00:31 '[]' "${R}lunch" handoff
t 'second night run does not'                   01:45 "$(ago 'Relay to lunch' 1)" '' handoff
t 'yesterday''s lunch relay does not block'     00:31 "$(ago 'Relay to lunch' 24)" "${R}lunch" handoff
t 'lunch relay does not block the evening one'  13:20 "$(ago 'Relay to lunch' 7)" "${R}evening" handoff
t 'evening relay starts once'                   14:10 "$(ago 'Relay to evening' 1)" '' handoff
t 'ordinary dispatch does not block'            13:20 "$(ago 'Post AliExpress deal' 2)" "${R}evening" handoff
t 'late evening: no relay'                      22:41 '[]' '' handoff
t '09:00-10:59: no relay'                       09:05 '[]' '' handoff
t 'octal-looking time 08:09'                    08:09 '[]' "${R}lunch" handoff
t 'lunch from 00:31 hops first'                 00:31 '[]' "sleep 19800|${R}lunch" wait lunch
t 'lunch from 06:01 sleeps to 11:30'            06:01 '[]' "sleep 19740|$G" wait lunch
t 'lunch exactly 330 min left'                  06:00 '[]' "sleep 19800|$G" wait lunch
t 'late start dispatches at once'               12:10 '[]' "$G" wait lunch
t 'evening from 13:20 hops first'               13:20 '[]' "sleep 19800|${R}evening" wait evening
t 'evening from 13:40'                          13:40 '[]' "sleep 19200|$G" wait evening
HM=10:00 scripts/relay.sh wait nonsense >/dev/null 2>&1 && { echo 'FAIL bad slot accepted'; fail=1; } || echo 'ok   bad slot rejected'
rm -rf "$T"; [ $fail = 0 ] && echo "all relay tests passed"; exit $fail
