import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'

import { COMMENT_MAX_LENGTH, createComment, fetchComments } from '../api/comments'
import type { Comment } from '../api/comments'
import { ApiError } from '../api/tickets'
import { formatDateTime } from './labels'
import { LeaveConfirm } from './LeaveConfirm'
import { useConfirmLeave } from './useConfirmLeave'
import './TicketComments.css'

interface TicketCommentsProps {
  ticketId: number
  /**
   * Vrai pendant la suppression du ticket : la popup se ferme sans demander
   * d'abandonner le commentaire, la suppression ayant déjà été confirmée.
   */
  isTicketDeleting?: boolean
}

/** Message affiché quand l'ajout échoue, selon la réponse de l'API. */
function addErrorMessage(error: Error): string {
  if (error instanceof ApiError && error.status === 404) return "Ce ticket n'existe plus."
  if (error instanceof ApiError && error.status === 422) {
    return 'Le serveur a refusé ce texte. Vérifie-le et réessaie.'
  }
  return 'Le serveur ne répond pas. Réessaie dans un instant.'
}

/**
 * Commentaires d'un ticket, le plus récent en haut, et le champ pour en ajouter un.
 * Fermer la popup avec un commentaire en cours de saisie demande confirmation.
 */
export function TicketComments({ ticketId, isTicketDeleting = false }: TicketCommentsProps) {
  // Rangés sous le ticket : recharger ['tickets'] recharge aussi ses commentaires
  const queryKey = ['tickets', ticketId, 'comments']
  const queryClient = useQueryClient()
  const headingId = useId()
  const [draft, setDraft] = useState('')

  const query = useQuery({ queryKey, queryFn: () => fetchComments(ticketId) })

  const mutation = useMutation({
    mutationFn: (body: string) => createComment(ticketId, body),
    onSuccess: async (comment) => {
      setDraft('')
      // Le commentaire apparaît tout de suite en haut, puis la liste est rechargée
      queryClient.setQueryData<Comment[]>(queryKey, (comments) => [comment, ...(comments ?? [])])
      await queryClient.invalidateQueries({ queryKey, exact: true })
    },
  })

  const text = draft.trim()
  const { isAsking, keepEditing, leave } = useConfirmLeave(text !== '' && !isTicketDeleting)

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    // Échap pendant la question : on revient au commentaire, la popup reste ouverte
    if (isAsking && event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      keepEditing()
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (text === '' || mutation.isPending) return
    mutation.mutate(text)
  }

  let list
  if (query.isPending) {
    list = <p role="status">Chargement des commentaires…</p>
  } else if (query.isLoadingError) {
    list = (
      <div role="alert" className="ticket-dialog-error">
        <p>Impossible de charger les commentaires.</p>
        <button
          type="button"
          className="button-secondary"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          Réessayer
        </button>
      </div>
    )
  } else if (query.data.length === 0) {
    list = <p className="empty">Aucun commentaire pour l'instant.</p>
  } else {
    list = (
      <ol className="comment-list" aria-label="Commentaires du ticket">
        {query.data.map((comment) => (
          <li key={comment.id} className="comment">
            <p className="comment-meta">
              <time dateTime={comment.created_at}>{formatDateTime(comment.created_at)}</time>
            </p>
            {/* Texte simple : affiché tel quel, retours à la ligne compris */}
            <p className="comment-body">{comment.body}</p>
          </li>
        ))}
      </ol>
    )
  }

  return (
    <section className="ticket-comments" aria-labelledby={headingId} onKeyDown={handleKeyDown}>
      <h3 id={headingId}>Commentaires</h3>

      <form className="comment-form" aria-label="Ajouter un commentaire" onSubmit={handleSubmit}>
        <textarea
          aria-label="Nouveau commentaire"
          placeholder="Ajouter un commentaire…"
          rows={3}
          maxLength={COMMENT_MAX_LENGTH}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          // Pendant l'envoi, le texte ne bouge plus : c'est lui qui est enregistré
          readOnly={mutation.isPending}
        />
        {mutation.isError && (
          <p role="alert" className="form-error">
            Le commentaire n'a pas pu être ajouté. {addErrorMessage(mutation.error)}
          </p>
        )}
        {isAsking && (
          <LeaveConfirm
            label="Abandonner le commentaire"
            question="Abandonner ton commentaire ?"
            stayLabel="Continuer le commentaire"
            onStay={keepEditing}
            onLeave={leave}
          />
        )}
        <div className="form-actions">
          <button
            type="submit"
            className="button-primary"
            disabled={text === '' || mutation.isPending}
          >
            {mutation.isPending ? 'Ajout…' : 'Ajouter'}
          </button>
        </div>
      </form>

      {list}
    </section>
  )
}
