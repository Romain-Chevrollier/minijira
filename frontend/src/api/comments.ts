import { checkResponse, readJson } from './http'

// Types alignés sur les schémas du backend (backend/app/schemas.py)

/** Commentaire renvoyé par l'API (CommentRead). */
export interface Comment {
  id: number
  ticket_id: number
  /** Texte simple : les retours à la ligne sont gardés. */
  body: string
  created_at: string
  /** null tant que le commentaire n'a jamais été modifié. */
  updated_at: string | null
}

/** Longueur maximale d'un commentaire, la même que dans l'API. */
export const COMMENT_MAX_LENGTH = 5000

/** Commentaires d'un ticket, du plus récent au plus ancien (tri fait par l'API). */
export async function fetchComments(ticketId: number): Promise<Comment[]> {
  const response = await fetch(`/api/tickets/${ticketId}/comments`)
  return readJson<Comment[]>(response, 'au chargement des commentaires')
}

/** Ajoute un commentaire au ticket et renvoie le commentaire enregistré. */
export async function createComment(ticketId: number, body: string): Promise<Comment> {
  const response = await fetch(`/api/tickets/${ticketId}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  })
  return readJson<Comment>(response, "à l'ajout du commentaire")
}

/** Remplace le texte d'un commentaire et renvoie le commentaire à jour (updated_at rempli). */
export async function updateComment(id: number, body: string): Promise<Comment> {
  const response = await fetch(`/api/comments/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  })
  return readJson<Comment>(response, 'à la modification du commentaire')
}

/** Supprime définitivement un commentaire. L'API ne renvoie aucun contenu (204). */
export async function deleteComment(id: number): Promise<void> {
  const response = await fetch(`/api/comments/${id}`, { method: 'DELETE' })
  await checkResponse(response, 'à la suppression du commentaire')
}
