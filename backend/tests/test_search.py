from datetime import UTC, datetime

import pytest
from sqlalchemy import update

from app.models import Ticket


def create_ticket(client, title="Un ticket", **fields):
    response = client.post("/tickets", json={"title": title, **fields})
    assert response.status_code == 201
    return response.json()


def search(client, q):
    return client.get("/tickets/search", params={"q": q})


def titles(response):
    assert response.status_code == 200
    return [ticket["title"] for ticket in response.json()]


def set_created_at(db_session, ticket, day):
    db_session.execute(
        update(Ticket)
        .where(Ticket.id == ticket["id"])
        .values(created_at=datetime(2026, 12, day, tzinfo=UTC))
    )
    db_session.flush()


def test_finds_text_in_title_and_description(client):
    create_ticket(client, "Réparer le vélo")
    create_ticket(client, "Courses", description="Pneus pour le vélo")
    create_ticket(client, "Sans rapport")

    assert sorted(titles(search(client, "vélo"))) == ["Courses", "Réparer le vélo"]


def test_finds_ticket_by_key(client):
    ticket = create_ticket(client, "Premier")

    response = search(client, ticket["key"])

    assert response.json() == [ticket]


def test_searches_all_projects(client):
    maison = client.post("/projects", json={"name": "Maison", "key": "MAISON"}).json()
    create_ticket(client, "Peindre la cuisine", project_id=maison["id"])
    create_ticket(client, "Ranger la cuisine")

    assert sorted(titles(search(client, "cuisine"))) == [
        "Peindre la cuisine",
        "Ranger la cuisine",
    ]
    assert titles(search(client, "maison-1")) == ["Peindre la cuisine"]


@pytest.mark.parametrize(
    ("q", "title"),
    [
        ("ete", "Été à la mer"),
        ("ÉTÉ", "ete a la mer"),
        ("noel", "Préparer Noël"),
        ("COEUR", "Œuvre de cœur"),
        ("perso-1", "Premier ticket"),
    ],
)
def test_ignores_case_and_accents(client, q, title):
    create_ticket(client, title)

    assert titles(search(client, q)) == [title]


def test_spaces_around_the_text_are_ignored(client):
    create_ticket(client, "Réparer le vélo")

    assert titles(search(client, "  vélo  ")) == ["Réparer le vélo"]


def test_newest_tickets_come_first(client, db_session):
    old = create_ticket(client, "Vélo ancien")
    new = create_ticket(client, "Vélo récent")
    middle = create_ticket(client, "Vélo moyen")
    set_created_at(db_session, old, 1)
    set_created_at(db_session, new, 3)
    set_created_at(db_session, middle, 2)

    assert titles(search(client, "vélo")) == [
        "Vélo récent",
        "Vélo moyen",
        "Vélo ancien",
    ]


def test_exact_key_comes_first(client):
    # PERSO-1 à PERSO-11 : « perso-1 » se trouve aussi dans PERSO-10 et PERSO-11
    tickets = [create_ticket(client, f"Ticket {n}") for n in range(1, 12)]

    keys = [ticket["key"] for ticket in search(client, "perso-1").json()]

    assert keys == ["PERSO-1", "PERSO-11", "PERSO-10"]
    assert tickets[0]["key"] == "PERSO-1"


def test_results_are_limited_to_50(client):
    for n in range(55):
        create_ticket(client, f"Vélo {n}")

    assert len(search(client, "vélo").json()) == 50


def test_no_match_returns_empty_list(client):
    create_ticket(client, "Réparer le vélo")

    assert search(client, "voiture").json() == []


@pytest.mark.parametrize(("q", "expected"), [("0%", "Remise 50%"), ("a_b", "a_b")])
def test_percent_and_underscore_are_searched_literally(client, q, expected):
    # Pour PostgreSQL, % et _ sont des jokers : tapés, ils sont cherchés tels quels
    create_ticket(client, "Remise 50%")
    create_ticket(client, "Remise 500")
    create_ticket(client, "a_b")
    create_ticket(client, "axb")

    assert titles(search(client, q)) == [expected]


def test_comments_are_not_searched(client):
    ticket = create_ticket(client, "Sans rapport")
    client.post(f"/tickets/{ticket['id']}/comments", json={"body": "Penser au vélo"})

    assert search(client, "vélo").json() == []


@pytest.mark.parametrize("q", ["", "a", "   ", "  a  ", "a" * 201])
def test_too_short_or_too_long_text_returns_422(client, q):
    assert search(client, q).status_code == 422


def test_missing_text_returns_422(client):
    assert client.get("/tickets/search").status_code == 422


def test_ticket_routes_still_work(client):
    ticket = create_ticket(client)

    # « search » n'est pas pris pour un identifiant de ticket, et inversement
    assert client.get(f"/tickets/{ticket['id']}").json() == ticket
    assert client.get("/tickets/abc").status_code == 422
