from sqlalchemy import update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import Project, ProjectCounter, Ticket


def next_ticket_number(db: Session, project_key: str) -> int:
    """Réserve le numéro suivant pour un projet, dans la transaction en cours.

    L'UPDATE verrouille la ligne du compteur jusqu'à la fin de la transaction :
    deux créations simultanées attendent leur tour et ne reçoivent jamais le même
    numéro. Si la transaction est annulée, le numéro n'est pas consommé.
    """
    db.execute(
        insert(ProjectCounter)
        .values(key=project_key, last_number=0)
        .on_conflict_do_nothing(index_elements=["key"])
    )
    return db.execute(
        update(ProjectCounter)
        .where(ProjectCounter.key == project_key)
        .values(last_number=ProjectCounter.last_number + 1)
        .returning(ProjectCounter.last_number)
    ).scalar_one()


def move_to_project(db: Session, ticket: Ticket, project: Project) -> None:
    """Range le ticket dans un autre projet, avec le numéro suivant de ce projet.

    PERSO-3 devient MAISON-5 : le numéro 3 n'est jamais redonné dans PERSO, car le
    compteur ne recule pas. Vers le même projet, rien ne change.
    """
    if project.id == ticket.project_id:
        return
    # Numéro réservé avant de toucher au ticket : la requête du compteur enregistre
    # les changements en attente, et MAISON-3 avec l'ancien numéro existe peut-être
    number = next_ticket_number(db, project.key)
    ticket.project = project
    ticket.number = number
