#!/usr/bin/env bash
set -euo pipefail
umask 027
control=$(cd "$(dirname "$0")" && pwd)
root=$(dirname "$control")
php_bin=${1:?Usage: run.sh /absolute/php COMMAND [RELEASE_ID]}
shift
[[ "$php_bin" == /* && -x "$php_bin" ]]
# Wrapper lock also protects log rotation. PHP uses deploy.lock for all state changes.
exec 8>"$root/poll.lock"
if ! flock -n 8; then
  # The next cron poll catches up. Any other command must not look as if it ran.
  [[ "${1:-poll}" == poll ]] && exit 0
  echo "Another deployment command is running; $1 did nothing. Run it again once that command has finished." >&2
  exit 1
fi
log="$root/logs/cron.log"
if [[ -f "$log" ]] && (( $(stat -c %s "$log") > 1000000 )); then
  mv "$log" "$log.previous"
fi
# Bound total build time. An interrupted attempt remains recorded until explicit retry.
timeout --signal=TERM --kill-after=30s 15m "$php_bin" "$control/deploy.php" "$control/config.json" "${@:-poll}" >> "$log" 2>&1
