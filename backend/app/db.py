from collections.abc import Iterator

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import settings


def make_engine(url: str) -> Engine:
    """Connexion à PostgreSQL, qui garde ses connexions ouvertes pour les réutiliser.

    pool_pre_ping : avant de réutiliser une connexion, un petit test (SELECT 1)
    vérifie qu'elle répond encore. Après un redémarrage de PostgreSQL, les connexions
    coupées sont remplacées au lieu de faire échouer la requête (erreur 500).
    """
    return create_engine(url, pool_pre_ping=True)


engine = make_engine(settings.database_url)
SessionLocal = sessionmaker(engine)


class Base(DeclarativeBase):
    pass


def get_db() -> Iterator[Session]:
    """Dépendance FastAPI : une session par requête, fermée ensuite."""
    with SessionLocal() as session:
        yield session
