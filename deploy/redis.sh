#!/bin/bash
# Installs Redis as a small cache for the market. Run as root; running it again does no harm.
# Only this computer can reach it, it never takes more than 48 MB, and nothing is written to the disk.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
if ! dpkg -s redis-server &>/dev/null; then
  apt-get update -qq
  apt-get install -y -qq --no-install-recommends redis-server
fi
cat >/etc/redis/imaginary.conf <<CONF
bind 127.0.0.1
protected-mode yes
maxmemory 48mb
maxmemory-policy allkeys-lru
save ""
appendonly no
CONF
chown redis:redis /etc/redis/imaginary.conf
grep -q '^include /etc/redis/imaginary.conf' /etc/redis/redis.conf || echo 'include /etc/redis/imaginary.conf' >>/etc/redis/redis.conf
systemctl enable -q redis-server
systemctl restart redis-server
redis-cli ping
