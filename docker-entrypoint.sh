#!/bin/sh
set -eu

# Render mounts persistent disks as root. Prepare the SQLite directory and run
# the application as the unprivileged node user, including when a disk from an
# older deployment is still owned by root.
if [ "$(id -u)" = "0" ]; then
  data_dir=$(dirname "${DATABASE_PATH:-/data/calendar.sqlite}")
  case "$data_dir" in
    '' | '.') ;;
    *)
      mkdir -p "$data_dir"
      chown -R node:node "$data_dir"
      ;;
  esac
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi

exec "$@"
