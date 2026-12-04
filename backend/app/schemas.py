from datetime import datetime
from typing import Annotated, Self

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from app.models import TicketPriority, TicketStatus

# Règles de validation partagées entre la création et la modification
TicketTitle = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)
]
TicketAssignee = Annotated[str | None, Field(max_length=100)]


def blank_to_none(value: object) -> object:
    """Retire les espaces autour ; une chaîne vide devient None."""
    if isinstance(value, str):
        return value.strip() or None
    return value


class TicketCreate(BaseModel):
    title: TicketTitle
    # Projet du ticket ; sans projet, le plus ancien est utilisé
    project_id: int | None = None
    description: str | None = None
    priority: TicketPriority = TicketPriority.MEDIUM
    assignee: TicketAssignee = None

    @field_validator("description", "assignee", mode="before")
    @classmethod
    def clean_optional_text(cls, value: object) -> object:
        return blank_to_none(value)


class TicketUpdate(BaseModel):
    # Tous les champs sont facultatifs : seuls ceux envoyés seront modifiés.
    # Les champs inconnus (id, created_at...) sont ignorés par Pydantic.
    title: TicketTitle | None = None
    description: str | None = None
    priority: TicketPriority | None = None
    assignee: TicketAssignee = None
    status: TicketStatus | None = None
    # Nouveau projet : le ticket y reçoit le numéro suivant (PERSO-3 -> MAISON-5)
    project_id: int | None = None

    @field_validator("title", "priority", "status", "project_id", mode="before")
    @classmethod
    def reject_null(cls, value: object) -> object:
        # Pydantic ne valide pas les valeurs par défaut : ce validateur ne
        # tourne que si le client envoie explicitement null.
        if value is None:
            raise ValueError("ce champ ne peut pas être null")
        return value

    @field_validator("description", "assignee", mode="before")
    @classmethod
    def clean_optional_text(cls, value: object) -> object:
        return blank_to_none(value)

    @model_validator(mode="after")
    def check_not_empty(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("au moins un champ modifiable doit être envoyé")
        return self


ProjectName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]
# 2 à 10 caractères : une majuscule, puis des majuscules ou des chiffres (PERSO, V2)
ProjectKey = Annotated[str, StringConstraints(pattern=r"^[A-Z][A-Z0-9]{1,9}$")]


class ProjectCreate(BaseModel):
    name: ProjectName
    key: ProjectKey


class ProjectUpdate(BaseModel):
    # Seul le nom se modifie : la clé apparaît dans les clés des tickets (PERSO-12)
    name: ProjectName

    @model_validator(mode="before")
    @classmethod
    def reject_key(cls, data: object) -> object:
        if isinstance(data, dict) and "key" in data:
            raise ValueError("la clé d'un projet ne peut pas être modifiée")
        return data


class ProjectRead(BaseModel):
    id: int
    key: str
    name: str
    created_at: datetime
    ticket_count: int


class ProjectSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    key: str
    name: str


class TicketRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    # Identifiant interne, utilisé dans les adresses (/tickets/12)
    id: int
    # Numéro dans le projet et clé lisible : 12 et PERSO-12
    number: int
    key: str
    project: ProjectSummary
    title: str
    description: str | None
    priority: TicketPriority
    assignee: str | None
    status: TicketStatus
    created_at: datetime


# Texte simple : les espaces au début et à la fin sont retirés, les retours à la
# ligne à l'intérieur sont gardés. 5 000 caractères, environ deux pages.
CommentBody = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000)
]


class CommentCreate(BaseModel):
    body: CommentBody


class CommentUpdate(BaseModel):
    # Seul le texte se modifie : un commentaire ne change pas de ticket
    body: CommentBody


class CommentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    ticket_id: int
    body: str
    created_at: datetime
    # null tant que le commentaire n'a jamais été modifié
    updated_at: datetime | None
