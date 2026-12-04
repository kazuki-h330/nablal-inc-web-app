@echo off
setlocal
cd /d "%~dp0"

echo Phase1 管理システムを起動します...
echo.

start "Phase1 Backend" "%~dp0backend\start-backend.bat"
start "Phase1 Frontend" "%~dp0frontend\start-frontend.bat"

echo 起動中です。少し待ってからブラウザが開きます。
timeout /t 6 /nobreak >nul
start http://localhost:3000

echo.
echo ブラウザが開かない場合は http://localhost:3000 を開いてください。
echo 終了するときは、開いた黒い画面を2つとも閉じてください。
endlocal
