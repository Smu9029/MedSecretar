#!/usr/bin/env bash
# Приём · актуальное рабочее пространство (macOS / Linux).
set -euo pipefail
PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$PROJECT_DIR"

fail() { printf '\nОшибка: %s\n' "$*" >&2; exit 1; }
trap 'code=$?; printf "\nЗапуск прерван (код %s). Подробности выше.\n" "$code" >&2' ERR

case "${1:-}" in
  ''|--check) ;;
  *) fail 'Использование: ./start.command [--check]' ;;
esac
[ "$#" -le 1 ] || fail 'Слишком много аргументов.'

# Finder запускает Terminal с сокращённым PATH.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
command -v node >/dev/null || fail 'Установите Node.js 22 или новее.'
command -v npm >/dev/null || fail 'Не найден npm (поставляется с Node.js).'
node -e 'if (+process.versions.node.split(".")[0] < 22) process.exit(1)' || fail 'Нужен Node.js 22 или новее.'

if [ ! -x .venv/bin/python ]; then
  command -v python3 >/dev/null || fail 'Установите Python 3.11 или новее.'
  python3 -c 'import sys; assert sys.version_info >= (3,11)' || fail 'Нужен Python 3.11 или новее.'
  printf '\nСоздаю окружение Python…\n'
  python3 -m venv .venv
fi
.venv/bin/python -c 'import sys; assert sys.version_info >= (3,11)' || fail 'Окружение .venv требует Python 3.11 или новее.'
if ! .venv/bin/python -c 'import fastapi, uvicorn, sqlalchemy, httpx, multipart, docx, reportlab, pymupdf, psycopg, dotenv' >/dev/null 2>&1; then
  printf '\nУстанавливаю серверные зависимости…\n'
  .venv/bin/python -m pip install -r backend/requirements.txt
fi

# Проверяем порт до длительной установки и сборки.
.venv/bin/python scripts/run-local.py --check
if [ ! -d frontend/node_modules ] || ! npm --prefix frontend ls --depth=0 >/dev/null 2>&1; then
  printf '\nУстанавливаю зависимости интерфейса…\n'
  npm --prefix frontend ci
fi
if ! (cd frontend && node scripts/check-build.mjs); then
  printf '\nОбновляю интерфейс…\n'
  npm --prefix frontend run build
fi

if [ "${1:-}" = --check ]; then
  printf '\nПроверка завершена: окружение, настройки и сборка готовы.\n'
  exit 0
fi
exec .venv/bin/python scripts/run-local.py
