import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import type { Ticket } from '../api/tickets'
import App from '../App'
import { maisonKey, persoKey } from '../test/fixtures'
import { renderWithQueryClient } from '../test/render'
import { mockServer } from '../test/server'

const tickets: Ticket[] = [
  {
    id: 3,
    ...maisonKey(1),
    title: 'Repeindre le salon',
    description: "Avant l'été",
    priority: 'high',
    status: 'in_progress',
    created_at: '2026-11-20T12:00:00Z',
  },
  {
    id: 2,
    ...persoKey(2),
    title: 'Préparer les vacances d’été',
    description: null,
    priority: 'low',
    status: 'done',
    created_at: '2026-11-18T12:00:00Z',
  },
  {
    id: 1,
    ...persoKey(1),
    title: 'Installer le projet',
    description: null,
    priority: 'medium',
    status: 'todo',
    created_at: '2026-11-02T12:00:00Z',
  },
]

function searchBox() {
  return screen.getByRole('searchbox', { name: 'Rechercher' })
}

/** Les lignes de résultats (sans l'en-tête du tableau). */
async function resultRows() {
  const table = await screen.findByRole('table', { name: 'Tickets' })
  return within(table).getAllByRole('row').slice(1)
}

function setup(route = '/') {
  const user = userEvent.setup()
  const server = mockServer(tickets)
  const { router } = renderWithQueryClient(<App />, { route })
  const location = () => router.state.location.pathname + router.state.location.search
  return { user, server, router, location }
}

describe('Recherche depuis l’en-tête', () => {
  it('Entrée ouvre /recherche?q=… avec clé, projet, titre, statut et priorité des tickets trouvés', async () => {
    const { user, server, location } = setup()

    await user.type(searchBox(), 'ete{Enter}')

    expect(location()).toBe('/recherche?q=ete')
    expect(
      screen.getByRole('heading', { level: 2, name: 'Résultats pour « ete »' }),
    ).toBeInTheDocument()
    const [first, second] = await resultRows()
    expect(screen.getByText('2 tickets trouvés')).toBeInTheDocument()
    // Tous projets confondus, sans tenir compte des accents
    expect(within(first).getByRole('cell', { name: 'MAISON-1' })).toBeInTheDocument()
    expect(within(first).getByRole('cell', { name: 'Maison' })).toBeInTheDocument()
    expect(within(first).getByText('Repeindre le salon')).toBeInTheDocument()
    expect(within(first).getByText('En cours')).toBeInTheDocument()
    expect(within(first).getByText('Haute')).toBeInTheDocument()
    expect(within(second).getByRole('cell', { name: 'PERSO-2' })).toBeInTheDocument()
    expect(within(second).getByRole('cell', { name: 'Personnel' })).toBeInTheDocument()
    expect(server.urlsCalled('GET')).toContain('/api/tickets/search?q=ete')
    // Le champ garde la recherche ; aucun onglet actif, pas de filtre de projet
    expect(searchBox()).toHaveValue('ete')
    const tabs = within(screen.getByRole('navigation', { name: 'Vues' })).getAllByRole('link')
    tabs.forEach((tab) => expect(tab).not.toHaveAttribute('aria-current'))
    expect(screen.queryByRole('combobox', { name: 'Filtrer par projet' })).not.toBeInTheDocument()
  })

  it('le champ est présent sur toutes les pages', () => {
    mockServer(tickets)
    for (const route of ['/', '/liste', '/projets', '/tickets/1']) {
      const { unmount } = renderWithQueryClient(<App />, { route })
      expect(screen.getByRole('searchbox', { name: 'Rechercher', hidden: true })).toBeInTheDocument()
      unmount()
    }
  })

  it('Entrée sur un champ vide ne lance rien', async () => {
    const { user, location } = setup()

    await user.type(searchBox(), '   {Enter}')

    expect(location()).toBe('/')
  })

  it('« Précédent » revient à la recherche d’avant, puis à la page de départ', async () => {
    const { user, router, location } = setup('/liste')

    await user.type(searchBox(), 'ete{Enter}')
    await resultRows()
    await user.clear(searchBox())
    await user.type(searchBox(), 'installer{Enter}')
    expect(await screen.findByText('1 ticket trouvé')).toBeInTheDocument()

    await router.navigate(-1)
    expect(location()).toBe('/recherche?q=ete')
    expect(await screen.findByText('2 tickets trouvés')).toBeInTheDocument()
    expect(searchBox()).toHaveValue('ete')

    await router.navigate(-1)
    expect(location()).toBe('/liste')
    // Hors des résultats, le champ se vide
    await waitFor(() => expect(searchBox()).toHaveValue(''))
  })
})

describe('Page de résultats', () => {
  it('« Aucun ticket trouvé » quand rien ne correspond', async () => {
    setup('/recherche?q=jardin')

    expect(await screen.findByText('Aucun ticket trouvé.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('un texte trop court n’appelle pas l’API et explique quoi faire', () => {
    const { server } = setup('/recherche?q=e')

    expect(screen.getByText(/Tapez au moins 2 caractères/)).toBeInTheDocument()
    expect(server.urlsCalled('GET').some((url) => url.includes('search'))).toBe(false)
  })

  it('une erreur réseau s’affiche avec « Réessayer », comme ailleurs', async () => {
    const user = userEvent.setup()
    const { fetchMock } = mockServer(tickets)
    const answer = fetchMock.getMockImplementation()!
    let fail = true
    fetchMock.mockImplementation(async (input, init) => {
      if (fail && String(input).includes('/search')) throw new TypeError('Failed to fetch')
      return answer(input, init)
    })
    renderWithQueryClient(<App />, { route: '/recherche?q=ete' })

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Impossible de faire la recherche.')

    fail = false
    await user.click(within(alert).getByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByText('2 tickets trouvés')).toBeInTheDocument()
  })

  it('signale quand seuls les 50 premiers résultats sont affichés', async () => {
    const many = Array.from({ length: 60 }, (_, index): Ticket => ({
      ...tickets[2],
      id: index + 1,
      ...persoKey(index + 1),
    }))
    mockServer(many)
    renderWithQueryClient(<App />, { route: '/recherche?q=installer' })

    expect(await resultRows()).toHaveLength(50)
    expect(screen.getByText(/Seuls les 50 premiers résultats sont affichés/)).toBeInTheDocument()
  })
})

describe('Popup depuis les résultats', () => {
  it('un clic sur un résultat ouvre sa popup par-dessus, et la fermer revient aux résultats', async () => {
    const { user, location } = setup('/recherche?q=ete')

    await user.click(await screen.findByRole('link', { name: 'Repeindre le salon' }))

    const dialog = await screen.findByRole('dialog', { name: 'Repeindre le salon' })
    expect(location()).toBe('/recherche/tickets/3?q=ete')
    expect(screen.getByRole('table', { name: 'Tickets', hidden: true })).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Fermer' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(location()).toBe('/recherche?q=ete')
    expect(await resultRows()).toHaveLength(2)
  })

  it('ouverte par son adresse, la fermer ramène aux résultats de la même recherche', async () => {
    const { user, location } = setup('/recherche/tickets/3?q=ete')

    const dialog = await screen.findByRole('dialog', { name: 'Repeindre le salon' })
    await user.click(within(dialog).getByRole('button', { name: 'Fermer' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(location()).toBe('/recherche?q=ete')
  })

  it('un ticket supprimé depuis la popup disparaît des résultats', async () => {
    const { user } = setup('/recherche?q=ete')

    await user.click(await screen.findByRole('link', { name: 'Repeindre le salon' }))
    const dialog = await screen.findByRole('dialog', { name: 'Repeindre le salon' })
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }))
    await user.click(within(dialog).getByRole('button', { name: 'Oui, supprimer' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.queryByRole('link', { name: 'Repeindre le salon' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Préparer les vacances d’été' })).toBeInTheDocument()
  })

  it('un ticket modifié depuis la popup est à jour dans les résultats', async () => {
    const { user } = setup('/recherche?q=ete')

    await user.click(await screen.findByRole('link', { name: 'Repeindre le salon' }))
    const dialog = await screen.findByRole('dialog', { name: 'Repeindre le salon' })
    await user.click(within(dialog).getByRole('button', { name: 'Modifier' }))
    const title = within(dialog).getByRole('textbox', { name: /Titre/ })
    await user.clear(title)
    await user.type(title, 'Repeindre la cuisine')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    await user.click(within(dialog).getByRole('button', { name: 'Fermer' }))

    expect(await screen.findByRole('link', { name: 'Repeindre la cuisine' })).toBeInTheDocument()
  })
})
