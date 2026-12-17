@echo off
rem TGBACK stage 1: count only (writes nothing). See docs/ops/tg-backfill.md
chcp 65001 >nul
set PYTHONUTF8=1
set PYTHONIOENCODING=utf-8
cd /d "%~dp0"
python tg_backfill.py --config backfill.local.json --measure
if /i not "%~1"=="auto" pause
