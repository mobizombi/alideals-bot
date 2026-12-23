#!/usr/bin/env bash
# Relay between posting slots. GitHub cron often delivers no tick before a slot, but a
# workflow_dispatch started with GITHUB_TOKEN runs within seconds, so one run can start the next.
#   relay.sh handoff          after a slots run: start the relay for the next slot (once per slot per day)
#   relay.sh wait <slot>      sleep until shortly before the slot, then dispatch the slots run
# slot = lunch | evening. Overridable for tests: HM (HH:MM Israel time), GH, SLEEP.
set -euo pipefail
GH=${GH:-gh}; SLEEP=${SLEEP:-sleep}
HM=${HM:-$(TZ=Asia/Jerusalem date +%H:%M)}
MAX=330   # minutes one job may sleep (the job limit is 6 h)
now=$(( 10#${HM%:*} * 60 + 10#${HM#*:} ))
dispatch() { "$GH" workflow run post.yml -R "$GITHUB_REPOSITORY" --ref "$GITHUB_REF_NAME" "$@"; }

case "${1:-}" in
  handoff)
    if   [ "$now" -lt 540 ]; then slot=lunch                             # 00:00-08:59
    elif [ "$now" -ge 660 ] && [ "$now" -lt 1020 ]; then slot=evening    # 11:00-16:59
    else echo "$HM: no relay needed."; exit 0; fi
    # Lunch and evening are checked separately (run-name carries the slot), so one never blocks the other.
    n=$("$GH" run list -R "$GITHUB_REPOSITORY" -w post.yml -e workflow_dispatch -L 30 --json displayTitle,createdAt \
        -q "[.[] | select(.displayTitle == \"Relay to $slot\") | select((now - (.createdAt | fromdate)) < 43200)] | length")
    if [ "$n" -gt 0 ]; then echo "Relay to $slot already started; nothing to do."; exit 0; fi
    dispatch -f mode=relay -f slot="$slot"
    echo "Relay to $slot started." ;;
  wait)
    case "${2:-}" in lunch) target=690 ;; evening) target=1140 ;; *) echo "unknown slot: ${2:-}"; exit 2 ;; esac  # 11:30 / 19:00
    left=$(( target - now ))
    if [ "$left" -gt "$MAX" ]; then
      "$SLEEP" $(( MAX * 60 )); dispatch -f mode=relay -f slot="$2"; echo "Hop."; exit 0
    fi
    if [ "$left" -gt 0 ]; then "$SLEEP" $(( left * 60 )); fi
    dispatch -f mode=slots; echo "Slots run started." ;;
  *) echo "usage: relay.sh handoff | wait <lunch|evening>"; exit 2 ;;
esac
