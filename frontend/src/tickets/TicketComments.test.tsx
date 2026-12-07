import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import type { Comment } from '../api/comments'
import type { Ticket } from '../api/tickets'
import App from '../App'
import { persoKey, PROJECTS } from '../test/fixtures'
import { jsonResponse, renderWithQueryClient } from '../test/render'
import { mockServer } from '../test/server'

const ticket: Ticket = {
  id: 1,
  ...persoKey(1),
  title: 'Mon ticket',
  description: null,
  priority: 'low',
  assignee: null,
  status: 'todo',
  created_at: '2026-11-02T12:00:00Z',
}

/** Commentaire du ticket, écrit à cette date en heure locale. */
function comment(id: number, body: string, date: Date): Comment {
  return { id, ticket_id: ticket.id, body, created_at: date.toISOString(), updated_at: null }
}

const QUESTION = 'Abandonner le commentaire'

/** Ouvre le ticket depuis la liste, comme un utilisateur. */
async function openTicket(comments: Comment[] = []) {
  const user = userEvent.setup()
  const server = mockServer([ticket], PROJECTS, comments)
  const { router } = renderWithQueryClient(<App />, { route: '/liste' })
  await user.click(await screen.findByRole('link', { name: ticket.title }))
  const dialog = await screen.findByRole('dialog', { name: ticket.title })
  const textarea = within(dialog).getByRole('textbox', { name: 'Nouveau commentaire' })
  const addButton = within(dialog).getByRole('button', { name: 'Ajouter' })
  return { user, server, router, dialog, textarea, addButton }
}

/**
 * Fait échouer (erreur 500) la prochaine requête avec cette méthode vers une adresse
 * qui contient `urlPart` (« /comments » par défaut : la liste et l'ajout).
 */
function failNextCommentRequest(
  server: ReturnType<typeof mockServer>,
  method: string,
  urlPart = '/comments',
) {
  const answer = server.fetchMock.getMockImplementation()!
  let hasFailed = false
  server.fetchMock.mockImplementation(async (input, init) => {
    const isTarget = String(input).includes(urlPart) && (init?.method ?? 'GET') === method
    if (isTarget && !hasFailed) {
      hasFailed = true
      return jsonResponse({ detail: 'Erreur interne' }, 500)
    }
    return answer(input, init)
  })
}

/** Textes des commentaires affichés, dans l'ordre. */
async function shownBodies(dialog: HTMLElement) {
  const list = await within(dialog).findByRole('list', { name: 'Commentaires du ticket' })
  return within(list)
    .getAllByRole('listitem')
    .map((item) => item.querySelector('.comment-body')?.textContent)
}

const path = (router: { state: { location: { pathname: string } } }) =>
  router.state.location.pathname

describe('Commentaires dans la popup', () => {
  it('affiche les commentaires du plus récent au plus ancien, avec date et heure', async () => {
    const { dialog } = await openTicket([
      comment(1, 'Le plus ancien', new Date(2026, 11, 1, 9, 30)),
      comment(2, 'Le plus récent', new Date(2026, 11, 2, 14, 5)),
    ])

    expect(await shownBodies(dialog)).toEqual(['Le plus récent', 'Le plus ancien'])
    expect(within(dialog).getByText('02/12/2026 à 14:05')).toBeInTheDocument()
    expect(within(dialog).getByText('01/12/2026 à 09:30')).toBeInTheDocument()
  })

  it('garde les retours à la ligne du texte', async () => {
    const { dialog } = await openTicket([
      comment(1, 'Ligne 1\nLigne 2', new Date(2026, 11, 1, 9, 30)),
    ])

    expect(await shownBodies(dialog)).toEqual(['Ligne 1\nLigne 2'])
  })

  it('indique quand le ticket n’a encore aucun commentaire', async () => {
    const { dialog } = await openTicket()

    expect(await within(dialog).findByText("Aucun commentaire pour l'instant.")).toBeInTheDocument()
  })

  it('ajoute un commentaire en haut de la liste et vide le champ', async () => {
    const { user, server, dialog, textarea, addButton } = await openTicket([
      comment(1, 'Ancien', new Date(2026, 11, 1, 9, 30)),
    ])
    await shownBodies(dialog)

    await user.type(textarea, '  Nouveau{Enter}suite  ')
    await user.click(addButton)

    await waitFor(async () => expect(await shownBodies(dialog)).toEqual(['Nouveau\nsuite', 'Ancien']))
    expect(textarea).toHaveValue('')
    // Espaces de début et de fin retirés avant l'envoi, retour à la ligne gardé
    expect(server.bodiesSent('POST')).toEqual([{ body: 'Nouveau\nsuite' }])
  })

  it('grise « Ajouter » tant que le texte est vide ou fait d’espaces', async () => {
    const { user, textarea, addButton } = await openTicket()
    expect(addButton).toBeDisabled()

    await user.type(textarea, '   ')
    expect(addButton).toBeDisabled()

    await user.type(textarea, 'x')
    expect(addButton).toBeEnabled()
  })

  it('garde le texte et affiche un message si l’ajout échoue', async () => {
    const { user, server, dialog, textarea, addButton } = await openTicket()
    await user.type(textarea, 'Mon commentaire')
    failNextCommentRequest(server, 'POST')

    await user.click(addButton)

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      "Le commentaire n'a pas pu être ajouté. Le serveur ne répond pas.",
    )
    expect(textarea).toHaveValue('Mon commentaire')
  })

  it('propose de réessayer si les commentaires ne se chargent pas', async () => {
    const user = userEvent.setup()
    const server = mockServer([ticket], PROJECTS, [
      comment(1, 'Enfin chargé', new Date(2026, 11, 1, 9, 30)),
    ])
    renderWithQueryClient(<App />, { route: '/liste' })
    await screen.findByRole('link', { name: ticket.title })
    failNextCommentRequest(server, 'GET')
    await user.click(screen.getByRole('link', { name: ticket.title }))
    const dialog = await screen.findByRole('dialog', { name: ticket.title })

    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent('Impossible de charger les commentaires.')
    await user.click(within(alert).getByRole('button', { name: 'Réessayer' }))

    expect(await shownBodies(dialog)).toEqual(['Enfin chargé'])
  })
})

describe('Fermer la popup avec un commentaire en cours', () => {
  it('✕ demande confirmation, avec le focus sur « Continuer le commentaire »', async () => {
    const { user, router, dialog, textarea } = await openTicket()
    await user.type(textarea, 'Pas fini')

    await user.click(within(dialog).getByRole('button', { name: 'Fermer' }))

    expect(screen.getByRole('group', { name: QUESTION })).toHaveTextContent(
      'Abandonner ton commentaire ?',
    )
    expect(screen.getByRole('button', { name: 'Continuer le commentaire' })).toHaveFocus()
    expect(path(router)).toBe('/liste/tickets/1')
  })

  it('« Continuer le commentaire » garde le texte et rend le focus au champ', async () => {
    const { user, router, textarea } = await openTicket()
    await user.type(textarea, 'Pas fini')
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('button', { name: 'Continuer le commentaire' }))

    expect(screen.queryByRole('group', { name: QUESTION })).not.toBeInTheDocument()
    expect(textarea).toHaveValue('Pas fini')
    expect(textarea).toHaveFocus()
    expect(path(router)).toBe('/liste/tickets/1')
  })

  it('Échap sur la question revient au commentaire', async () => {
    const { user, textarea } = await openTicket()
    await user.type(textarea, 'Pas fini')
    await user.keyboard('{Escape}')
    expect(screen.getByRole('group', { name: QUESTION })).toBeInTheDocument()

    await user.keyboard('{Escape}')

    expect(screen.queryByRole('group', { name: QUESTION })).not.toBeInTheDocument()
    expect(textarea).toHaveValue('Pas fini')
  })

  it('« Abandonner » ferme la popup sans rien envoyer', async () => {
    const { user, server, router, dialog, textarea } = await openTicket()
    await user.type(textarea, 'Pas fini')
    await user.click(within(dialog).getByRole('button', { name: 'Fermer' }))

    await user.click(screen.getByRole('button', { name: 'Abandonner' }))

    await waitFor(() => expect(path(router)).toBe('/liste'))
    expect(server.urlsCalled('POST')).toEqual([])
  })

  it('un texte fait seulement d’espaces ne demande rien', async () => {
    const { user, router, dialog, textarea } = await openTicket()
    await user.type(textarea, '   ')

    await user.click(within(dialog).getByRole('button', { name: 'Fermer' }))

    await waitFor(() => expect(path(router)).toBe('/liste'))
  })

  it('supprimer le ticket ne redemande pas d’abandonner le commentaire', async () => {
    const { user, router, dialog, textarea } = await openTicket()
    await user.type(textarea, 'Pas fini')

    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }))
    await user.click(within(dialog).getByRole('button', { name: 'Oui, supprimer' }))

    await waitFor(() => expect(path(router)).toBe('/liste'))
    expect(screen.queryByRole('group', { name: QUESTION })).not.toBeInTheDocument()
  })
})

describe('Modifier un commentaire', () => {
  const comments = [
    comment(1, 'Le plus ancien', new Date(2026, 11, 1, 9, 30)),
    comment(2, 'À corriger', new Date(2026, 11, 2, 14, 5)),
  ]

  /** Ouvre le ticket et passe le commentaire « À corriger » en modification. */
  async function startEditing() {
    const opened = await openTicket(comments)
    const item = (await within(opened.dialog).findByText('À corriger')).closest('li')!
    await opened.user.click(within(item).getByRole('button', { name: 'Modifier' }))
    const field = within(item).getByRole('textbox', { name: 'Texte du commentaire' })
    return { ...opened, item, field }
  }

  it('« Modifier » affiche le texte dans un champ, une seule modification à la fois', async () => {
    const { dialog, field } = await startEditing()

    expect(field).toHaveValue('À corriger')
    expect(field).toHaveFocus()
    // L'autre commentaire n'a plus son bouton « Modifier » pendant ce temps
    const other = within(dialog).getByText('Le plus ancien').closest('li')!
    expect(within(other).queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument()
  })

  it('« Enregistrer » remplace le texte, ajoute « modifié » et garde sa place', async () => {
    const { user, server, dialog, item, field } = await startEditing()

    await user.clear(field)
    await user.type(field, '  Corrigé{Enter}et complété  ')
    await user.click(within(item).getByRole('button', { name: 'Enregistrer' }))

    await waitFor(async () =>
      expect(await shownBodies(dialog)).toEqual(['Corrigé\net complété', 'Le plus ancien']),
    )
    expect(within(item).getByText('· modifié', { exact: false })).toBeInTheDocument()
    expect(server.bodiesSent('PATCH')).toEqual([{ body: 'Corrigé\net complété' }])
    expect(server.urlsCalled('PATCH')).toEqual(['/api/comments/2'])
  })

  it('« Annuler » rend le texte d’origine sans rien envoyer', async () => {
    const { user, server, dialog, item, field } = await startEditing()
    await user.type(field, ' modifié')

    await user.click(within(item).getByRole('button', { name: 'Annuler' }))

    expect(await shownBodies(dialog)).toEqual(['À corriger', 'Le plus ancien'])
    expect(server.urlsCalled('PATCH')).toEqual([])
  })

  it('un texte inchangé revient à l’affichage sans rien envoyer', async () => {
    const { user, server, dialog, item } = await startEditing()

    await user.click(within(item).getByRole('button', { name: 'Enregistrer' }))

    expect(await shownBodies(dialog)).toEqual(['À corriger', 'Le plus ancien'])
    expect(server.urlsCalled('PATCH')).toEqual([])
  })

  it('grise « Enregistrer » quand le texte est vide', async () => {
    const { user, item, field } = await startEditing()

    await user.clear(field)
    await user.type(field, '   ')

    expect(within(item).getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
  })

  it('garde le texte et affiche un message si l’enregistrement échoue', async () => {
    const { user, server, item, field } = await startEditing()
    await user.type(field, ' modifié')
    failNextCommentRequest(server, 'PATCH', '/api/comments/')

    await user.click(within(item).getByRole('button', { name: 'Enregistrer' }))

    expect(await within(item).findByRole('alert')).toHaveTextContent(
      "Le commentaire n'a pas pu être modifié. Le serveur ne répond pas.",
    )
    expect(field).toHaveValue('À corriger modifié')
  })

  it('fermer la popup pendant une modification demande confirmation', async () => {
    const { user, router, dialog, field } = await startEditing()
    await user.type(field, ' modifié')

    await user.click(within(dialog).getByRole('button', { name: 'Fermer' }))

    expect(screen.getByRole('group', { name: QUESTION })).toHaveTextContent(
      'Abandonner la modification du commentaire ?',
    )
    expect(path(router)).toBe('/liste/tickets/1')
  })

  it('un texte remis comme avant ne demande rien à la fermeture', async () => {
    const { user, router, dialog, field } = await startEditing()
    await user.type(field, 'x')
    await user.keyboard('{Backspace}')

    await user.click(within(dialog).getByRole('button', { name: 'Fermer' }))

    await waitFor(() => expect(path(router)).toBe('/liste'))
  })

  it('un commentaire déjà modifié indique la date de modification au survol', async () => {
    const { dialog } = await openTicket([
      { ...comments[0], updated_at: new Date(2026, 11, 3, 8, 15).toISOString() },
    ])

    const mention = await within(dialog).findByText('· modifié', { exact: false })
    expect(mention).toHaveAttribute('title', 'Modifié le 03/12/2026 à 08:15')
  })
})

describe('Supprimer un commentaire', () => {
  const comments = [
    comment(1, 'Le plus ancien', new Date(2026, 11, 1, 9, 30)),
    comment(2, 'À supprimer', new Date(2026, 11, 2, 14, 5)),
  ]
  const CONFIRM = 'Confirmer la suppression du commentaire'

  /** Ouvre le ticket et clique sur « Supprimer » dans le commentaire « À supprimer ». */
  async function askDelete(initial = comments) {
    const opened = await openTicket(initial)
    const item = (await within(opened.dialog).findByText('À supprimer')).closest('li')!
    await opened.user.click(within(item).getByRole('button', { name: 'Supprimer' }))
    return { ...opened, item }
  }

  it('demande confirmation dans le commentaire, avec le focus sur « Annuler »', async () => {
    const { dialog, item } = await askDelete()

    const confirm = within(item).getByRole('group', { name: CONFIRM })
    expect(confirm).toHaveTextContent('Supprimer ce commentaire ?')
    expect(within(confirm).getByRole('button', { name: 'Annuler' })).toHaveFocus()
    // Une seule action à la fois : l'autre commentaire n'a plus ses boutons
    const other = within(dialog).getByText('Le plus ancien').closest('li')!
    expect(within(other).queryByRole('button', { name: 'Supprimer' })).not.toBeInTheDocument()
    expect(within(other).queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument()
  })

  it('« Annuler » ne supprime rien', async () => {
    const { user, server, dialog, item } = await askDelete()

    await user.click(within(item).getByRole('button', { name: 'Annuler' }))

    expect(within(item).queryByRole('group', { name: CONFIRM })).not.toBeInTheDocument()
    expect(await shownBodies(dialog)).toEqual(['À supprimer', 'Le plus ancien'])
    expect(server.urlsCalled('DELETE')).toEqual([])
  })

  it('« Oui, supprimer » retire le commentaire de la liste', async () => {
    const { user, server, dialog, item } = await askDelete()

    await user.click(within(item).getByRole('button', { name: 'Oui, supprimer' }))

    await waitFor(async () => expect(await shownBodies(dialog)).toEqual(['Le plus ancien']))
    expect(server.urlsCalled('DELETE')).toEqual(['/api/comments/2'])
  })

  it('supprimer le dernier commentaire réaffiche « Aucun commentaire »', async () => {
    const { user, dialog, item } = await askDelete([comments[1]])

    await user.click(within(item).getByRole('button', { name: 'Oui, supprimer' }))

    expect(await within(dialog).findByText("Aucun commentaire pour l'instant.")).toBeInTheDocument()
  })

  it('affiche un message si la suppression échoue, le commentaire reste', async () => {
    const { user, server, dialog, item } = await askDelete()
    failNextCommentRequest(server, 'DELETE', '/api/comments/')

    await user.click(within(item).getByRole('button', { name: 'Oui, supprimer' }))

    expect(await within(item).findByRole('alert')).toHaveTextContent(
      "Le commentaire n'a pas pu être supprimé. Le serveur ne répond pas.",
    )
    expect(await shownBodies(dialog)).toEqual(['À supprimer', 'Le plus ancien'])
  })

  it('un commentaire déjà supprimé disparaît sans message d’erreur', async () => {
    const { user, server, dialog, item } = await askDelete()
    // Supprimé ailleurs entre-temps : l'API répondra 404
    await server.fetchMock('/api/comments/2', { method: 'DELETE' })

    await user.click(within(item).getByRole('button', { name: 'Oui, supprimer' }))

    await waitFor(async () => expect(await shownBodies(dialog)).toEqual(['Le plus ancien']))
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()
  })

  it('« Supprimer » est masqué pendant la modification d’un autre commentaire', async () => {
    const { user, dialog } = await openTicket(comments)
    const editedItem = (await within(dialog).findByText('Le plus ancien')).closest('li')!
    await user.click(within(editedItem).getByRole('button', { name: 'Modifier' }))

    const other = within(dialog).getByText('À supprimer').closest('li')!
    expect(within(other).queryByRole('button', { name: 'Supprimer' })).not.toBeInTheDocument()
  })
})

describe('Supprimer un ticket qui a des commentaires', () => {
  /** Ouvre le ticket avec ces commentaires et demande sa suppression. */
  async function askTicketDelete(initial: Comment[]) {
    const { user, dialog } = await openTicket(initial)
    if (initial.length > 0) await within(dialog).findByText(initial[0].body)
    else await within(dialog).findByText("Aucun commentaire pour l'instant.")
    const ticketActions = dialog.querySelector('.details-actions') as HTMLElement
    await user.click(within(ticketActions).getByRole('button', { name: 'Supprimer' }))
    return within(dialog).getByRole('group', { name: 'Confirmer la suppression' })
  }

  it('annonce le nombre de commentaires supprimés avec le ticket', async () => {
    const confirm = await askTicketDelete([
      comment(1, 'Un', new Date(2026, 11, 1, 9, 30)),
      comment(2, 'Deux', new Date(2026, 11, 2, 9, 30)),
      comment(3, 'Trois', new Date(2026, 11, 3, 9, 30)),
    ])

    expect(confirm).toHaveTextContent('Supprimer définitivement ce ticket et ses 3 commentaires ?')
  })

  it('accorde la question avec un seul commentaire', async () => {
    const confirm = await askTicketDelete([comment(1, 'Un', new Date(2026, 11, 1, 9, 30))])

    expect(confirm).toHaveTextContent('Supprimer définitivement ce ticket et son commentaire ?')
  })

  it('garde la question habituelle sans commentaire', async () => {
    const confirm = await askTicketDelete([])

    expect(confirm).toHaveTextContent('Supprimer définitivement ce ticket ?')
  })
})
