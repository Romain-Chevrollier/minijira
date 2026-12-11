from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Query
from sqlalchemy import case, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Comment, Project, Ticket, TicketStatus
from app.numbering import move_to_project, next_ticket_number
from app.schemas import (
    CommentCreate,
    CommentRead,
    CommentUpdate,
    ProjectCreate,
    ProjectRead,
    ProjectUpdate,
    TicketCreate,
    TicketRead,
    TicketUpdate,
)

app = FastAPI(title="MiniJira")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


def find_project(db: Session, project_id: int | None) -> Project:
    """Projet demandé, ou le plus ancien si aucun n'est précisé."""
    if project_id is None:
        query = select(Project).order_by(Project.created_at, Project.id).limit(1)
        project = db.scalars(query).first()
        detail = "Aucun projet : créez-en un avant d'ajouter un ticket"
    else:
        project = db.get(Project, project_id)
        detail = f"Le projet {project_id} n'existe pas"
    if project is None:
        raise HTTPException(status_code=422, detail=detail)
    return project


def get_project_or_404(db: Session, project_id: int) -> Project:
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Projet introuvable")
    return project


def count_tickets(db: Session, project_id: int) -> int:
    query = select(func.count()).select_from(Ticket)
    return db.scalar(query.where(Ticket.project_id == project_id))


def to_project_read(project: Project, ticket_count: int) -> ProjectRead:
    return ProjectRead(
        id=project.id,
        key=project.key,
        name=project.name,
        created_at=project.created_at,
        ticket_count=ticket_count,
    )


@app.get("/projects", response_model=list[ProjectRead])
def list_projects(db: Annotated[Session, Depends(get_db)]) -> list[ProjectRead]:
    # Une seule requête : chaque projet avec son nombre de tickets (0 si vide)
    rows = db.execute(
        select(Project, func.count(Ticket.id))
        .outerjoin(Ticket, Ticket.project_id == Project.id)
        .group_by(Project.id)
        .order_by(Project.created_at, Project.id)
    )
    return [to_project_read(project, count) for project, count in rows]


@app.post("/projects", status_code=201, response_model=ProjectRead)
def create_project(
    payload: ProjectCreate, db: Annotated[Session, Depends(get_db)]
) -> ProjectRead:
    project = Project(**payload.model_dump())
    db.add(project)
    try:
        db.commit()
    except IntegrityError:
        # La base garantit l'unicité de la clé, même pour deux créations simultanées
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"La clé {payload.key} est déjà utilisée par un autre projet",
        ) from None
    db.refresh(project)
    return to_project_read(project, ticket_count=0)


@app.patch("/projects/{project_id}", response_model=ProjectRead)
def update_project(
    project_id: int, payload: ProjectUpdate, db: Annotated[Session, Depends(get_db)]
) -> ProjectRead:
    project = get_project_or_404(db, project_id)
    project.name = payload.name
    db.commit()
    db.refresh(project)
    return to_project_read(project, count_tickets(db, project.id))


@app.delete("/projects/{project_id}", status_code=204)
def delete_project(project_id: int, db: Annotated[Session, Depends(get_db)]) -> None:
    project = get_project_or_404(db, project_id)
    ticket_count = count_tickets(db, project.id)
    if ticket_count > 0:
        tickets = "ticket" if ticket_count == 1 else "tickets"
        raise HTTPException(
            status_code=409,
            detail=f"Le projet {project.key} contient {ticket_count} {tickets} : "
            "déplacez-les ou supprimez-les d'abord",
        )
    if db.scalar(select(func.count()).select_from(Project)) == 1:
        raise HTTPException(
            status_code=409, detail="Impossible de supprimer le dernier projet"
        )
    # Le compteur de numéros est gardé : une clé recréée reprend sa numérotation
    db.delete(project)
    db.commit()


@app.post("/tickets", status_code=201, response_model=TicketRead)
def create_ticket(
    payload: TicketCreate, db: Annotated[Session, Depends(get_db)]
) -> Ticket:
    project = find_project(db, payload.project_id)
    ticket = Ticket(
        **payload.model_dump(exclude={"project_id"}),
        project=project,
        number=next_ticket_number(db, project.key),
        # Le statut est fixé côté serveur : un ticket commence toujours en "todo"
        status=TicketStatus.TODO,
    )
    db.add(ticket)
    db.commit()
    db.refresh(ticket)
    return ticket


@app.get("/tickets", response_model=list[TicketRead])
def list_tickets(db: Annotated[Session, Depends(get_db)]) -> list[Ticket]:
    """Tickets du board et de la Liste : les tickets archivés n'y sont pas."""
    # Du plus récent au plus ancien : l'id est croissant, donc pas d'ex-aequo
    query = select(Ticket).where(Ticket.archived_at.is_(None))
    return list(db.scalars(query.order_by(Ticket.id.desc())))


# Recherche : au moins 2 caractères, et 50 résultats au plus
SEARCH_MIN_LENGTH = 2
SEARCH_MAX_LENGTH = 200
SEARCH_LIMIT = 50


def contains_pattern(text: str) -> str:
    """Motif LIKE « contient ce texte » : % et _ tapés sont cherchés tels quels."""
    escaped = text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


# Déclarée avant /tickets/{ticket_id} : sinon « search » serait lu comme un id
@app.get("/tickets/search", response_model=list[TicketRead])
def search_tickets(
    q: Annotated[str, Query(max_length=SEARCH_MAX_LENGTH)],
    db: Annotated[Session, Depends(get_db)],
) -> list[Ticket]:
    """Tickets dont la clé, le titre ou la description contient `q`, tous projets
    confondus, archivés compris, sans tenir compte des majuscules ni des accents
    (« ete » trouve « Été »). La clé exacte vient en premier, puis du plus récent au
    plus ancien."""
    text = q.strip()
    if len(text) < SEARCH_MIN_LENGTH:
        raise HTTPException(
            status_code=422,
            detail=f"Tapez au moins {SEARCH_MIN_LENGTH} caractères pour chercher",
        )
    pattern = func.unaccent(contains_pattern(text))
    key = func.concat(Project.key, "-", Ticket.number)

    def matches(column):
        return func.unaccent(column).ilike(pattern, escape="\\")

    query = (
        select(Ticket)
        .join(Project, Ticket.project_id == Project.id)
        .where(matches(key) | matches(Ticket.title) | matches(Ticket.description))
        .order_by(
            case((func.lower(key) == text.lower(), 0), else_=1),
            Ticket.created_at.desc(),
            Ticket.id.desc(),
        )
        .limit(SEARCH_LIMIT)
    )
    return list(db.scalars(query))


def get_ticket_or_404(db: Session, ticket_id: int) -> Ticket:
    ticket = db.get(Ticket, ticket_id)
    if ticket is None:
        raise HTTPException(status_code=404, detail="Ticket introuvable")
    return ticket


def check_not_archived(ticket: Ticket) -> None:
    """Un ticket archivé est en lecture seule : 409 pour toute modification."""
    if ticket.archived_at is not None:
        raise HTTPException(
            status_code=409,
            detail=f"Le ticket {ticket.key} est archivé : "
            "désarchivez-le pour le modifier",
        )


def get_editable_ticket(db: Session, ticket_id: int) -> Ticket:
    """Ticket à modifier : 404 s'il n'existe pas, 409 s'il est archivé."""
    ticket = get_ticket_or_404(db, ticket_id)
    check_not_archived(ticket)
    return ticket


@app.get("/tickets/{ticket_id}", response_model=TicketRead)
def get_ticket(ticket_id: int, db: Annotated[Session, Depends(get_db)]) -> Ticket:
    # Archivé ou non : un ticket reste accessible par son identifiant
    return get_ticket_or_404(db, ticket_id)


@app.post("/tickets/{ticket_id}/archive", response_model=TicketRead)
def archive_ticket(ticket_id: int, db: Annotated[Session, Depends(get_db)]) -> Ticket:
    """Archive le ticket, quel que soit son statut. Déjà archivé : rien ne change,
    pas même la date d'archivage."""
    ticket = get_ticket_or_404(db, ticket_id)
    if ticket.archived_at is None:
        # Date fixée par PostgreSQL, comme celle de création
        ticket.archived_at = func.now()
        db.commit()
        db.refresh(ticket)
    return ticket


@app.post("/tickets/{ticket_id}/unarchive", response_model=TicketRead)
def unarchive_ticket(ticket_id: int, db: Annotated[Session, Depends(get_db)]) -> Ticket:
    """Remet le ticket sur le board, avec le statut qu'il avait (l'archivage n'y
    touche pas). Pas archivé : rien ne change."""
    ticket = get_ticket_or_404(db, ticket_id)
    if ticket.archived_at is not None:
        ticket.archived_at = None
        db.commit()
        db.refresh(ticket)
    return ticket


@app.patch("/tickets/{ticket_id}", response_model=TicketRead)
def update_ticket(
    ticket_id: int, payload: TicketUpdate, db: Annotated[Session, Depends(get_db)]
) -> Ticket:
    # Archivé : ni modification, ni changement de statut, ni déplacement
    ticket = get_editable_ticket(db, ticket_id)
    # exclude_unset : seuls les champs envoyés (null compris) sont appliqués
    changes = payload.model_dump(exclude_unset=True)
    # Le projet est vérifié avant toute modification : s'il n'existe pas, la
    # requête est refusée (422) sans rien changer au ticket
    project_id = changes.pop("project_id", None)
    if project_id is not None:
        move_to_project(db, ticket, find_project(db, project_id))
    for field, value in changes.items():
        setattr(ticket, field, value)
    db.commit()
    db.refresh(ticket)
    return ticket


@app.delete("/tickets/{ticket_id}", status_code=204)
def delete_ticket(ticket_id: int, db: Annotated[Session, Depends(get_db)]) -> None:
    ticket = get_editable_ticket(db, ticket_id)
    # Suppression définitive : pas de corbeille ni de suppression logique.
    # Son numéro n'est jamais réattribué (voir app/numbering.py).
    db.delete(ticket)
    db.commit()


def get_comment_or_404(db: Session, comment_id: int) -> Comment:
    comment = db.get(Comment, comment_id)
    if comment is None:
        raise HTTPException(status_code=404, detail="Commentaire introuvable")
    return comment


def get_editable_comment(db: Session, comment_id: int) -> Comment:
    """Commentaire à modifier : 404 s'il n'existe pas, 409 si son ticket est archivé."""
    comment = get_comment_or_404(db, comment_id)
    get_editable_ticket(db, comment.ticket_id)
    return comment


@app.get("/tickets/{ticket_id}/comments", response_model=list[CommentRead])
def list_comments(
    ticket_id: int, db: Annotated[Session, Depends(get_db)]
) -> list[Comment]:
    get_ticket_or_404(db, ticket_id)
    # Du plus récent au plus ancien : l'id est croissant, donc pas d'ex-aequo
    return list(
        db.scalars(
            select(Comment)
            .where(Comment.ticket_id == ticket_id)
            .order_by(Comment.id.desc())
        )
    )


@app.post("/tickets/{ticket_id}/comments", status_code=201, response_model=CommentRead)
def create_comment(
    ticket_id: int, payload: CommentCreate, db: Annotated[Session, Depends(get_db)]
) -> Comment:
    get_editable_ticket(db, ticket_id)
    comment = Comment(ticket_id=ticket_id, body=payload.body)
    db.add(comment)
    db.commit()
    db.refresh(comment)
    return comment


@app.patch("/comments/{comment_id}", response_model=CommentRead)
def update_comment(
    comment_id: int, payload: CommentUpdate, db: Annotated[Session, Depends(get_db)]
) -> Comment:
    comment = get_editable_comment(db, comment_id)
    comment.body = payload.body
    # Date fixée par PostgreSQL, comme celle de création
    comment.updated_at = func.now()
    db.commit()
    db.refresh(comment)
    return comment


@app.delete("/comments/{comment_id}", status_code=204)
def delete_comment(comment_id: int, db: Annotated[Session, Depends(get_db)]) -> None:
    comment = get_editable_comment(db, comment_id)
    db.delete(comment)
    db.commit()
