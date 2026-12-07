import type { FormEvent } from 'react'

import { COMMENT_MAX_LENGTH } from '../api/comments'
import type { Comment } from '../api/comments'
import { formatDateTime } from './labels'

interface CommentItemProps {
  comment: Comment
  /** Texte en cours de modification, ou null si le commentaire est simplement affiché. */
  editText: string | null
  /** Faux pendant la modification d'un autre commentaire : une seule à la fois. */
  canEdit: boolean
  isSaving: boolean
  /** Message d'échec de l'enregistrement, affiché sous le champ. */
  saveError: string | null
  onStartEdit: () => void
  onEditTextChange: (text: string) => void
  onCancel: () => void
  onSave: () => void
}

/** Un commentaire : son texte et sa date, ou le champ pour le modifier. */
export function CommentItem({
  comment,
  editText,
  canEdit,
  isSaving,
  saveError,
  onStartEdit,
  onEditTextChange,
  onCancel,
  onSave,
}: CommentItemProps) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSave()
  }

  return (
    <li className="comment">
      <div className="comment-header">
        <p className="comment-meta">
          <time dateTime={comment.created_at}>{formatDateTime(comment.created_at)}</time>
          {comment.updated_at && (
            <span title={`Modifié le ${formatDateTime(comment.updated_at)}`}> · modifié</span>
          )}
        </p>
        {editText === null && canEdit && (
          <button type="button" className="comment-action" onClick={onStartEdit}>
            Modifier
          </button>
        )}
      </div>

      {editText === null ? (
        // Texte simple : affiché tel quel, retours à la ligne compris
        <p className="comment-body">{comment.body}</p>
      ) : (
        <form className="comment-form" aria-label="Modifier le commentaire" onSubmit={handleSubmit}>
          <textarea
            aria-label="Texte du commentaire"
            rows={3}
            maxLength={COMMENT_MAX_LENGTH}
            value={editText}
            onChange={(event) => onEditTextChange(event.target.value)}
            // Pendant l'envoi, le texte ne bouge plus : c'est lui qui est enregistré
            readOnly={isSaving}
            autoFocus
          />
          {saveError && (
            <p role="alert" className="form-error">
              Le commentaire n'a pas pu être modifié. {saveError}
            </p>
          )}
          <div className="form-actions">
            <button
              type="submit"
              className="button-primary"
              disabled={editText.trim() === '' || isSaving}
            >
              {isSaving ? 'Enregistrement…' : 'Enregistrer'}
            </button>
            <button
              type="button"
              className="button-secondary"
              onClick={onCancel}
              disabled={isSaving}
            >
              Annuler
            </button>
          </div>
        </form>
      )}
    </li>
  )
}
