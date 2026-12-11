"""Migrations appliquées sur de vraies bases jetables, vides ou déjà remplies."""

import os
import subprocess

from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import Session

from app.numbering import next_ticket_number
from tests.databases import BACKEND_DIR, run_alembic

BEFORE_PROJECTS = "cad4a44e2c0c"
PROJECTS = BEFORE_COMMENTS = "4b7e2f9a1c3d"
BEFORE_NO_ASSIGNEE = "8d3f5a7c2e1b"
BEFORE_UNACCENT = "5c1e9b3d7a2f"
BEFORE_ARCHIVE = "9a4c6e2b8d1f"
OLD_COLUMNS = ["id", "title", "description", "priority", "status", "assignee"]

# Tickets créés avant les projets, volontairement pas dans l'ordre chronologique :
# l'id 1 est le plus récent, les id 2 et 3 ont la même date
OLD_TICKETS = [
    {
        "id": 1,
        "title": "Le plus récent",
        "description": "Détails, accents : été",
        "priority": "high",
        "status": "done",
        "assignee": "Alice",
        "created_at": "2026-11-10 09:00:00+00",
    },
    {
        "id": 2,
        "title": "Le plus ancien",
        "description": None,
        "priority": "low",
        "status": "todo",
        "assignee": None,
        "created_at": "2026-11-01 09:00:00+00",
    },
    {
        "id": 3,
        "title": "Même date, id plus grand",
        "description": None,
        "priority": "medium",
        "status": "in_progress",
        "assignee": None,
        "created_at": "2026-11-01 09:00:00+00",
    },
]


def query(url, sql):
    engine = create_engine(url)
    with engine.connect() as connection:
        rows = [tuple(row) for row in connection.execute(text(sql))]
    engine.dispose()
    return rows


def fill_with_old_tickets(url):
    engine = create_engine(url)
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO tickets "
                "(id, title, description, priority, status, assignee, created_at) "
                "VALUES (:id, :title, :description, :priority, :status, :assignee, "
                ":created_at)"
            ),
            OLD_TICKETS,
        )
        connection.execute(text("SELECT setval('tickets_id_seq', 3)"))
    engine.dispose()


def old_fields(url):
    """Tous les champs d'avant les projets, date de création comprise."""
    return query(url, f"SELECT {', '.join(OLD_COLUMNS)}, created_at FROM tickets")


def test_migration_creates_personnel_on_empty_database(make_database):
    url = make_database()

    assert query(url, "SELECT name, key FROM projects") == [("Personnel", "PERSO")]
    assert query(url, "SELECT key, last_number FROM project_counters") == [("PERSO", 0)]


def test_migration_numbers_existing_tickets_from_oldest(make_database):
    url = make_database(revision=BEFORE_PROJECTS)
    fill_with_old_tickets(url)
    before = old_fields(url)

    # Jusqu'aux projets seulement : une migration suivante supprime `assignee`
    run_alembic(url, "upgrade", PROJECTS)

    # Rien d'autre ne change : identifiants, titres, dates...
    assert sorted(old_fields(url)) == sorted(before)
    assert query(
        url,
        "SELECT tickets.id, projects.key, tickets.number FROM tickets "
        "JOIN projects ON projects.id = tickets.project_id ORDER BY tickets.id",
    ) == [(1, "PERSO", 3), (2, "PERSO", 1), (3, "PERSO", 2)]
    # Le prochain ticket prend le numéro suivant
    engine = create_engine(url)
    with Session(engine) as session:
        assert next_ticket_number(session, "PERSO") == 4
    engine.dispose()


def test_migration_can_be_undone_and_redone(make_database):
    url = make_database(revision=BEFORE_PROJECTS)
    fill_with_old_tickets(url)
    before = old_fields(url)
    run_alembic(url, "upgrade", PROJECTS)

    run_alembic(url, "downgrade", BEFORE_PROJECTS)

    assert sorted(old_fields(url)) == sorted(before)
    engine = create_engine(url)
    tables = inspect(engine).get_table_names()
    columns = [column["name"] for column in inspect(engine).get_columns("tickets")]
    engine.dispose()
    assert "projects" not in tables
    assert "project_counters" not in tables
    assert columns == [*OLD_COLUMNS, "created_at"]

    run_alembic(url, "upgrade", "head")
    assert query(url, "SELECT number FROM tickets ORDER BY id") == [(3,), (1,), (2,)]


def test_comments_migration_keeps_tickets_and_can_be_undone(make_database):
    url = make_database(revision=BEFORE_COMMENTS)
    engine = create_engine(url)
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO tickets (title, priority, status, project_id, number) "
                "SELECT 'Garder', 'low', 'todo', id, 1 FROM projects"
            )
        )
    engine.dispose()
    tickets = "SELECT id, title, number FROM tickets"
    before = query(url, tickets)

    run_alembic(url, "upgrade", "head")
    assert query(url, tickets) == before
    assert query(url, "SELECT count(*) FROM comments") == [(0,)]

    run_alembic(url, "downgrade", BEFORE_COMMENTS)
    engine = create_engine(url)
    tables = inspect(engine).get_table_names()
    engine.dispose()
    assert "comments" not in tables
    assert query(url, tickets) == before

    run_alembic(url, "upgrade", "head")
    assert query(url, "SELECT count(*) FROM comments") == [(0,)]


def ticket_columns(url):
    engine = create_engine(url)
    columns = [column["name"] for column in inspect(engine).get_columns("tickets")]
    engine.dispose()
    return columns


def test_assignee_migration_keeps_tickets_and_can_be_undone(make_database):
    url = make_database(revision=BEFORE_NO_ASSIGNEE)
    engine = create_engine(url)
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO tickets "
                "(title, description, priority, status, assignee, project_id, number) "
                "SELECT 'Garder', 'Détails : été', 'high', 'done', 'Alice', id, 1 "
                "FROM projects"
            )
        )
        connection.execute(
            text(
                "INSERT INTO comments (ticket_id, body) SELECT id, 'Noté' FROM tickets"
            )
        )
    engine.dispose()
    tickets = (
        "SELECT id, title, description, priority, status, project_id, number, "
        "created_at FROM tickets"
    )
    before = query(url, tickets)

    run_alembic(url, "upgrade", "head")
    assert "assignee" not in ticket_columns(url)
    assert query(url, tickets) == before
    assert query(url, "SELECT body FROM comments") == [("Noté",)]

    # Le retour en arrière recrée la colonne, vide : les noms ne reviennent pas
    run_alembic(url, "downgrade", BEFORE_NO_ASSIGNEE)
    assert query(url, "SELECT assignee FROM tickets") == [(None,)]
    assert query(url, tickets) == before

    run_alembic(url, "upgrade", "head")
    assert "assignee" not in ticket_columns(url)


def test_unaccent_migration_can_be_undone(make_database):
    url = make_database()
    installed = "SELECT count(*) FROM pg_extension WHERE extname = 'unaccent'"
    assert query(url, installed) == [(1,)]
    assert query(url, "SELECT unaccent('Été à Noël')") == [("Ete a Noel",)]

    run_alembic(url, "downgrade", BEFORE_UNACCENT)
    assert query(url, installed) == [(0,)]

    run_alembic(url, "upgrade", "head")
    assert query(url, installed) == [(1,)]


def test_archive_migration_keeps_tickets_unarchived_and_can_be_undone(make_database):
    url = make_database(revision=BEFORE_ARCHIVE)
    engine = create_engine(url)
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO tickets (title, priority, status, project_id, number) "
                "SELECT 'Garder', 'low', 'done', id, 1 FROM projects"
            )
        )
    engine.dispose()
    tickets = "SELECT id, title, status, project_id, number, created_at FROM tickets"
    before = query(url, tickets)

    run_alembic(url, "upgrade", "head")
    # Aucun ticket existant n'est archivé
    assert query(url, "SELECT archived_at FROM tickets") == [(None,)]
    assert query(url, tickets) == before

    run_alembic(url, "downgrade", BEFORE_ARCHIVE)
    assert "archived_at" not in ticket_columns(url)
    assert query(url, tickets) == before

    run_alembic(url, "upgrade", "head")
    assert "archived_at" in ticket_columns(url)


def test_models_match_migrations(make_database):
    url = make_database()

    # `alembic check` compare les modèles SQLAlchemy à la base migrée
    result = subprocess.run(
        ["alembic", "check"],
        cwd=BACKEND_DIR,
        env={**os.environ, "DATABASE_URL": url},
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stdout + result.stderr
