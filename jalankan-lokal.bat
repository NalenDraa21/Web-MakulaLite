@echo off
cd /d "%~dp0"
echo Membuka http://localhost:8000 ... Tekan Ctrl+C untuk berhenti.
start "" http://localhost:8000
where python >nul 2>nul && (python -m http.server 8000) || (py -m http.server 8000)
