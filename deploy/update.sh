#!/bin/bash
# Brings the newest code from GitHub and starts it. Run as the site's user:
#   sudo -iu imaginary bash /srv/imaginary-market/site/deploy/update.sh
# The old version keeps running until the new one is built; if a step fails, it simply stays.
set -euo pipefail
cd "$(dirname "$0")/.."
exec 9>/srv/imaginary-market/update.lock
flock -n 9 || { echo "An update is already running."; exit 1; }
renice -n 10 $$ >/dev/null

git pull --ff-only
npm --prefix backend/market-backend ci --no-audit --no-fund
npm --prefix backend run build
cd web-app
npm ci --no-audit --no-fund
rm -rf new
export NODE_OPTIONS=--max-old-space-size=900
npx vite build --outDir new/dist
npx vite build --ssr src/render.tsx --outDir new/dist-server
find new/dist -type f \( -name '*.js' -o -name '*.css' -o -name '*.svg' -o -name '*.wasm' \) -size +1k -exec gzip -9 -k {} +
unset NODE_OPTIONS
# Pages that are open right now still ask for the old files. They stay for a month.
if [ -d dist/assets ]; then
  cp -rnp dist/assets/. new/dist/assets/
  find new/dist/assets -type f -mtime +30 -delete
fi
rm -rf old && mkdir old
for d in dist dist-server; do
  if [ -d $d ]; then mv $d old/; fi
  mv new/$d $d
done
rm -rf old new
cd ..
# Without the lock (9), which PM2 would otherwise keep for as long as it runs
pm2 startOrRestart deploy/ecosystem.config.cjs --update-env 9>&-
pm2 save 9>&-
for _ in $(seq 60); do
  if curl -fsS -o /dev/null -m 5 http://127.0.0.1:8787/api/layout && curl -fsS -o /dev/null -m 5 http://127.0.0.1:5173/; then
    echo "The new version is on."
    exit 0
  fi
  sleep 2
done
echo "The new version does not answer. See: pm2 logs"
exit 1
