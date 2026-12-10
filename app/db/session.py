from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool

from app.core.config import ON_VERCEL, settings

database_url = make_url(settings.DATABASE_URL)
if database_url.drivername in ("postgresql", "postgres"):
    database_url = database_url.set(drivername="postgresql+psycopg2")

if ON_VERCEL:
    # Function instances are frozen between requests, which leaves pooled connections
    # stale. Use Neon's pooled connection string and open a connection per request.
    engine = create_engine(database_url, poolclass=NullPool)
else:
    engine = create_engine(database_url, pool_pre_ping=True)

LocalSession = sessionmaker(bind=engine)

def get_db():
    session = LocalSession()

    try:
        yield session

    finally:
        session.close()
