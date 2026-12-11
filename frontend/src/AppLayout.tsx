import { useState } from 'react'
import type { ReactNode } from 'react'
import { Link, Outlet, useMatch } from 'react-router'
import type { To } from 'react-router'

import { OptionsMenu } from './options/OptionsMenu'
import { ProjectFilter } from './projects/ProjectFilter'
import { PROJECT_PARAM, useProjectFilter } from './projects/useProjectFilter'
import { SearchField } from './search/SearchField'
import { TicketCreateForm } from './tickets/TicketCreateForm'
import './AppLayout.css'

/**
 * Mise en page commune : titre, onglets Board / Liste / Projets et création d'un ticket.
 * L'écran choisi (et sa popup éventuelle) s'affiche en dessous.
 */
export function AppLayout() {
  const [isCreating, setIsCreating] = useState(false)
  // /liste et /liste/tickets/12 : vue Liste ; /projets : Projets ; /recherche : résultats
  // (aucun onglet actif) ; tout le reste : Board
  const isListView = useMatch('/liste/*') !== null
  const isProjectsView = useMatch('/projets/*') !== null
  const isSearchView = useMatch('/recherche/*') !== null
  const { projectKey } = useProjectFilter()
  // Board et Liste gardent le filtre d'un onglet à l'autre
  const filterSearch = projectKey ? `?${new URLSearchParams({ [PROJECT_PARAM]: projectKey })}` : ''

  return (
    <main>
      {/* Une seule ligne : titre et onglets à gauche, filtre et création à droite */}
      <header className="app-header">
        <div className="app-header-start">
          <h1 className="app-title">MiniJira</h1>
          {/* De vrais liens : chaque vue a son adresse (Précédent, nouvel onglet…) */}
          <nav className="view-tabs" aria-label="Vues">
            <ViewTab
              to={{ pathname: '/', search: filterSearch }}
              isActive={!isListView && !isProjectsView && !isSearchView}
            >
              Board
            </ViewTab>
            <ViewTab to={{ pathname: '/liste', search: filterSearch }} isActive={isListView}>
              Liste
            </ViewTab>
            {/* L'écran Projets ne filtre rien : le filtre n'y est pas emporté */}
            <ViewTab to="/projets" isActive={isProjectsView}>
              Projets
            </ViewTab>
          </nav>
        </div>
        <div className="app-header-end">
          <SearchField />
          {/* La recherche couvre tous les projets : pas de filtre sur ses résultats */}
          {!isProjectsView && !isSearchView && <ProjectFilter />}
          {!isCreating && (
            <button
              type="button"
              className="button-primary button-new-ticket"
              onClick={() => setIsCreating(true)}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
              Nouveau ticket
            </button>
          )}
          <OptionsMenu />
        </div>
      </header>

      {isCreating && (
        <TicketCreateForm
          // Le projet filtré est proposé pour le nouveau ticket
          preferredProjectKey={projectKey}
          onCreated={() => setIsCreating(false)}
          onCancel={() => setIsCreating(false)}
        />
      )}

      <Outlet />
    </main>
  )
}

interface ViewTabProps {
  to: To
  isActive: boolean
  children: ReactNode
}

function ViewTab({ to, isActive, children }: ViewTabProps) {
  return (
    <Link
      to={to}
      className="view-tab"
      // Signale l'onglet actif aux lecteurs d'écran (et sert au style)
      aria-current={isActive ? 'page' : undefined}
    >
      {children}
    </Link>
  )
}
