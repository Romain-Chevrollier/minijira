"""Sauvegarde automatique, sur des bases jetables créées puis supprimées ici.

Les tests qui créent de vraies sauvegardes ont besoin de pg_dump (version 17) : ils
tournent dans Docker (`docker compose run --rm backend-tests`), en local comme en CI.
"""

import threading
import time
from datetime import datetime, timedelta

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from app.config import settings
from scripts import autobackup
from scripts.autobackup import (
    STATE_FILE,
    backup_if_changed,
    fingerprint,
    prune,
    remove_leftovers,
    watch,
)
from scripts.backups import restore_backup
from tests.test_backups import add_ticket, tickets

NOW = datetime(2026, 12, 7, 18, 0, 0)


def execute(url, sql):
    engine = create_engine(url)
    with engine.begin() as connection:
        connection.execute(text(sql))
    engine.dispose()


def dump_files(directory):
    return sorted(p.name for p in directory.glob("*.dump"))


# --- Détection des changements --------------------------------------------------


def test_fingerprint_changes_only_when_data_changes(make_database):
    url = make_database()
    before = fingerprint(url)

    assert fingerprint(url) == before

    add_ticket(url, "Nouveau")
    created = fingerprint(url)
    assert created != before

    execute(url, "UPDATE tickets SET status = 'done'")
    assert fingerprint(url) != created


def test_fingerprint_sees_schema_changes(make_database):
    url = make_database()
    before = fingerprint(url)

    # Une migration qui ajoute une colonne, même vide
    execute(url, "ALTER TABLE tickets ADD COLUMN essai text")

    assert fingerprint(url) != before


def test_fingerprint_leaves_no_connection_open(make_database):
    url = make_database()
    name = make_url(url).database

    fingerprint(url)

    # Aucune connexion ne reste ouverte, donc aucun verrou : une restauration
    # (qui supprime et recrée les tables) n'est jamais bloquée par la vérification
    engine = create_engine(url)
    with engine.connect() as connection:
        others = connection.execute(
            text(
                "SELECT count(*) FROM pg_stat_activity "
                "WHERE datname = :name AND pid <> pg_backend_pid()"
            ),
            {"name": name},
        ).scalar_one()
    engine.dispose()
    assert others == 0


@pytest.mark.pg_tools
def test_backs_up_only_when_something_changed(make_database, tmp_path):
    url = make_database()

    first = backup_if_changed(url, tmp_path, now=NOW)
    assert first is not None
    assert first.name == "minijira-2026-12-07-180000-auto.dump"

    # Rien n'a changé : pas de nouveau fichier, même après un redémarrage
    assert backup_if_changed(url, tmp_path, now=NOW + timedelta(minutes=5)) is None

    add_ticket(url, "Changement")
    second = backup_if_changed(url, tmp_path, now=NOW + timedelta(minutes=10))
    assert second is not None
    assert second.name == "minijira-2026-12-07-181000-auto.dump"
    assert dump_files(tmp_path) == [first.name, second.name]


@pytest.mark.pg_tools
def test_backs_up_again_if_last_auto_backup_was_deleted(make_database, tmp_path):
    url = make_database()
    first = backup_if_changed(url, tmp_path, now=NOW)

    first.unlink()

    assert backup_if_changed(url, tmp_path, now=NOW + timedelta(minutes=5))


@pytest.mark.pg_tools
def test_backs_up_if_state_file_is_damaged(make_database, tmp_path):
    url = make_database()
    backup_if_changed(url, tmp_path, now=NOW)

    (tmp_path / STATE_FILE).write_text("{abîmé")

    assert backup_if_changed(url, tmp_path, now=NOW + timedelta(minutes=5))


@pytest.mark.pg_tools
def test_auto_backup_can_be_restored(make_database, tmp_path):
    source = make_database()
    add_ticket(source, "Sauvé automatiquement")
    backup = backup_if_changed(source, tmp_path, now=NOW)
    target = make_database()

    restore_backup(target, backup, lambda _question: True, tmp_path)

    assert [t["title"] for t in tickets(target)] == ["Sauvé automatiquement"]


# --- Échec d'une sauvegarde -----------------------------------------------------


def missing_database_url():
    url = make_url(settings.test_database_url).set(database="absente_test")
    return url.render_as_string(hide_password=False)


def test_failure_is_logged_and_deletes_nothing(tmp_path, capsys):
    # Une vieille sauvegarde auto, que le ménage supprimerait après un succès
    old = tmp_path / "minijira-2026-01-01-120000-auto.dump"
    newer = tmp_path / "minijira-2026-01-02-120000-auto.dump"
    old.write_bytes(b"x")
    newer.write_bytes(b"x")

    autobackup.attempt(missing_database_url(), tmp_path)

    assert "Erreur : la sauvegarde automatique a échoué" in capsys.readouterr().err
    assert dump_files(tmp_path) == [old.name, newer.name]


@pytest.mark.pg_tools
def test_failed_dump_leaves_no_file_and_deletes_nothing(
    make_database, tmp_path, broken_pg_dump, capsys
):
    url = make_database()
    old = tmp_path / "minijira-2026-01-01-120000-auto.dump"
    newer = tmp_path / "minijira-2026-01-02-120000-auto.dump"
    old.write_bytes(b"x")
    newer.write_bytes(b"x")
    broken_pg_dump(exit_code=1)

    autobackup.attempt(url, tmp_path)

    assert "aucun fichier n'a été créé" in capsys.readouterr().err
    assert dump_files(tmp_path) == [old.name, newer.name]
    # L'échec n'est pas noté comme une réussite : on réessaiera
    assert not (tmp_path / STATE_FILE).exists()


# --- Ménage ---------------------------------------------------------------------


def make_files(directory, *names):
    for name in names:
        (directory / name).write_bytes(b"x")


def auto(stamp: datetime) -> str:
    return f"minijira-{stamp:%Y-%m-%d-%H%M%S}-auto.dump"


def test_keeps_everything_from_the_last_24_hours(tmp_path):
    recent = [auto(NOW - timedelta(minutes=m)) for m in (0, 5, 60, 23 * 60)]
    make_files(tmp_path, *recent)

    assert prune(tmp_path, NOW) == []
    assert dump_files(tmp_path) == sorted(recent)


def test_keeps_last_backup_of_each_day_for_14_days(tmp_path):
    two_days_ago = NOW - timedelta(days=2)
    morning = auto(two_days_ago.replace(hour=9))
    evening = auto(two_days_ago.replace(hour=21))
    day_13 = auto(NOW - timedelta(days=13))
    day_14 = auto(NOW - timedelta(days=14))
    latest = auto(NOW)
    make_files(tmp_path, morning, evening, day_13, day_14, latest)

    removed = prune(tmp_path, NOW)

    assert sorted(p.name for p in removed) == sorted([morning, day_14])
    assert dump_files(tmp_path) == sorted([evening, day_13, latest])


def test_always_keeps_the_most_recent_backup(tmp_path):
    # Application arrêtée pendant un mois : la seule sauvegarde reste
    very_old = auto(NOW - timedelta(days=40))
    older = auto(NOW - timedelta(days=41))
    make_files(tmp_path, very_old, older)

    prune(tmp_path, NOW)

    assert dump_files(tmp_path) == [very_old]


def test_never_touches_other_backups(tmp_path):
    others = [
        "minijira-2025-01-01-120000.dump",
        "minijira-2025-01-01-120000-avant-restauration.dump",
        "mes-tickets.dump",
    ]
    make_files(tmp_path, *others, auto(NOW - timedelta(days=60)), auto(NOW))

    prune(tmp_path, NOW)

    assert dump_files(tmp_path) == sorted([*others, auto(NOW)])


def test_removes_leftovers_of_interrupted_auto_backups(tmp_path):
    leftover = tmp_path / f".{auto(NOW)}.en-cours"
    manual_in_progress = tmp_path / ".minijira-2026-12-07-180000.dump.en-cours"
    leftover.write_bytes(b"x")
    manual_in_progress.write_bytes(b"x")

    remove_leftovers(tmp_path)

    assert not leftover.exists()
    # Une sauvegarde manuelle peut être en cours au même moment : on n'y touche pas
    assert manual_in_progress.exists()


# --- Boucle de vérification et arrêt --------------------------------------------


def test_checks_at_start_and_once_more_when_stopping(tmp_path, monkeypatch):
    calls = []
    stop = threading.Event()

    def fake_attempt(url, directory):
        calls.append(url)
        stop.set()  # « docker compose stop » arrive pendant la première vérification

    monkeypatch.setattr(autobackup, "attempt", fake_attempt)

    watch("adresse", tmp_path, stop, interval=3600)

    # Démarrage, puis dernière vérification à l'arrêt, sans attendre l'heure
    assert calls == ["adresse", "adresse"]


def test_checks_again_after_each_interval(tmp_path, monkeypatch):
    calls = []
    stop = threading.Event()

    def fake_attempt(url, directory):
        calls.append(url)
        if len(calls) == 3:
            stop.set()

    monkeypatch.setattr(autobackup, "attempt", fake_attempt)

    watch("adresse", tmp_path, stop, interval=0.01)

    # Démarrage, une vérification après l'intervalle, puis celle de l'arrêt
    assert len(calls) == 4


@pytest.mark.pg_tools
def test_stopping_saves_pending_changes(make_database, tmp_path):
    url = make_database()
    stop = threading.Event()
    thread = threading.Thread(target=watch, args=(url, tmp_path, stop, 3600))
    thread.start()
    try:
        # Sauvegarde du démarrage
        for _ in range(100):
            if dump_files(tmp_path):
                break
            time.sleep(0.1)
        [started] = dump_files(tmp_path)
        add_ticket(url, "Modifié juste avant l'arrêt")
        # Une seconde plus tard : le nom du fichier suivant ne peut pas être déjà pris
        time.sleep(1.1)
    finally:
        stop.set()
        thread.join(timeout=30)

    files = dump_files(tmp_path)
    assert len(files) == 2
    assert files[0] == started
