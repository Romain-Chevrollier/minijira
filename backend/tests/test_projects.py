"""Projets des tickets : clé PERSO-12, choix du projet, déplacement, numéros jamais
réutilisés."""

import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime

import pytest
from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import Session

from app.models import Project, Ticket, TicketPriority, TicketStatus
from app.numbering import move_to_project, next_ticket_number


def create_ticket(client, **fields):
    return client.post("/tickets", json={"title": "Un ticket", **fields})


def add_project(db_session, key, name="Maison", created_at=None):
    project = Project(name=name, key=key)
    if created_at is not None:
        project.created_at = created_at
    db_session.add(project)
    db_session.flush()
    return project


def test_ticket_has_project_number_and_key(client):
    body = create_ticket(client).json()

    assert body["number"] == 1
    assert body["key"] == "PERSO-1"
    assert body["project"] == {
        "id": body["project"]["id"],
        "key": "PERSO",
        "name": "Personnel",
    }


def test_numbers_follow_each_other(client):
    keys = [create_ticket(client).json()["key"] for _ in range(3)]

    assert keys == ["PERSO-1", "PERSO-2", "PERSO-3"]


def test_list_and_detail_return_the_key(client):
    ticket = create_ticket(client).json()

    assert client.get("/tickets").json()[0]["key"] == "PERSO-1"
    detail = client.get(f"/tickets/{ticket['id']}").json()
    assert detail["key"] == "PERSO-1"
    assert detail["project"]["name"] == "Personnel"


def test_number_of_deleted_ticket_is_never_reused(client):
    create_ticket(client)
    last = create_ticket(client).json()
    client.delete(f"/tickets/{last['id']}")

    assert create_ticket(client).json()["key"] == "PERSO-3"


def test_ticket_can_be_created_in_given_project(client, db_session):
    maison = add_project(db_session, "MAISON")
    create_ticket(client)

    body = create_ticket(client, project_id=maison.id).json()

    assert body["key"] == "MAISON-1"
    assert body["project"] == {"id": maison.id, "key": "MAISON", "name": "Maison"}
    assert create_ticket(client).json()["key"] == "PERSO-2"


def test_unknown_project_returns_422(client):
    response = create_ticket(client, project_id=999999)

    assert response.status_code == 422
    assert client.get("/tickets").json() == []


def test_without_project_the_oldest_is_used(client, db_session):
    add_project(db_session, "ANCIEN", "Ancien", datetime(2000, 1, 1, tzinfo=UTC))

    assert create_ticket(client).json()["key"] == "ANCIEN-1"


def test_without_any_project_returns_422(client, db_session):
    db_session.execute(delete(Project))

    response = create_ticket(client)

    assert response.status_code == 422


def move_ticket(client, ticket_id, project_id, **fields):
    return client.patch(
        f"/tickets/{ticket_id}", json={"project_id": project_id, **fields}
    )


def test_update_ignores_number_and_key(client):
    created = create_ticket(client).json()

    response = client.patch(
        f"/tickets/{created['id']}",
        json={"title": "Renommé", "number": 9, "key": "X-9"},
    )

    body = response.json()
    assert (body["title"], body["key"]) == ("Renommé", "PERSO-1")


def test_moved_ticket_gets_next_number_of_new_project(client, db_session):
    maison = add_project(db_session, "MAISON")
    for _ in range(4):
        create_ticket(client, project_id=maison.id)
    ticket = [create_ticket(client).json() for _ in range(3)][-1]
    assert ticket["key"] == "PERSO-3"

    response = move_ticket(client, ticket["id"], maison.id)

    assert response.status_code == 200
    body = response.json()
    assert (body["id"], body["number"], body["key"]) == (ticket["id"], 5, "MAISON-5")
    assert body["project"] == {"id": maison.id, "key": "MAISON", "name": "Maison"}
    # L'identifiant interne ne change pas : la même adresse donne la nouvelle clé
    assert client.get(f"/tickets/{ticket['id']}").json()["key"] == "MAISON-5"


def test_move_can_change_other_fields_at_the_same_time(client, db_session):
    maison = add_project(db_session, "MAISON")
    ticket = create_ticket(client).json()

    body = move_ticket(client, ticket["id"], maison.id, title="Rangé").json()

    assert (body["title"], body["key"]) == ("Rangé", "MAISON-1")


def test_ticket_counts_follow_the_move(client, db_session):
    maison = add_project(db_session, "MAISON")
    ticket = create_ticket(client).json()

    move_ticket(client, ticket["id"], maison.id)

    counts = {p["key"]: p["ticket_count"] for p in client.get("/projects").json()}
    assert counts == {"PERSO": 0, "MAISON": 1}


def test_old_number_is_never_reused_after_move(client, db_session):
    maison = add_project(db_session, "MAISON")
    ticket = create_ticket(client).json()

    move_ticket(client, ticket["id"], maison.id)

    assert create_ticket(client).json()["key"] == "PERSO-2"
    # Revenir dans PERSO donne un nouveau numéro, pas l'ancien PERSO-1
    back = move_ticket(client, ticket["id"], ticket["project"]["id"]).json()
    assert back["key"] == "PERSO-3"


def test_move_to_same_project_keeps_the_key(client):
    ticket = create_ticket(client).json()

    body = move_ticket(client, ticket["id"], ticket["project"]["id"]).json()

    assert body["key"] == "PERSO-1"
    # Aucun numéro consommé
    assert create_ticket(client).json()["key"] == "PERSO-2"


@pytest.mark.parametrize("project_id", [999999, None])
def test_move_to_unknown_or_null_project_returns_422_and_changes_nothing(
    client, project_id
):
    ticket = create_ticket(client).json()

    response = move_ticket(client, ticket["id"], project_id, title="Renommé")

    assert response.status_code == 422
    detail = client.get(f"/tickets/{ticket['id']}").json()
    assert (detail["title"], detail["key"]) == (ticket["title"], "PERSO-1")


def test_number_survives_project_deletion_and_recreation(db_session):
    maison = add_project(db_session, "MAISON")
    assert next_ticket_number(db_session, "MAISON") == 1
    assert next_ticket_number(db_session, "MAISON") == 2
    db_session.delete(maison)
    db_session.flush()

    add_project(db_session, "MAISON", "Maison, le retour")

    assert next_ticket_number(db_session, "MAISON") == 3


def test_cancelled_creation_does_not_consume_a_number(db_session):
    savepoint = db_session.begin_nested()
    assert next_ticket_number(db_session, "PERSO") == 1
    savepoint.rollback()

    assert next_ticket_number(db_session, "PERSO") == 1


def test_simultaneous_creations_never_share_a_number(make_database):
    # Vraies connexions séparées, sur une base jetable migrée
    engine = create_engine(make_database())

    def create_in_other_session():
        with Session(engine) as session:
            number = next_ticket_number(session, "PERSO")
            session.commit()
            return number

    try:
        with Session(engine) as first, ThreadPoolExecutor(max_workers=1) as pool:
            assert next_ticket_number(first, "PERSO") == 1
            # La seconde création attend que la première soit terminée...
            second = pool.submit(create_in_other_session)
            time.sleep(0.5)
            assert not second.done()
            first.commit()
            # ...puis reçoit le numéro suivant
            assert second.result(timeout=10) == 2
    finally:
        engine.dispose()


def test_simultaneous_moves_never_share_a_number(make_database):
    # Deux tickets de PERSO, déplacés vers MAISON par deux connexions séparées
    engine = create_engine(make_database())

    def add_tickets():
        with Session(engine) as setup:
            perso = setup.scalars(select(Project).where(Project.key == "PERSO")).one()
            maison = Project(name="Maison", key="MAISON")
            tickets = [
                Ticket(
                    title=f"Ticket {n}",
                    priority=TicketPriority.MEDIUM,
                    status=TicketStatus.TODO,
                    project=perso,
                    number=next_ticket_number(setup, "PERSO"),
                )
                for n in (1, 2)
            ]
            setup.add_all([maison, *tickets])
            setup.commit()
            return maison.id, tickets[0].id, tickets[1].id

    def move(session, ticket_id):
        ticket = session.get(Ticket, ticket_id)
        move_to_project(session, ticket, session.get(Project, maison_id))
        return ticket.number

    def move_in_other_session():
        with Session(engine) as session:
            number = move(session, second_id)
            session.commit()
            return number

    try:
        maison_id, first_id, second_id = add_tickets()
        with Session(engine) as first, ThreadPoolExecutor(max_workers=1) as pool:
            assert move(first, first_id) == 1
            # Le second déplacement attend que le premier soit terminé...
            second = pool.submit(move_in_other_session)
            time.sleep(0.5)
            assert not second.done()
            first.commit()
            # ...puis reçoit le numéro suivant
            assert second.result(timeout=10) == 2
    finally:
        engine.dispose()
