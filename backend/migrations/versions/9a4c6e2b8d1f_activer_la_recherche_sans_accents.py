"""activer la recherche sans accents

Installe l'extension `unaccent` de PostgreSQL (livrée avec l'image officielle) :
la recherche de tickets s'en sert pour que « ete » trouve « Été ». Aucune donnée
ne change.

Revision ID: 9a4c6e2b8d1f
Revises: 5c1e9b3d7a2f
Create Date: 2026-12-07 19:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "9a4c6e2b8d1f"
down_revision: str | Sequence[str] | None = "5c1e9b3d7a2f"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("CREATE EXTENSION IF NOT EXISTS unaccent")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("DROP EXTENSION IF EXISTS unaccent")
