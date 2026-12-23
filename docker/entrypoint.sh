#!/bin/sh
set -eu

DATA_DIR="$(dirname "${COMBIEN_DB_PATH:-/data/combien.db}")"

if [ "$(id -u)" = "0" ]; then
  PUID="${PUID:-1000}"
  PGID="${PGID:-1000}"
  case "$DATA_DIR" in
    /|/bin|/boot|/dev|/etc|/home|/lib*|/proc|/root|/run|/sbin|/sys|/tmp|/usr|/var|.)
      echo "Refusing to chown unsafe data dir: $DATA_DIR" >&2
      exit 1
      ;;
  esac
  mkdir -p "$DATA_DIR"
  chown -R "${PUID}:${PGID}" "$DATA_DIR"
  exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups "$@"
fi

exec "$@"
