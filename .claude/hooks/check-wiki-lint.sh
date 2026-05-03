#!/bin/bash
# Knowledge Wiki Lint Reminder
# SessionStart hook: 檢查上次 lint 時間，超過 7 天提醒使用者

LINT_FILE="$CLAUDE_PROJECT_DIR/.git/wiki-last-lint"

if [ ! -f "$LINT_FILE" ]; then
  echo "Knowledge Wiki: 從未執行過 lint 健檢。建議執行：lint"
  exit 0
fi

LAST_LINT=$(cat "$LINT_FILE")
CURRENT=$(date +%s)
DAYS=$(( (CURRENT - LAST_LINT) / 86400 ))

if [ "$DAYS" -gt 7 ]; then
  echo "Knowledge Wiki: 距離上次 lint 已 ${DAYS} 天（建議每 7 天一次）。建議執行：lint"
fi

exit 0
