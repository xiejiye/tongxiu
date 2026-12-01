#!/usr/bin/env bash
# 知乎自然日配额 00:00 重置后补跑两套（play5 S1 / launcher）
cd "$(dirname "$0")/.."
{
  echo "=== 配额补跑 $(date '+%F %T') ==="
  PYTHONIOENCODING=utf-8 timeout 500 python work/play5_test.py 2>&1 | tail -3
  echo "---"
  PYTHONIOENCODING=utf-8 timeout 400 python work/launcher_test.py 2>&1 | tail -3
} >> tmp/quota_rerun.log 2>&1
