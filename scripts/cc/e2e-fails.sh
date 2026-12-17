#!/bin/bash
# 사용: scripts/cc/e2e-fails.sh [실행 수, 기본 30] — 줄(merge_group)·main push 화면 시험 실패에서 깨진 시험 파일:줄을 모은다(docs/command-center-ops.md 2-1절).
R=repos/workonplus/work
OUT=$(mktemp)
for ev in merge_group push; do
env -u GH_TOKEN gh api "$R/actions/workflows/app-e2e-check.yml/runs?event=$ev&per_page=${1:-30}" --jq '.workflow_runs[]|select(.conclusion=="failure")|"\(.id) \(.created_at[5:16]) \(.head_branch[24:40])"' 2>/dev/null
done | while read id t br; do
  for j in $(env -u GH_TOKEN gh api "$R/actions/runs/$id/jobs?per_page=50" --jq '.jobs[]|select(.conclusion=="failure" and (.name|test("shard")))|.id'); do
    env -u GH_TOKEN gh api $R/actions/jobs/$j/logs 2>/dev/null | grep -aoE "[0-9]+\) \[chromium\] › [^ ]+" | sed -E 's/.*› //' | sort -u | sed "s/^/$t $br /"
  done
done > "$OUT"
cat "$OUT"
echo "--- 시험별 깨진 횟수(2 이상이면 안정화 먼저)"
awk '{print $NF}' "$OUT" | sort | uniq -c | sort -rn
rm -f "$OUT"
