@echo off
REM Khoi dong Zalo sidecar cho OmniCRM (chay cung app, cong 3839, chi local).
REM Lan dau chay se tu npm install zca-js. De cua so nay mo trong luc lam viec.
cd /d "%~dp0"
if not exist node_modules (
  echo [Zalo sidecar] Dang cai dat thu vien zca-js lan dau...
  call npm install
  if errorlevel 1 (
    echo [Zalo sidecar] npm install LOI — kiem tra mang roi chay lai file nay.
    pause
    exit /b 1
  )
)
echo [Zalo sidecar] Dang chay — giu cua so nay mo. Bam Ctrl+C de tat.
node sidecar.mjs
pause
