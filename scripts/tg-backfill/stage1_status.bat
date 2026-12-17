@echo off
rem TGBACK stage 1: show progress numbers and the last result lines.
chcp 65001 >nul
set PYTHONUTF8=1
set PYTHONIOENCODING=utf-8
cd /d "%~dp0"
python tg_backfill.py --config backfill.local.json --status
if exist tg_backfill_log.local.txt powershell -NoProfile -Command "Get-Content -Encoding UTF8 -Tail 20 tg_backfill_log.local.txt"
pause
