#!/bin/bash
# Registers the Auto Flow native messaging host in the default Chrome and Chromium
# user-data-dirs, plus any given as arguments (e.g. a --user-data-dir you launch Chrome with).
# Safe to run again.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd -P)"
REPO="$(dirname "$HERE")"
NAME="com.autoflow.rules"
DIRS=("$HOME/.config/google-chrome" "$HOME/.config/chromium" "$@")

# host.sh runs with Chrome's bare PATH: remember where node is now.
command -v node > "$HERE/node-path" || { echo "node not found on PATH" >&2; exit 1; }

# On Linux an unpacked extension's ID is derived from its path string:
# sha256 of the path, first 32 hex digits, each digit 0-f mapped to a-p.
id_for_path() {
    printf '%s' "$1" | sha256sum | cut -c1-32 | tr '0-9a-f' 'a-p'
}

ids=("$(id_for_path "$REPO")")
# The folder may have been loaded under another spelling (/mnt/storage vs /mnt/STORAGE),
# which gives a different ID, so collect every ID the profiles actually use.
for dir in "${DIRS[@]}"; do
    [ -d "$dir" ] || continue
    while IFS= read -r -d '' prefs; do
        while IFS= read -r id; do
            [ -n "$id" ] && ids+=("$id")
        done < <(jq -r '.extensions.settings // {} | to_entries[]
            | select((.value.path // "") | ascii_downcase | test("/auto-flow/?$")) | .key' "$prefs" 2>/dev/null || true)
    done < <(find "$dir" -mindepth 2 -maxdepth 2 \( -name Preferences -o -name "Secure Preferences" \) -print0)
done
mapfile -t ids < <(printf '%s\n' "${ids[@]}" | sort -u)

origins=$(printf '"chrome-extension://%s/",' "${ids[@]}")
manifest=$(jq -n --arg name "$NAME" --arg path "$HERE/host.sh" --argjson origins "[${origins%,}]" \
    '{name: $name, description: "Auto Flow shared rules", path: $path, type: "stdio", allowed_origins: $origins}')

echo "Extension IDs allowed:"
printf '  %s\n' "${ids[@]}"
for dir in "${DIRS[@]}"; do
    if [ ! -d "$dir" ]; then
        echo "Skipped (no such user-data-dir): $dir"
        continue
    fi
    mkdir -p "$dir/NativeMessagingHosts"
    printf '%s\n' "$manifest" > "$dir/NativeMessagingHosts/$NAME.json"
    echo "Registered: $dir/NativeMessagingHosts/$NAME.json"
done
