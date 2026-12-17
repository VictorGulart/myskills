#!/usr/bin/env bash
# Install Claude Code skills listed in skills.txt.
# Usage: ./install.sh list | ./install.sh all | ./install.sh <name|category>...
set -uo pipefail
cd "$(dirname "$0")"
SKILLS_DIR="$HOME/.claude/skills"

install_one() { # name method source extra
  local name=$1 method=$2 src=$3 extra=${4:--}
  echo "==> $name ($method)"
  case $method in
    plugin)
      [ "$extra" != "-" ] && claude plugin marketplace add "$extra" >/dev/null 2>&1
      claude plugin install "$src" -s user ;;
    npx)    npx -y skills add "$src" -g -a claude-code -s "$name" -y ;;
    git)    if [ -d "$SKILLS_DIR/$name/.git" ]; then git -C "$SKILLS_DIR/$name" pull --ff-only
            else git clone "$src" "$SKILLS_DIR/$name"; fi ;;
    vendor) mkdir -p "$SKILLS_DIR" && rm -rf "$SKILLS_DIR/$name" && cp -R "$src" "$SKILLS_DIR/$name" ;;
    graphify) uv tool install "$src" && graphify install --platform claude ;;
    *) echo "unknown method: $method" >&2; return 1 ;;
  esac
}

[ $# -eq 0 ] && set -- list
fail=0
for want in "$@"; do
  cat=""; hit=0
  while read -r name method src extra; do
    case $name in ''|'#'*) continue ;; '['*) cat=${name//[\[\]]/}; continue ;; esac
    if [ "$want" = list ]; then
      printf '%-14s %-28s %s\n' "$cat" "$name" "$src"
    elif [ "$want" = all ] || [ "$want" = "$name" ] || [ "$want" = "$cat" ]; then
      hit=1; install_one "$name" "$method" "$src" "${extra:-}" || { echo "!! $name failed" >&2; fail=1; }
    fi
  done < skills.txt
  [ "$want" = list ] || [ $hit -eq 1 ] || { echo "no skill or category: $want" >&2; fail=1; }
done
exit $fail
