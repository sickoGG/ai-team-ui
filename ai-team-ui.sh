#!/usr/bin/env bash
# Starts the dashboard from any folder. Options: --port N, --no-open
self="$(readlink -f "$0" 2>/dev/null || echo "$0")"      # older macOS has no readlink -f
dir="$(cd "$(dirname "$self")" && pwd)"
for py in python3 python; do
  "$py" -c "" >/dev/null 2>&1 && exec "$py" -B -X utf8 "$dir/server.py" "$@"
done
echo "Python 3.8 or newer was not found" >&2
exit 1
