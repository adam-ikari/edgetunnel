#!/usr/bin/env bash
# 回滚演练（本地，不接触真实部署）：
# 在临时 worktree 里检出目标版本，复用当前 node_modules，
# 跑语法检查、测试和 wrangler 打包 dry-run，确认回滚目标本身是健康的。
#
# 用法: scripts/rollback-rehearsal.sh [commit]   (默认 HEAD~1)
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

TARGET=${1:-HEAD~1}
TARGET_SHA=$(git rev-parse "$TARGET^{commit}")
DIR=$(mktemp -d "${TMPDIR:-/tmp}/edgetunnel-rollback.XXXXXX")
rmdir "$DIR"

cleanup() {
	git worktree remove --force "$DIR" >/dev/null 2>&1 || true
	rm -rf "$DIR"
}
trap cleanup EXIT

echo "[rollback] 演练目标: $TARGET -> $TARGET_SHA"
git worktree add --detach "$DIR" "$TARGET_SHA" >/dev/null
ln -s "$PWD/node_modules" "$DIR/node_modules"

(
	cd "$DIR"
	npm run --silent check
	npm test
	npx --yes wrangler@4 deploy --dry-run --outdir "$DIR/dist"
)

echo "[rollback] $TARGET_SHA 演练通过（未执行真实回滚）"
