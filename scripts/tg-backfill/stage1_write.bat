@echo off
rem TGBACK stage 1: save to the Drive folder. Runs only 00:00-06:00 KST unless window is changed in backfill.local.json.
rem Run again any time: it resumes where it stopped.
chcp 65001 >nul
set PYTHONUTF8=1
set PYTHONIOENCODING=utf-8
cd /d "%~dp0"
python tg_backfill.py --config backfill.local.json
if /i not "%~1"=="auto" pause
