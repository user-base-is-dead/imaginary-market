#!/bin/bash
# During an attack: the website answers Cloudflare only. As root: im-attack-mode on | off | status
# First turn the cloud orange in Cloudflare (DNS), for the name with and without www.
set -euo pipefail
DOMAIN=${DOMAIN:-imaginarymarket.com}
open() { ufw status | grep -qE '^443/tcp +ALLOW +Anywhere *$'; }
case "${1:-status}" in
  on)
    [ "$(ufw status | grep -c '443/tcp.*Cloudflare')" -ge 10 ] || { echo "The firewall has no rules for Cloudflare, nothing changed."; exit 1; }
    MINE=$(ip -4 -o addr show scope global | awk '{print $4}' | cut -d/ -f1)
    for name in "$DOMAIN" "www.$DOMAIN"; do
      now=$(curl -s -m 10 -H 'accept: application/dns-json' "https://1.1.1.1/dns-query?name=$name&type=A" | grep -oE '"data":"[0-9.]+"' | cut -d'"' -f4 || true)
      [ -n "$now" ] || { echo "Could not look up $name, nothing changed."; exit 1; }
      for a in $now; do
        if grep -qxF "$a" <<<"$MINE"; then echo "$name still leads straight here. Turn its cloud orange first and wait 5 minutes. Nothing changed."; exit 1; fi
      done
    done
    ufw delete allow 80/tcp >/dev/null; ufw delete allow 443/tcp >/dev/null
    echo "Attack mode is ON: only Cloudflare gets in." ;;
  off)
    ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
    echo "Attack mode is OFF: everybody gets in. The cloud may be grey again." ;;
  status) if open; then echo "Attack mode is OFF"; else echo "Attack mode is ON"; fi ;;
  *) echo "im-attack-mode on | off | status"; exit 1 ;;
esac
