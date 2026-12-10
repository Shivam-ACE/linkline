from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker
from app.core.config import settings

database_url = make_url(settings.DATABASE_URL)
if database_url.drivername == "postgresql":
    database_url = database_url.set(drivername="postgresql+psycopg2")
engine = create_engine(database_url)

LocalSession = sessionmaker(bind= engine)

def get_db():
    session = LocalSession()
    
    try:
        yield session
    
    finally:
        session.close()
