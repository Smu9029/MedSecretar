"""Configure and start the local server without executing .env as shell code."""
import os
from pathlib import Path
import socket
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
os.chdir(ROOT)


def configure():
    from dotenv import load_dotenv

    # Explicit environment variables win, followed by .env, followed by defaults.
    load_dotenv(ROOT / ".env", override=False)
    raw_port = os.environ.get("PORT", "8000")
    try:
        port = int(raw_port)
        if not 1 <= port <= 65535:
            raise ValueError
    except ValueError:
        raise SystemExit("Ошибка: PORT должен быть целым числом от 1 до 65535.")
    os.environ.setdefault("PRIEM_DATA_DIR", str(ROOT / "data" / "workspace"))
    os.environ.setdefault("DATABASE_URL", f"sqlite:///{ROOT / 'data' / 'medsecretar.db'}")
    os.environ.setdefault("WHISPER_MODEL", "small")
    if not os.environ["PRIEM_DATA_DIR"].strip() or not os.environ["DATABASE_URL"].strip():
        raise SystemExit("Ошибка: PRIEM_DATA_DIR и DATABASE_URL не должны быть пустыми.")
    os.environ["PRIEM_DATA_DIR"] = str(Path(os.environ["PRIEM_DATA_DIR"]).expanduser().resolve())
    with socket.socket() as probe:
        probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            probe.bind(("127.0.0.1", port))
        except OSError:
            raise SystemExit(
                f"Порт {port} недоступен. Если приложение уже открыто, используйте "
                f"http://127.0.0.1:{port}/app. Для второго экземпляра укажите другой PORT."
            )
    return port


def main():
    port = configure()
    if sys.argv[1:] == ["--check"]:
        print(f"Настройки корректны; порт {port} свободен.")
        return
    if sys.argv[1:]:
        raise SystemExit("Использование: run-local.py [--check]")
    Path(os.environ["PRIEM_DATA_DIR"]).expanduser().mkdir(parents=True, exist_ok=True)
    (ROOT / "data").mkdir(exist_ok=True)
    print(f"\nПриём · запускаем http://127.0.0.1:{port}/app\nОстановка: Ctrl+C\n", flush=True)
    import uvicorn

    uvicorn.run("app.integrated:app", host="127.0.0.1", port=port)


if __name__ == "__main__":
    main()
