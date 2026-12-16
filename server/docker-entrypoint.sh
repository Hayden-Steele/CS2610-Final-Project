#!/bin/sh
# Bind-mounted ./data/uploads is created root-owned on Linux hosts; hand it to the
# unprivileged node user, then drop privileges for the actual server process.
set -e
if [ "$(id -u)" = "0" ]; then
  if [ "$(stat -c %u "$UPLOAD_DIR")" != "$(id -u node)" ]; then
    chown -R node:node "$UPLOAD_DIR" || echo "warning: could not chown $UPLOAD_DIR" >&2
  fi
  exec su-exec node "$@"
fi
exec "$@"
