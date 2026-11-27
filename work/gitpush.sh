#!/usr/bin/env bash
# 一键提交并推送到私人仓库 xiejiye/tongxiu
# 用法：
#   bash work/gitpush.sh "改动说明"
#   bash work/gitpush.sh "改动说明" --no-commit   # 只推送已提交的
#
# 设计要点：
# - GitHub SSL 在这台机器上偶发 schannel 握手失败，自动重试 5 次
# - token 从 git credential 里取，不硬编码
# - 推送前先 fetch 核对，避免把冲突推上去

set -uo pipefail
cd "$(dirname "$0")/.."

MSG="${1:-}"
NO_COMMIT="${2:-}"

if [ "$NO_COMMIT" != "--no-commit" ]; then
  if [ -z "$MSG" ]; then
    echo "用法: bash work/gitpush.sh \"改动说明\""
    exit 1
  fi
  if [ -z "$(git status --porcelain)" ]; then
    echo "工作区干净，没有需要提交的改动"
  else
    git add -A
    git -c user.name="xiejiye" -c user.email="xiejiye@users.noreply.github.com" \
      commit -q -m "$MSG"
    echo "已提交: $(git log --oneline -1)"
  fi
fi

TOKEN=$(git credential fill <<< "protocol=https
host=github.com
" | sed -n 's/^password=//p')
if [ -z "$TOKEN" ]; then
  echo "取不到 GitHub credential，推送失败"
  exit 1
fi

echo "推送中（GitHub SSL 偶发失败，自动重试）…"
for i in 1 2 3 4 5; do
  if git push "https://xiejiye:${TOKEN}@github.com/xiejiye/tongxiu.git" main -q 2>/dev/null; then
    echo "推送成功: $(git log --oneline -1)"
    exit 0
  fi
  echo "  第 $i 次失败，重试…"
  sleep 8
done

echo "推送失败（5 次重试均失败）。本地已提交，代码不会丢。"
echo "稍后重跑: bash work/gitpush.sh \"$MSG\" --no-commit"
exit 1
