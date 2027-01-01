#!/bin/sh
# Menjalankan server lokal di http://localhost:8000. Tekan Ctrl+C untuk berhenti.
cd "$(dirname "$0")"
( sleep 1; (command -v xdg-open >/dev/null && xdg-open http://localhost:8000) || (command -v open >/dev/null && open http://localhost:8000) ) >/dev/null 2>&1 &
python3 -m http.server 8000 || python -m http.server 8000
