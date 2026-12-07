"""Sauvegarde automatique des tickets MiniJira.

Démarré avec le reste de l'application (`docker compose up -d`), ce service vérifie
toutes les 5 minutes si les données ont changé depuis la dernière sauvegarde
automatique et, si oui, en crée une : backups/minijira-<date>-auto.dump.
À l'arrêt (`docker compose stop` ou `down`), il fait une dernière vérification.

Ses messages : `docker compose logs autobackup`.
"""

import hashlib
import json
import os
import re
import signal
import sys
import threading
from datetime import datetime, timedelta
from pathlib import Path

from sqlalchemy import create_engine, text

from scripts.backups import (
    BACKUP_DIR,
    BACKUP_PREFIX,
    BACKUP_SUFFIX,
    count_tickets,
    create_backup,
)

INTERVAL_SECONDS = 5 * 60
AUTO_LABEL = "auto"
# Toutes les sauvegardes auto de ces dernières heures sont gardées...
KEEP_ALL_FOR = timedelta(hours=24)
# ... puis seulement la dernière de chaque jour, pendant ces jours-là
KEEP_DAILY_DAYS = 14
# Empreinte de la base au moment de la dernière sauvegarde auto (fichier caché)
STATE_FILE = ".autobackup-etat.json"

AUTO_NAME = re.compile(
    rf"^{BACKUP_PREFIX}(\d{{4}}-\d{{2}}-\d{{2}}-\d{{6}})-{AUTO_LABEL}{BACKUP_SUFFIX}$"
)


def log(message: str, error: bool = False) -> None:
    print(
        f"[{datetime.now():%Y-%m-%d %H:%M:%S}] {message}",
        file=sys.stderr if error else sys.stdout,
        flush=True,
    )


def fingerprint(database_url: str) -> str:
    """Empreinte du contenu de la base : change dès qu'une donnée ou une table change.

    Lue dans une seule transaction (photo cohérente), puis la connexion est
    refermée : aucun verrou ne reste posé, une restauration n'est jamais bloquée.
    """
    digest = hashlib.sha256()
    engine = create_engine(database_url, connect_args={"connect_timeout": 5})
    try:
        with engine.connect().execution_options(
            isolation_level="REPEATABLE READ", postgresql_readonly=True
        ) as connection:
            columns = connection.execute(
                text(
                    "SELECT table_name, column_name, data_type "
                    "FROM information_schema.columns "
                    "WHERE table_schema = 'public' "
                    "ORDER BY table_name, ordinal_position"
                )
            ).all()
            digest.update(repr(columns).encode())
            tables = sorted({row.table_name for row in columns})
            quote = connection.dialect.identifier_preparer.quote
            for table in tables:
                rows = connection.execute(
                    text(
                        "SELECT coalesce(string_agg(t::text, E'\\n' ORDER BY t::text),"
                        f" '') FROM public.{quote(table)} AS t"
                    )
                ).scalar_one()
                digest.update(f"\0{table}\0{rows}".encode())
            connection.rollback()
    finally:
        engine.dispose()
    return digest.hexdigest()


def read_state(backup_dir: Path) -> dict | None:
    try:
        return json.loads((backup_dir / STATE_FILE).read_text())
    except (OSError, ValueError):
        return None


def write_state(backup_dir: Path, empreinte: str, file_name: str) -> None:
    path = backup_dir / STATE_FILE
    partial = backup_dir / f"{STATE_FILE}.en-cours"
    partial.write_text(json.dumps({"empreinte": empreinte, "fichier": file_name}))
    partial.replace(path)


def auto_backups(backup_dir: Path) -> list[tuple[datetime, Path]]:
    """Sauvegardes automatiques du dossier, de la plus ancienne à la plus récente."""
    found = []
    for path in backup_dir.glob(f"{BACKUP_PREFIX}*-{AUTO_LABEL}{BACKUP_SUFFIX}"):
        match = AUTO_NAME.match(path.name)
        if match:
            found.append((datetime.strptime(match[1], "%Y-%m-%d-%H%M%S"), path))
    return sorted(found)


def prune(backup_dir: Path, now: datetime) -> list[Path]:
    """Supprime les sauvegardes auto devenues inutiles et renvoie leur liste.

    Gardées : toutes celles des dernières 24 h, la dernière de chaque jour des
    14 derniers jours, et toujours la plus récente. Les sauvegardes manuelles et
    `…-avant-restauration` ne sont jamais touchées.
    """
    backups = auto_backups(backup_dir)
    if not backups:
        return []
    keep = {backups[-1][1]}
    last_of_day: dict = {}
    for stamp, path in backups:
        if stamp >= now - KEEP_ALL_FOR:
            keep.add(path)
        last_of_day[stamp.date()] = path
    first_day = now.date() - timedelta(days=KEEP_DAILY_DAYS - 1)
    keep.update(path for day, path in last_of_day.items() if day >= first_day)

    removed = [path for _, path in backups if path not in keep]
    for path in removed:
        path.unlink(missing_ok=True)
    return removed


def remove_leftovers(backup_dir: Path) -> None:
    """Efface les fichiers provisoires d'une sauvegarde auto coupée en plein milieu."""
    pattern = f".{BACKUP_PREFIX}*-{AUTO_LABEL}{BACKUP_SUFFIX}.en-cours"
    for path in backup_dir.glob(pattern):
        path.unlink(missing_ok=True)


def backup_if_changed(
    database_url: str, backup_dir: Path = BACKUP_DIR, now: datetime | None = None
) -> Path | None:
    """Crée une sauvegarde auto si la base a changé, puis fait le ménage.

    Renvoie le fichier créé, ou None si rien n'a changé. Une erreur est levée telle
    quelle : dans ce cas, aucune ancienne sauvegarde n'est supprimée.
    """
    # Empreinte prise AVANT la sauvegarde : si une donnée change pendant la copie,
    # la vérification suivante verra une différence et sauvegardera de nouveau
    current = fingerprint(database_url)
    state = read_state(backup_dir)
    if (
        state is not None
        and state.get("empreinte") == current
        and (backup_dir / str(state.get("fichier"))).is_file()
    ):
        return None

    now = now or datetime.now()
    path = create_backup(database_url, backup_dir, label=AUTO_LABEL, now=now)
    write_state(backup_dir, current, path.name)
    prune(backup_dir, now)
    return path


def attempt(database_url: str, backup_dir: Path) -> None:
    """Une vérification, dont l'échec est signalé sans arrêter le service."""
    try:
        path = backup_if_changed(database_url, backup_dir)
        tickets = None if path is None else count_tickets(database_url) or 0
    except Exception as error:  # base arrêtée, disque plein... on réessaiera
        log(
            f"Erreur : la sauvegarde automatique a échoué, aucune sauvegarde n'a été "
            f"supprimée. Nouvel essai à la prochaine vérification.\n{error}",
            error=True,
        )
        return
    if path is not None:
        log(
            f"Sauvegarde automatique créée : backups/{path.name} ({tickets} ticket(s))."
        )


def watch(
    database_url: str,
    backup_dir: Path,
    stop: threading.Event,
    interval: float = INTERVAL_SECONDS,
) -> None:
    """Vérifie au démarrage, toutes les `interval` secondes, puis une dernière fois à
    l'arrêt (quand `stop` est déclenché)."""
    backup_dir.mkdir(parents=True, exist_ok=True)
    remove_leftovers(backup_dir)
    log(
        f"Sauvegarde automatique active : vérification toutes les "
        f"{interval / 60:g} minute(s), dans backups/."
    )
    attempt(database_url, backup_dir)
    while not stop.wait(interval):
        attempt(database_url, backup_dir)
    log("Arrêt demandé : dernière vérification avant de s'arrêter.")
    attempt(database_url, backup_dir)


def main() -> int:
    stop = threading.Event()
    # `docker compose stop` envoie SIGTERM : on termine proprement, sans attendre
    # la fin des 5 minutes
    for signal_number in (signal.SIGTERM, signal.SIGINT):
        signal.signal(signal_number, lambda *_: stop.set())
    watch(os.environ["DATABASE_URL"], BACKUP_DIR, stop)
    return 0


if __name__ == "__main__":
    sys.exit(main())
