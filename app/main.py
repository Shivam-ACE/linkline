from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from app.core.config import settings
from app.db.base import Base
from app.db.session import engine

from app.models.click import ClickModel
from app.models.link import LinkModel
from app.models.user import UserModel

from app.api.auth import auth_routes
from app.api.links import link_routes
from app.api.redirect import redirect_routes

# Client-side routes. vercel.json rewrites the same paths to /index.html on Vercel.
APP_PAGES = (
    "/", "/login", "/register", "/dashboard", "/verify-email", "/forgot-password",
    "/reset-password", "/auth/google/callback", "/links/{link_id:int}",
)
FRONTEND_DIR = Path(__file__).resolve().parents[1] / "public"
FRONTEND_FILES = ("config.js", "favicon.svg", "favicon.ico", "apple-touch-icon.png")

Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="Linkline", version="1.1.0",
    docs_url="/api/docs", redoc_url=None, openapi_url="/api/openapi.json",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Authorization", "Content-Type"],
    expose_headers=["Retry-After"],
)

@app.api_route("/health", methods=["GET", "HEAD"])
@app.api_route("/api/health", methods=["GET", "HEAD"], include_in_schema=False)
def health():
    return {"Status": "200 OK"}

app.include_router(auth_routes, prefix="/api")
app.include_router(link_routes, prefix="/api")

# Vercel serves public/ from its CDN and leaves it out of the function bundle, so
# these routes only run where the files exist, such as local development.
if (FRONTEND_DIR / "index.html").is_file():
    def index_page():
        return FileResponse(FRONTEND_DIR / "index.html", headers={"Cache-Control": "no-cache"})

    def frontend_file(name: str):
        def serve():
            return FileResponse(FRONTEND_DIR / name, headers={"Cache-Control": "no-cache"})
        return serve

    for page in APP_PAGES:
        app.add_api_route(page, index_page, methods=["GET", "HEAD"], include_in_schema=False)
    for name in FRONTEND_FILES:
        app.add_api_route("/" + name, frontend_file(name), methods=["GET", "HEAD"], include_in_schema=False)
    app.mount("/src", StaticFiles(directory=FRONTEND_DIR / "src"), name="frontend")

@app.api_route("/{path:path}/", methods=["GET", "HEAD"], include_in_schema=False)
def strip_trailing_slash(path: str, request: Request):
    # Pages and short links have no trailing slash, so send /login/ to /login. API
    # routes are registered first and keep theirs. Strip leading slashes and
    # backslashes so a path like //evil.example/ stays on this site.
    target = "/" + path.lstrip("/\\").rstrip("/")
    if request.url.query:
        target += "?" + request.url.query
    return RedirectResponse(target, status_code=308)

# Registered last: short codes match any single path segment.
app.include_router(redirect_routes)
