#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then
  python3 -m venv .venv
fi
if ! .venv/bin/python -c 'import fastapi, sqlalchemy, reportlab, docx, pymupdf' >/dev/null 2>&1; then
  .venv/bin/python -m pip install -r backend/requirements-dev.txt
fi
if [ ! -d frontend/node_modules ]; then
  npm --prefix frontend ci
fi
npm --prefix frontend run build
mkdir -p data/workspace
export PRIEM_DATA_DIR="${PRIEM_DATA_DIR:-$PWD/data/workspace}"
export DATABASE_URL="${DATABASE_URL:-sqlite:///$PWD/data/medsecretar.db}"
export WHISPER_MODEL="${WHISPER_MODEL:-small}"
printf 'Приём + MedSecretar: http://127.0.0.1:8000\n'
if [ -f .env ]; then
  exec .venv/bin/python -m uvicorn app.integrated:app --app-dir backend --host 127.0.0.1 --port "${PORT:-8000}" --env-file .env
else
  exec .venv/bin/python -m uvicorn app.integrated:app --app-dir backend --host 127.0.0.1 --port "${PORT:-8000}"
fi
