from sqlalchemy import text
from sqlalchemy.engine import make_url

from app.db import make_engine


def test_database_connection(db_engine):
    with db_engine.connect() as connection:
        result = connection.execute(text("SELECT 1"))

        assert result.scalar() == 1


def test_engine_reconnects_after_database_restart(db_engine, make_database):
    """PostgreSQL redémarré : la requête suivante réussit, sans erreur 500."""
    url = make_database(revision=None)
    engine = make_engine(url)
    with engine.connect() as connection:
        connection.execute(text("SELECT 1"))
    # La connexion est rendue au pool, ouverte. Comme lors d'un redémarrage de
    # PostgreSQL, on coupe toutes les connexions à cette base.
    with db_engine.connect() as admin:
        admin.execute(
            text(
                "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                "WHERE datname = :name AND pid <> pg_backend_pid()"
            ),
            {"name": make_url(url).database},
        )
        admin.commit()

    with engine.connect() as connection:
        assert connection.execute(text("SELECT 1")).scalar() == 1
    engine.dispose()
