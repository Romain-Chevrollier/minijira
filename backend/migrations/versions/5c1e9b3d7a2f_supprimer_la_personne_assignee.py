"""supprimer la personne assignée des tickets

MiniJira est un outil personnel, sans comptes : le champ ne sert plus. Les autres
champs des tickets ne changent pas.

Le retour en arrière recrée la colonne, vide : les noms supprimés ne reviennent
pas (ils restent dans les sauvegardes faites avant).

Revision ID: 5c1e9b3d7a2f
Revises: 8d3f5a7c2e1b
Create Date: 2026-12-07 18:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "5c1e9b3d7a2f"
down_revision: str | Sequence[str] | None = "8d3f5a7c2e1b"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.drop_column("tickets", "assignee")


def downgrade() -> None:
    """Downgrade schema."""
    op.add_column(
        "tickets", sa.Column("assignee", sa.String(length=100), nullable=True)
    )
