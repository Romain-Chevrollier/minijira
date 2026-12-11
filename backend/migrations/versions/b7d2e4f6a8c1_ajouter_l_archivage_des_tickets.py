"""ajouter l'archivage des tickets

Ajoute la date d'archivage des tickets, vide pour tous les tickets existants : aucun
n'est archivé. Une date plutôt qu'un simple oui/non, pour une future page
« historique ».

Le retour en arrière supprime la colonne : les tickets archivés redeviennent
visibles sur le board (leurs dates d'archivage restent dans les sauvegardes faites
avant).

Revision ID: b7d2e4f6a8c1
Revises: 9a4c6e2b8d1f
Create Date: 2026-12-11 17:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b7d2e4f6a8c1"
down_revision: str | Sequence[str] | None = "9a4c6e2b8d1f"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "tickets",
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("tickets", "archived_at")
