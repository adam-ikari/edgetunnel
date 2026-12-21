#!/usr/bin/env bash
# 带指数退避的 git push：网络不稳（TLS 握手失败、连接重置、超时）时重试。
#
# 用法:
#   scripts/push.sh [remote] [branch] [--attempts N] [--delay S] [--max-delay S] [--timeout S]
#
# 默认: remote=origin, branch=当前分支, 最多 10 次, 初始等待 2s, 上限 60s, 单次超时 90s。
# 推送返回成功后会核对远端 hash，不一致则继续重试。
# 非网络类错误（non-fast-forward、分支保护、认证失败等）会立即退出，不做无意义重试。
set -euo pipefail

REMOTE=origin
BRANCH=''
ATTEMPTS=10
DELAY=2
MAX_DELAY=60
TIMEOUT=90
REMOTE_SET=0

usage() { sed -n '2,9p' "$0"; }

while [ $# -gt 0 ]; do
	case "$1" in
		--attempts) ATTEMPTS=${2:?缺少次数}; shift 2 ;;
		--delay) DELAY=${2:?缺少秒数}; shift 2 ;;
		--max-delay) MAX_DELAY=${2:?缺少秒数}; shift 2 ;;
		--timeout) TIMEOUT=${2:?缺少秒数}; shift 2 ;;
		-h|--help) usage; exit 0 ;;
		-*)
			echo "未知参数: $1" >&2; usage >&2; exit 2 ;;
		*)
			if [ "$REMOTE_SET" -eq 0 ]; then REMOTE=$1; REMOTE_SET=1
			elif [ -z "$BRANCH" ]; then BRANCH=$1
			else echo "多余参数: $1" >&2; exit 2
			fi
			shift ;;
	esac
done

if [ -z "$BRANCH" ]; then
	BRANCH=$(git rev-parse --abbrev-ref HEAD)
fi
if [ "$BRANCH" = HEAD ]; then
	BRANCH=$(git rev-parse --abbrev-ref HEAD)
fi

N=1
WAIT=$DELAY
OUT=$(mktemp)
trap 'rm -f "$OUT"' EXIT

while [ "$N" -le "$ATTEMPTS" ]; do
	echo "[push] 第 $N/$ATTEMPTS 次: git push $REMOTE $BRANCH" >&2

	STATUS=0
	if command -v timeout >/dev/null 2>&1; then
		timeout "$TIMEOUT" git push "$REMOTE" "$BRANCH" >"$OUT" 2>&1 || STATUS=$?
	else
		git push "$REMOTE" "$BRANCH" >"$OUT" 2>&1 || STATUS=$?
	fi
	cat "$OUT" >&2

	if [ "$STATUS" -eq 0 ]; then
		# push 输出成功不等于远端真的更新了，再核对一次远端 hash。
		LOCAL_SHA=$(git rev-parse --verify "refs/heads/$BRANCH" 2>/dev/null || git rev-parse HEAD)
		REMOTE_SHA=$(git ls-remote "$REMOTE" "refs/heads/$BRANCH" 2>/dev/null | cut -f1 || true)
		if [ -n "$REMOTE_SHA" ] && [ "$LOCAL_SHA" = "$REMOTE_SHA" ]; then
			echo "[push] 成功（第 $N 次）local=$LOCAL_SHA remote=$REMOTE_SHA" >&2
			exit 0
		fi
		echo "[push] 推送返回成功但远端不一致 (local=$LOCAL_SHA remote=${REMOTE_SHA:-?})，继续重试" >&2
		STATUS=1
	fi

	# 这类错误重试也没用，直接失败
	if grep -qiE 'non-fast-forward|\[rejected\]|protected branch|repository rule violation|GH006|GH013|authentication failed|could not read username|permission to .* denied|does not appear to be a git repository' "$OUT"; then
		echo "[push] 非网络类错误，停止重试" >&2
		exit "$STATUS"
	fi

	if [ "$N" -lt "$ATTEMPTS" ]; then
		echo "[push] 失败，${WAIT}s 后重试" >&2
		sleep "$WAIT"
		WAIT=$((WAIT * 2))
		if [ "$WAIT" -gt "$MAX_DELAY" ]; then WAIT=$MAX_DELAY; fi
	fi
	N=$((N + 1))
done

echo "[push] 重试 $ATTEMPTS 次后仍失败" >&2
exit 1
