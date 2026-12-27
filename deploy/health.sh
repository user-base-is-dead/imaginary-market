#!/bin/bash
# Every minute: a server that ended is started again by itself, one that hangs is not. After three silent minutes it is restarted.
export PM2_HOME=/srv/imaginary-market/.pm2
# PM2 is off on purpose, or not started for the first time yet
[ -S "$PM2_HOME/rpc.sock" ] || exit 0
count=/srv/imaginary-market/.silent
# Not while an update is running
exec 9>/srv/imaginary-market/update.lock
flock -n 9 || exit 0
flock -u 9
check() { curl -fsS -o /dev/null -m 15 "$1" 2>/dev/null; }
silent=()
check http://127.0.0.1:8787/api/layout && check "http://127.0.0.1:8788/v1/app/version?platform=android" || silent+=(backend)
check http://127.0.0.1:5173/ || silent+=(web)
if [ ${#silent[@]} -eq 0 ]; then rm -f "$count"; exit 0; fi
n=$(($(cat "$count" 2>/dev/null || echo 0) + 1))
echo "$n" >"$count"
echo "$(date -Is) no answer from ${silent[*]} ($n)"
if [ "$n" -ge 3 ]; then rm -f "$count"; pm2 restart "${silent[@]}" 9>&-; fi
