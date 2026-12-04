from datetime import datetime

import pytest
from sqlalchemy import func, select

from app.models import Comment


def create_ticket(client):
    return client.post("/tickets", json={"title": "Corriger le login"}).json()


def add_comment(client, ticket_id, body="Premier essai"):
    return client.post(f"/tickets/{ticket_id}/comments", json={"body": body})


def comments_of(client, ticket_id):
    return client.get(f"/tickets/{ticket_id}/comments").json()


def test_add_comment_returns_201_and_comment(client):
    ticket = create_ticket(client)

    response = add_comment(client, ticket["id"])

    assert response.status_code == 201
    body = response.json()
    assert isinstance(body["id"], int)
    assert body["ticket_id"] == ticket["id"]
    assert body["body"] == "Premier essai"
    datetime.fromisoformat(body["created_at"])  # lève une erreur si pas ISO 8601
    assert body["updated_at"] is None


def test_comments_are_listed_newest_first(client):
    ticket = create_ticket(client)
    for body in ["Un", "Deux", "Trois"]:
        add_comment(client, ticket["id"], body)

    bodies = [comment["body"] for comment in comments_of(client, ticket["id"])]

    assert bodies == ["Trois", "Deux", "Un"]


def test_list_only_returns_comments_of_the_ticket(client):
    ticket = create_ticket(client)
    other = create_ticket(client)
    add_comment(client, ticket["id"], "Le mien")
    add_comment(client, other["id"], "L'autre")

    bodies = [comment["body"] for comment in comments_of(client, ticket["id"])]

    assert bodies == ["Le mien"]


def test_ticket_without_comments_returns_empty_list(client):
    ticket = create_ticket(client)

    response = client.get(f"/tickets/{ticket['id']}/comments")

    assert response.status_code == 200
    assert response.json() == []


def test_text_keeps_inner_line_breaks_and_loses_outer_spaces(client):
    ticket = create_ticket(client)

    response = add_comment(client, ticket["id"], "  Ligne 1\n\nLigne 2\n  ")

    assert response.json()["body"] == "Ligne 1\n\nLigne 2"


@pytest.mark.parametrize("body", ["", "   ", "\n\t\n", "x" * 5001])
def test_empty_blank_or_too_long_text_returns_422(client, body):
    ticket = create_ticket(client)

    response = add_comment(client, ticket["id"], body)

    assert response.status_code == 422
    assert comments_of(client, ticket["id"]) == []


def test_text_of_5000_characters_is_accepted(client):
    ticket = create_ticket(client)

    response = add_comment(client, ticket["id"], "x" * 5000)

    assert response.status_code == 201


def test_missing_text_returns_422(client):
    ticket = create_ticket(client)

    response = client.post(f"/tickets/{ticket['id']}/comments", json={})

    assert response.status_code == 422


def test_unknown_ticket_returns_404(client):
    assert client.get("/tickets/999999/comments").status_code == 404
    assert add_comment(client, 999999).status_code == 404


def test_update_changes_text_and_sets_update_date(client):
    ticket = create_ticket(client)
    comment = add_comment(client, ticket["id"]).json()

    response = client.patch(
        f"/comments/{comment['id']}", json={"body": "  Texte corrigé\nsuite "}
    )

    assert response.status_code == 200
    body = response.json()
    assert body["body"] == "Texte corrigé\nsuite"
    assert body["created_at"] == comment["created_at"]
    datetime.fromisoformat(body["updated_at"])
    assert comments_of(client, ticket["id"]) == [body]


def test_update_ignores_other_fields(client):
    ticket = create_ticket(client)
    other = create_ticket(client)
    comment = add_comment(client, ticket["id"]).json()

    response = client.patch(
        f"/comments/{comment['id']}",
        json={"body": "Corrigé", "ticket_id": other["id"], "id": 42},
    )

    assert response.json()["id"] == comment["id"]
    assert response.json()["ticket_id"] == ticket["id"]


@pytest.mark.parametrize("payload", [{}, {"body": ""}, {"body": "  "}, {"body": None}])
def test_update_with_empty_text_returns_422_and_changes_nothing(client, payload):
    ticket = create_ticket(client)
    comment = add_comment(client, ticket["id"]).json()

    response = client.patch(f"/comments/{comment['id']}", json=payload)

    assert response.status_code == 422
    assert comments_of(client, ticket["id"]) == [comment]


def test_update_unknown_comment_returns_404(client):
    response = client.patch("/comments/999999", json={"body": "Texte"})

    assert response.status_code == 404


def test_delete_removes_only_that_comment(client):
    ticket = create_ticket(client)
    kept = add_comment(client, ticket["id"], "Gardé").json()
    removed = add_comment(client, ticket["id"], "Supprimé").json()

    response = client.delete(f"/comments/{removed['id']}")

    assert response.status_code == 204
    assert comments_of(client, ticket["id"]) == [kept]


def test_delete_unknown_comment_returns_404(client):
    assert client.delete("/comments/999999").status_code == 404


def test_deleting_ticket_deletes_its_comments(client, db_session):
    ticket = create_ticket(client)
    other = create_ticket(client)
    add_comment(client, ticket["id"])
    add_comment(client, ticket["id"])
    add_comment(client, other["id"])

    client.delete(f"/tickets/{ticket['id']}")

    def count(ticket_id):
        return db_session.scalar(
            select(func.count()).where(Comment.ticket_id == ticket_id)
        )

    assert count(ticket["id"]) == 0
    assert count(other["id"]) == 1


def test_moved_ticket_keeps_its_comments(client):
    ticket = create_ticket(client)
    comment = add_comment(client, ticket["id"]).json()
    maison = client.post("/projects", json={"name": "Maison", "key": "MAISON"}).json()

    moved = client.patch(f"/tickets/{ticket['id']}", json={"project_id": maison["id"]})

    assert moved.json()["key"].startswith("MAISON-")
    assert comments_of(client, ticket["id"]) == [comment]
