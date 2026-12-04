import { useId } from 'react'

import type { Project } from '../api/projects'
import './ProjectField.css'

interface ProjectFieldProps {
  projects: Project[] | undefined
  selected: Project | undefined
  isLoading: boolean
  loadingFailed: boolean
  isRetrying: boolean
  onRetry: () => void
  error: string | undefined
  /** Message affiché sous la liste, par exemple pour prévenir d'un changement de clé. */
  hint?: string
  onChange: (value: string) => void
}

/**
 * Liste déroulante des projets, avec son chargement et ses erreurs.
 * Utilisée à la création et à la modification d'un ticket.
 */
export function ProjectField({
  projects,
  selected,
  isLoading,
  loadingFailed,
  isRetrying,
  onRetry,
  error,
  hint,
  onChange,
}: ProjectFieldProps) {
  const id = useId()

  let placeholder: string | null = null
  if (isLoading) placeholder = 'Chargement des projets…'
  else if (loadingFailed) placeholder = 'Projets indisponibles'
  else if (!selected) placeholder = 'Choisis un projet'

  // Le lecteur d'écran lit l'erreur et le message avec le nom du champ
  const describedBy =
    [error && `${id}-project-error`, hint && `${id}-project-hint`]
      .filter(Boolean)
      .join(' ') || undefined

  return (
    <div className="field project-field">
      <label htmlFor={`${id}-project`}>
        Projet <span aria-hidden="true">*</span>
      </label>
      <select
        id={`${id}-project`}
        value={selected ? String(selected.id) : ''}
        onChange={(event) => onChange(event.target.value)}
        disabled={projects === undefined}
        required
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
      >
        {placeholder && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {projects?.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name} ({project.key})
          </option>
        ))}
      </select>
      {error && (
        <p id={`${id}-project-error`} className="field-error">
          {error}
        </p>
      )}
      {hint && (
        <p id={`${id}-project-hint`} className="project-field-hint">
          {hint}
        </p>
      )}
      {loadingFailed && (
        <div role="alert" className="project-field-alert">
          <p className="field-error">Impossible de charger les projets.</p>
          <button
            type="button"
            className="button-secondary"
            onClick={onRetry}
            disabled={isRetrying}
          >
            Réessayer
          </button>
        </div>
      )}
    </div>
  )
}
