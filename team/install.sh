#!/usr/bin/env bash
# Installs the /ai-team skill, its planner agent and its scripts for the current user.
# Usage: team/install.sh           copy to the home folder; a different file there is backed up first
#        team/install.sh --check   only show what differs (exit 1 when something does)
set -euo pipefail
cd "$(dirname "$0")"

case "${1:-}" in ""|--check) ;; *) sed -n '2,4p' "$0"; exit 2 ;; esac
changed=0
while read -r src dest; do
  if cmp -s "$src" "$dest"; then echo "same     $dest"; continue; fi
  changed=1
  if [ "${1:-}" = --check ]; then
    if [ -e "$dest" ]; then echo "differs  $dest"; else echo "missing  $dest"; fi
    continue
  fi
  mkdir -p "$(dirname "$dest")"
  if [ -e "$dest" ]; then
    backup="$dest.bak-$(date +%Y%m%d-%H%M%S)"
    cp -p "$dest" "$backup"
    echo "backup   $backup"
  fi
  cp "$src" "$dest"
  case "$src" in bin/*) chmod +x "$dest" ;; esac
  echo "installed $dest"
done <<END
bin/ai-team $HOME/.local/bin/ai-team
bin/hermes-ask $HOME/.local/bin/hermes-ask
skills/ai-team/SKILL.md $HOME/.claude/skills/ai-team/SKILL.md
agents/planner.md $HOME/.claude/agents/planner.md
END
[ "${1:-}" != --check ] || exit "$changed"
conf="$HOME/.config/ai-team/models.conf"      # the user's own settings: created once, never replaced
if [ -e "$conf" ]; then echo "kept     $conf"; else mkdir -p "$(dirname "$conf")"; cp models.conf "$conf"; echo "installed $conf"; fi
for tool in hermes agy; do command -v "$tool" >/dev/null || echo "note: '$tool' is not in PATH; /ai-team needs it"; done
case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) echo "note: add $HOME/.local/bin to PATH" ;; esac
