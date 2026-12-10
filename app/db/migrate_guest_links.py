from pathlib import Path

from sqlalchemy import inspect
from sqlalchemy.engine import Connection

from app.db.session import engine


def migrate_guest_links(connection: Connection) -> bool:
    schema = inspect(connection)
    if not schema.has_table("links"):
        return False

    owner = next(column for column in schema.get_columns("links") if column["name"] == "user_id")
    if owner["nullable"]:
        return False

    migration = Path(__file__).resolve().parents[2] / "migrations" / "001_guest_links.sql"
    connection.exec_driver_sql(migration.read_text(encoding="utf-8"))
    return True


if __name__ == "__main__":
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
        migrated = migrate_guest_links(connection)
    print("Guest link schema migrated." if migrated else "Guest link schema migration not required.")
