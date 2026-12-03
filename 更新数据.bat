@echo off
chcp 65001 >nul
cd /d "%~dp0"

rem 只是浏览数据不需要运行本脚本：直接双击 index.html 即可。
rem 只有在游戏出新礼装、想刷新数据时才需要 Python 3。

set "PY="
for %%C in ("C:\Users\KUMIKO\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe" py python python3) do (
  if not defined PY (
    %%~C -c "import sys" >nul 2>nul && set "PY=%%~C"
  )
)

if not defined PY (
  echo.
  echo 没有找到可用的 Python 3。
  echo 浏览现有数据不需要 Python，直接双击 index.html 就行；
  echo 需要更新数据时请先安装 Python 3（勾选 Add to PATH）。
  echo.
  pause
  exit /b 1
)

echo 使用 Python: %PY%
echo 正在更新 FGO 羁绊礼装数据...
"%PY%" build_data.py %*
echo.
pause
