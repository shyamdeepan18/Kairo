#!/usr/bin/env bash
set -euo pipefail

# Optional opt-in Git pre-push hook installer.
# Run once if you want `git push` to automatically run `pnpm gate:fast`.
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HOOK_PATH="$ROOT_DIR/.git/hooks/pre-push"

cat > "$HOOK_PATH" <<'HOOK'
#!/usr/bin/env bash
set -euo pipefail
echo "Running Kairo ERP local quality gate (fast mode)..."
pnpm gate:fast
HOOK

chmod +x "$HOOK_PATH"
echo "Installed pre-push hook at $HOOK_PATH"
echo "To bypass once: git push --no-verify"
