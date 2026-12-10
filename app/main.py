from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse

from app.core.config import settings
from app.db.base import Base
from app.db.session import engine

from app.models.click import ClickModel
from app.models.link import LinkModel
from app.models.user import UserModel

from app.api.auth import auth_routes
from app.api.links import link_routes
from app.api.redirect import redirect_routes

Base.metadata.create_all(bind=engine)

app = FastAPI(title="URL Shortener", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.FRONTEND_ORIGINS,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Authorization", "Content-Type"],
    expose_headers=["Retry-After"],
)

@app.get("/", include_in_schema=False)
def root():
    return RedirectResponse(url="/docs")

@app.api_route("/health", methods=["GET", "HEAD"])
def health():
    return {"Status": "200 OK"}

app.include_router(auth_routes)
app.include_router(link_routes)
app.include_router(redirect_routes)
