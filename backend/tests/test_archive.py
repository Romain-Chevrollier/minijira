from datetime import datetime

import pytest


def create_ticket(client, title="Corriger le login"):
    return client.post("/tickets", json={"title": title}).json()


def archive(client, ticket_id):
    return client.post(f"/tickets/{ticket_id}/archive")


def unarchive(client, ticket_id):
    return client.post(f"/tickets/{ticket_id}/unarchive")


def test_new_ticket_is_not_archived(client):
    ticket = create_ticket(client)

    assert ticket["archived_at"] is None


@pytest.mark.parametrize("status", ["todo", "in_progress", "done"])
def test_archive_ticket_whatever_its_status(client, status):
    ticket = create_ticket(client)
    client.patch(f"/tickets/{ticket['id']}", json={"status": status})

    response = archive(client, ticket["id"])

    assert response.status_code == 200
    body = response.json()
    datetime.fromisoformat(body["archived_at"])  # lève une erreur si pas ISO 8601
    assert body["status"] == status


def test_archiving_twice_is_not_an_error_and_keeps_the_first_date(client):
    ticket = create_ticket(client)
    first = archive(client, ticket["id"]).json()

    response = archive(client, ticket["id"])

    assert response.status_code == 200
    assert response.json()["archived_at"] == first["archived_at"]


def test_archived_ticket_leaves_the_list(client):
    kept = create_ticket(client, "Garder")
    archived = create_ticket(client, "Archiver")

    archive(client, archived["id"])

    ids = [ticket["id"] for ticket in client.get("/tickets").json()]
    assert ids == [kept["id"]]


def test_archived_ticket_stays_readable_by_id(client):
    ticket = create_ticket(client)
    archive(client, ticket["id"])

    response = client.get(f"/tickets/{ticket['id']}")

    assert response.status_code == 200
    assert response.json()["archived_at"] is not None


def test_archived_ticket_is_found_by_search_and_marked(client):
    archived = create_ticket(client, "Ranger le grenier")
    other = create_ticket(client, "Ranger la cave")
    archive(client, archived["id"])

    results = client.get("/tickets/search", params={"q": "ranger"}).json()

    archived_by_id = {ticket["id"]: ticket["archived_at"] for ticket in results}
    assert archived_by_id[archived["id"]] is not None
    assert archived_by_id[other["id"]] is None


def test_archived_ticket_comments_stay_readable(client):
    ticket = create_ticket(client)
    client.post(f"/tickets/{ticket['id']}/comments", json={"body": "Noté"})
    archive(client, ticket["id"])

    response = client.get(f"/tickets/{ticket['id']}/comments")

    assert response.status_code == 200
    assert [comment["body"] for comment in response.json()] == ["Noté"]


def test_unarchive_puts_ticket_back_with_its_status(client):
    ticket = create_ticket(client)
    client.patch(f"/tickets/{ticket['id']}", json={"status": "in_progress"})
    archive(client, ticket["id"])

    response = unarchive(client, ticket["id"])

    assert response.status_code == 200
    assert response.json()["archived_at"] is None
    listed = client.get("/tickets").json()
    assert [(t["id"], t["status"]) for t in listed] == [(ticket["id"], "in_progress")]


def test_unarchiving_a_ticket_that_is_not_archived_is_not_an_error(client):
    ticket = create_ticket(client)

    response = unarchive(client, ticket["id"])

    assert response.status_code == 200
    assert response.json()["archived_at"] is None


def test_unarchived_ticket_can_be_modified_again(client):
    ticket = create_ticket(client)
    archive(client, ticket["id"])
    unarchive(client, ticket["id"])

    response = client.patch(f"/tickets/{ticket['id']}", json={"title": "Nouveau"})

    assert response.status_code == 200
    assert response.json()["title"] == "Nouveau"


@pytest.mark.parametrize("action", [archive, unarchive])
def test_archive_unknown_ticket_returns_404(client, action):
    response = action(client, 999999)

    assert response.status_code == 404
    assert response.json() == {"detail": "Ticket introuvable"}


@pytest.mark.parametrize(
    "changes",
    [
        {"title": "Nouveau titre"},
        {"description": "Autre chose"},
        {"priority": "high"},
        {"status": "done"},
    ],
    ids=["titre", "description", "priorité", "statut"],
)
def test_archived_ticket_cannot_be_modified(client, changes):
    ticket = create_ticket(client)
    archive(client, ticket["id"])

    response = client.patch(f"/tickets/{ticket['id']}", json=changes)

    assert response.status_code == 409
    assert response.json() == {
        "detail": f"Le ticket {ticket['key']} est archivé : "
        "désarchivez-le pour le modifier"
    }
    after = client.get(f"/tickets/{ticket['id']}").json()
    assert {field: after[field] for field in changes} == {
        field: ticket[field] for field in changes
    }


def test_archived_ticket_cannot_be_moved(client):
    ticket = create_ticket(client)
    other = client.post("/projects", json={"name": "Maison", "key": "MAISON"}).json()
    archive(client, ticket["id"])

    response = client.patch(
        f"/tickets/{ticket['id']}", json={"project_id": other["id"]}
    )

    assert response.status_code == 409
    assert client.get(f"/tickets/{ticket['id']}").json()["key"] == ticket["key"]


def test_archived_ticket_cannot_be_deleted(client):
    ticket = create_ticket(client)
    archive(client, ticket["id"])

    response = client.delete(f"/tickets/{ticket['id']}")

    assert response.status_code == 409
    assert client.get(f"/tickets/{ticket['id']}").status_code == 200


def test_archived_ticket_cannot_be_commented(client):
    ticket = create_ticket(client)
    archive(client, ticket["id"])

    response = client.post(f"/tickets/{ticket['id']}/comments", json={"body": "Oups"})

    assert response.status_code == 409
    assert client.get(f"/tickets/{ticket['id']}/comments").json() == []


def test_comments_of_archived_ticket_cannot_be_edited_or_deleted(client):
    ticket = create_ticket(client)
    comment = client.post(
        f"/tickets/{ticket['id']}/comments", json={"body": "Noté"}
    ).json()
    archive(client, ticket["id"])

    edited = client.patch(f"/comments/{comment['id']}", json={"body": "Changé"})
    deleted = client.delete(f"/comments/{comment['id']}")

    assert edited.status_code == 409
    assert deleted.status_code == 409
    comments = client.get(f"/tickets/{ticket['id']}/comments").json()
    assert [c["body"] for c in comments] == ["Noté"]
