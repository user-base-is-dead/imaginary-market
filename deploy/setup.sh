#!/bin/bash
# Prepares an empty Debian 13 server for the site. Run once, as root, from the folder the code was cloned into:
#   git clone <repository> /srv/imaginary-market/site && cd /srv/imaginary-market/site && bash deploy/setup.sh example.com
# Then put backend/.env there, bring the data (README: Moving to another server), and run deploy/update.sh.
set -euo pipefail
DOMAIN=${1:?Which domain?}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
export DEBIAN_FRONTEND=noninteractive

id imaginary &>/dev/null || adduser --system --group --home /srv/imaginary-market --shell /bin/bash imaginary
apt-get update -qq
apt-get install -y -qq --no-install-recommends curl ca-certificates gnupg
install -d /etc/apt/keyrings
curl -fsSL https://deb.nodesource.com/gpgkey/nodesource.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_24.x nodistro main" >/etc/apt/sources.list.d/nodesource.list
# The site makes its own databases; Debian's would only take memory.
install -d /etc/postgresql-common/createcluster.d
echo "create_main_cluster = false" >/etc/postgresql-common/createcluster.d/no-main.conf
apt-get update -qq
apt-get install -y -qq --no-install-recommends nodejs postgresql-17 nginx certbot python3-certbot-nginx logrotate cron git \
  sudo unattended-upgrades fail2ban ufw g++ cmake ninja-build libssl-dev libpq-dev libsodium-dev zlib1g-dev libjsoncpp-dev uuid-dev
npm i -g pm2 --silent
bash "$ROOT/deploy/redis.sh"

# Memory first, the swap file only when it has to be
echo 'vm.swappiness = 10' >/etc/sysctl.d/60-imaginary.conf
sysctl -q --system

# Security fixes install themselves
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' >/etc/apt/apt.conf.d/20auto-upgrades
ufw limit 22/tcp >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ufw --force enable >/dev/null

chown -R imaginary:imaginary /srv/imaginary-market
chmod 755 /srv/imaginary-market

# nginx: thousands of open connections, each takes two
sed -i '/worker_rlimit_nofile/d; s/worker_connections .*/worker_connections 8192;/; s/^\s*#\?\s*server_tokens.*/\tserver_tokens off;/' /etc/nginx/nginx.conf
sed -i '1i worker_rlimit_nofile 32768;' /etc/nginx/nginx.conf
rm -f /etc/nginx/sites-enabled/default
sed "s#ROOT#$ROOT#g; s#DOMAIN#$DOMAIN#g" "$ROOT/deploy/nginx.conf" >/etc/nginx/sites-available/imaginary
ln -sf ../sites-available/imaginary /etc/nginx/sites-enabled/imaginary
# Limits against floods, and "im-attack-mode on" for a real attack
install -m 644 "$ROOT/deploy/protect.conf" /etc/nginx/conf.d/protect.conf
install -m 755 "$ROOT/deploy/attack-mode.sh" /usr/local/sbin/im-attack-mode
echo nf_conntrack >/etc/modules-load.d/imaginary.conf; modprobe nf_conntrack
install -m 644 "$ROOT/deploy/protect-kernel.conf" /etc/sysctl.d/90-imaginary.conf
sysctl -q -p /etc/sysctl.d/90-imaginary.conf
nginx -t
systemctl reload-or-restart nginx

# PM2 starts with the computer
env PM2_HOME=/srv/imaginary-market/.pm2 pm2 startup systemd -u imaginary --hp /srv/imaginary-market >/dev/null

cat >/etc/cron.d/imaginary <<CRON
SHELL=/bin/bash
17 3 * * * imaginary bash $ROOT/deploy/backup.sh >>/srv/imaginary-market/backup.log 2>&1
* * * * * imaginary bash $ROOT/deploy/health.sh >>/srv/imaginary-market/health.log 2>&1
CRON
cat >/etc/logrotate.d/imaginary <<LOGS
/srv/imaginary-market/.pm2/logs/*.log /srv/imaginary-market/*.log $ROOT/*-database/postgres.log {
  su imaginary imaginary
  size 10M
  rotate 5
  compress
  missingok
  notifempty
  copytruncate
}
LOGS
echo "Ready. Once $DOMAIN leads here: certbot --nginx -d $DOMAIN -d www.$DOMAIN --redirect"
