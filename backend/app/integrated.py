"""One authenticated API for the Priem workspace and the MedSecretar engine."""
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from . import main as engine
from .workspace import main as workspace
from . import bridge
from . import asr_routes


@asynccontextmanager
async def lifespan(app):
    async with engine.lifespan(app):
        workspace.init()
        with workspace.db() as db:
            asr_routes.purge_pending(db)
        yield


app = FastAPI(title="Приём · MedSecretar", lifespan=lifespan)
app.include_router(engine.app.router)
app.include_router(bridge.router)
app.include_router(asr_routes.router)
app.include_router(workspace.app.router, prefix="/workspace")


@app.middleware("http")
async def protect_api(request: Request, call_next):
    if request.url.path.startswith("/api/") and request.url.path != "/api/health":
        try:
            workspace.require_user(request)
        except HTTPException as exc:
            return JSONResponse({"detail": exc.detail}, status_code=exc.status_code)
    return await workspace.security(request, call_next)


DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def frontend(path: str):
        if path.startswith(("api/", "workspace/")):
            raise HTTPException(404, "Маршрут не найден")
        file = (DIST / path).resolve()
        if file.is_relative_to(DIST) and file.is_file():
            return FileResponse(file)
        if path == "":
            return RedirectResponse(url="/app", status_code=307)
        if path in ("app", "app/"):
            return FileResponse(DIST / "index.html", headers={"Cache-Control": "no-cache"})
        raise HTTPException(404, "Страница не найдена")
