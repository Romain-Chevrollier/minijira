import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'

import { fetchProjects } from '../api/projects'
import { ApiError, updateTicket } from '../api/tickets'
import type { Ticket, TicketUpdate } from '../api/tickets'
import { ProjectField } from './ProjectField'
import { TicketFormFields } from './TicketFormFields'
import type { TicketField } from './TicketFormFields'
import {
  hasErrors,
  ticketToEditValues,
  toTicketUpdate,
  validateTicketForm,
} from './ticketForm'
import type { TicketEditValues, TicketFormErrors } from './ticketForm'
import { useConfirmLeave } from './useConfirmLeave'

interface TicketEditFormProps {
  ticket: Ticket
  onDone: () => void
}

export function TicketEditForm({ ticket, onDone }: TicketEditFormProps) {
  // Photo du ticket au clic sur « Modifier » : un rechargement pendant la saisie ne la
  // change pas, on n'envoie donc que ce que l'utilisateur a modifié lui-même.
  const [initialTicket] = useState(ticket)
  const [values, setValues] = useState<TicketEditValues>(() =>
    ticketToEditValues(ticket),
  )
  const [errors, setErrors] = useState<TicketFormErrors>({})
  const queryClient = useQueryClient()

  const projectsQuery = useQuery({ queryKey: ['projects'], queryFn: fetchProjects })
  const projects = projectsQuery.data
  const project = projects?.find((p) => p.id === values.projectId)
  const isMoving = values.projectId !== initialTicket.project.id
  // Autre projet choisi, puis supprimé entre-temps : il n'est plus dans la liste
  const isProjectGone = isMoving && projects !== undefined && !project

  const mutation = useMutation({
    mutationFn: (changes: TicketUpdate) => updateTicket(ticket.id, changes),
    onSuccess: async (updated, changes) => {
      // Le détail est mis à jour tout de suite, puis la liste est rechargée
      queryClient.setQueryData(['tickets', ticket.id], updated)
      // Un déplacement change le nombre de tickets des deux projets
      if (changes.project_id !== undefined) {
        void queryClient.invalidateQueries({ queryKey: ['projects'] })
      }
      await queryClient.invalidateQueries({ queryKey: ['tickets'] })
      onDone()
    },
    onError: async (error, changes) => {
      // Refus pendant un déplacement : le projet a peut-être été supprimé. On recharge
      // les projets avant d'afficher le message, pour savoir s'il existe encore.
      if (error instanceof ApiError && error.status === 422 && changes.project_id) {
        await queryClient.invalidateQueries({ queryKey: ['projects'] })
      }
    },
  })

  // Une saisie remise comme avant ne compte pas : rien ne serait perdu
  const hasChanges = Object.keys(toTicketUpdate(initialTicket, values)).length > 0
  const { isAsking, keepEditing, leave } = useConfirmLeave(hasChanges)

  function handleKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    // Échap pendant la question : on revient à la modification, la popup reste ouverte
    if (isAsking && event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      keepEditing()
    }
  }

  function updateField(field: TicketField, value: string) {
    setValues((previous) => ({ ...previous, [field]: value }))
    setErrors((previous) => ({ ...previous, [field]: undefined }))
  }

  function chooseProject(value: string) {
    setValues((previous) => ({ ...previous, projectId: Number(value) }))
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const validationErrors = validateTicketForm(values)
    setErrors(validationErrors)
    // Projet disparu : le champ le signale déjà, il faut en choisir un autre
    if (hasErrors(validationErrors) || isProjectGone) {
      return
    }
    const changes = toTicketUpdate(initialTicket, values)
    // Rien n'a changé : inutile d'appeler l'API (elle refuserait une requête vide)
    if (Object.keys(changes).length === 0) {
      onDone()
      return
    }
    mutation.mutate(changes)
  }

  let apiErrorMessage = 'Le serveur ne répond pas. Réessaie dans un instant.'
  if (mutation.error instanceof ApiError && mutation.error.status === 422) {
    apiErrorMessage = isProjectGone
      ? 'Le projet choisi a été supprimé entre-temps. Choisis un autre projet puis réessaie.'
      : 'Le serveur a refusé ces valeurs. Vérifie les champs et réessaie.'
  } else if (mutation.error instanceof ApiError && mutation.error.status === 404) {
    apiErrorMessage = "Ce ticket n'existe plus."
  }

  return (
    <form
      className="ticket-edit-form"
      aria-label="Modifier le ticket"
      onSubmit={handleSubmit}
      onKeyDown={handleKeyDown}
      noValidate
    >
      <ProjectField
        projects={projects}
        selected={project}
        isLoading={projectsQuery.isPending}
        loadingFailed={projectsQuery.isLoadingError}
        isRetrying={projectsQuery.isFetching}
        onRetry={() => void projectsQuery.refetch()}
        error={isProjectGone ? "Ce projet n'existe plus. Choisis-en un autre." : undefined}
        // Prévient avant l'enregistrement : le numéro exact n'est connu qu'après
        hint={
          isMoving && project
            ? `La clé ${initialTicket.key} va changer : le ticket recevra un nouveau numéro dans ${project.key}.`
            : undefined
        }
        onChange={chooseProject}
      />

      <TicketFormFields values={values} errors={errors} onChange={updateField} />

      {mutation.isError && (
        <p role="alert" className="form-error">
          Le ticket n'a pas pu être modifié. {apiErrorMessage}
        </p>
      )}

      {isAsking && (
        <div
          className="discard-confirm"
          role="group"
          aria-label="Abandonner les modifications"
        >
          <p>Abandonner tes modifications ?</p>
          <div className="form-actions">
            {/* Le focus va sur « Continuer » : Entrée par réflexe ne perd rien */}
            <button
              type="button"
              className="button-secondary"
              onClick={keepEditing}
              autoFocus
            >
              Continuer la modification
            </button>
            <button type="button" className="button-danger" onClick={leave}>
              Abandonner
            </button>
          </div>
        </div>
      )}

      <div className="form-actions">
        <button
          type="submit"
          className="button-primary"
          disabled={mutation.isPending}
        >
          {mutation.isPending ? 'Enregistrement…' : 'Enregistrer'}
        </button>
        <button
          type="button"
          className="button-secondary"
          onClick={onDone}
          disabled={mutation.isPending}
        >
          Annuler
        </button>
      </div>
    </form>
  )
}
