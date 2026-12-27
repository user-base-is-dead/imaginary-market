#!/bin/bash
# Every night: both databases in one locked file. The last 14 stay.
set -euo pipefail
cd "$(dirname "$0")/.."
npm --prefix backend run -s backup
ls -1t backups/*.imbackup | tail -n +15 | xargs -r rm --
