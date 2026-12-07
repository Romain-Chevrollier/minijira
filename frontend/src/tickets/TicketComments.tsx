import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'

import { COMMENT_MAX_LENGTH, createComment, deleteComment, updateComment } from '../api/comments'
import type { Comment } from '../api/comments'
import { ApiError } from '../api/tickets'
import { CommentItem } from './CommentItem'
import { commentsQuery } from './commentsQuery'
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

/** Message affiché quand un enregistrement échoue, selon la réponse de l'API. */
function saveErrorMessage(error: Error, notFound: string): string {
  if (error instanceof ApiError && error.status === 404) return notFound
  if (error instanceof ApiError && error.status === 422) {
    return 'Le serveur a refusé ce texte. Vérifie-le et réessaie.'
  }
  return 'Le serveur ne répond pas. Réessaie dans un instant.'
}

/** Commentaire en cours de modification et son texte. */
interface Editing {
  comment: Comment
  text: string
}

/** Question posée à la fermeture, selon ce qui serait perdu. */
function leaveQuestion(hasDraft: boolean, hasEdit: boolean): string {
  if (hasDraft && hasEdit) return 'Abandonner tes commentaires en cours ?'
  return hasEdit ? 'Abandonner la modification du commentaire ?' : 'Abandonner ton commentaire ?'
}

/**
 * Commentaires d'un ticket, le plus récent en haut, le champ pour en ajouter un, et
 * la modification d'un commentaire (un seul à la fois).
 * Fermer la popup avec un texte non enregistré demande confirmation.
 */
export function TicketComments({ ticketId, isTicketDeleting = false }: TicketCommentsProps) {
  const { queryKey } = commentsQuery(ticketId)
  const queryClient = useQueryClient()
  const headingId = useId()
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<Editing | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)

  const query = useQuery(commentsQuery(ticketId))

  const mutation = useMutation({
    mutationFn: (body: string) => createComment(ticketId, body),
    onSuccess: async (comment) => {
      setDraft('')
      // Le commentaire apparaît tout de suite en haut, puis la liste est rechargée
      queryClient.setQueryData<Comment[]>(queryKey, (comments) => [comment, ...(comments ?? [])])
      await queryClient.invalidateQueries({ queryKey, exact: true })
    },
  })

  const update = useMutation({
    mutationFn: ({ id, body }: { id: number; body: string }) => updateComment(id, body),
    onSuccess: async (updated) => {
      setEditing(null)
      // Le commentaire garde sa place : l'ordre suit la date d'écriture
      queryClient.setQueryData<Comment[]>(queryKey, (comments) =>
        comments?.map((c) => (c.id === updated.id ? updated : c)),
      )
      await queryClient.invalidateQueries({ queryKey, exact: true })
    },
  })

  const removal = useMutation({
    mutationFn: async (id: number) => {
      try {
        await deleteComment(id)
      } catch (error) {
        // Déjà supprimé entre-temps (404) : le but est atteint, pas d'erreur à afficher
        if (error instanceof ApiError && error.status === 404) return
        throw error
      }
    },
    onSuccess: async (_, id) => {
      setConfirmDeleteId(null)
      // Retire le commentaire tout de suite, puis recharge la liste depuis l'API
      queryClient.setQueryData<Comment[]>(queryKey, (comments) =>
        comments?.filter((c) => c.id !== id),
      )
      await queryClient.invalidateQueries({ queryKey, exact: true })
    },
  })

  function askDelete(id: number) {
    removal.reset()
    setConfirmDeleteId(id)
  }

  function cancelDelete() {
    removal.reset()
    setConfirmDeleteId(null)
  }

  const text = draft.trim()
  const editText = editing?.text.trim() ?? ''
  const hasDraft = text !== ''
  // Un texte remis comme avant ne compte pas : rien ne serait perdu
  const hasEdit = editing !== null && editText !== editing.comment.body
  const { isAsking, keepEditing, leave } = useConfirmLeave(
    (hasDraft || hasEdit) && !isTicketDeleting,
  )

  function startEdit(comment: Comment) {
    update.reset()
    setEditing({ comment, text: comment.body })
  }

  function cancelEdit() {
    update.reset()
    setEditing(null)
  }

  function saveEdit() {
    if (editing === null || editText === '' || update.isPending) return
    // Rien n'a changé : inutile d'appeler l'API
    if (editText === editing.comment.body) {
      cancelEdit()
      return
    }
    update.mutate({ id: editing.comment.id, body: editText })
  }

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
      <div role="alert" className="notice notice-error">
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
        {query.data.map((comment) => {
          const isEditing = editing?.comment.id === comment.id
          return (
            <CommentItem
              key={comment.id}
              comment={comment}
              editText={isEditing ? editing.text : null}
              showActions={editing === null && confirmDeleteId === null}
              isSaving={isEditing && update.isPending}
              saveError={
                isEditing && update.isError
                  ? saveErrorMessage(update.error, "Ce commentaire n'existe plus.")
                  : null
              }
              onStartEdit={() => startEdit(comment)}
              onEditTextChange={(value) => setEditing({ comment, text: value })}
              onCancel={cancelEdit}
              onSave={saveEdit}
              isConfirmingDelete={confirmDeleteId === comment.id}
              isDeleting={removal.isPending && removal.variables === comment.id}
              deleteFailed={removal.isError && removal.variables === comment.id}
              onAskDelete={() => askDelete(comment.id)}
              onCancelDelete={cancelDelete}
              onConfirmDelete={() => removal.mutate(comment.id)}
            />
          )
        })}
      </ol>
    )
  }

  return (
    <section className="ticket-comments" aria-labelledby={headingId} onKeyDown={handleKeyDown}>
      <h3 id={headingId}>Commentaires</h3>

      {isAsking && (
        <LeaveConfirm
          label="Abandonner le commentaire"
          question={leaveQuestion(hasDraft, hasEdit)}
          stayLabel="Continuer le commentaire"
          onStay={keepEditing}
          onLeave={leave}
        />
      )}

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
            Le commentaire n'a pas pu être ajouté.{' '}
            {saveErrorMessage(mutation.error, "Ce ticket n'existe plus.")}
          </p>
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
