import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import { Outlet, useSearchParams } from 'react-router'

import { SEARCH_LIMIT, SEARCH_MIN_LENGTH, searchTickets } from '../api/tickets'
import { StaleDataNotice } from '../query/StaleDataNotice'
import { useRefreshFailed } from '../query/useRefreshFailed'
import { TicketTable } from '../tickets/TicketList'
import { SEARCH_PARAM } from './searchParam'
import './SearchPage.css'

/**
 * Résultats de recherche, à l'adresse /recherche?q=… : tous projets confondus.
 * La popup d'un ticket s'affiche par-dessus (/recherche/tickets/:ticketId?q=…).
 */
export function SearchPage() {
  const titleId = useId()
  const [params] = useSearchParams()
  const text = (params.get(SEARCH_PARAM) ?? '').trim()

  return (
    <>
      <section className="search-page" aria-labelledby={titleId}>
        <h2 id={titleId} className="search-title">
          {text === '' ? 'Recherche' : `Résultats pour « ${text} »`}
        </h2>
        {text.length < SEARCH_MIN_LENGTH ? (
          <p>Tapez au moins {SEARCH_MIN_LENGTH} caractères dans « Rechercher », puis Entrée.</p>
        ) : (
          <SearchResults text={text} />
        )}
      </section>

      {/* Emplacement de la popup de détail */}
      <Outlet />
    </>
  )
}

function SearchResults({ text }: { text: string }) {
  // Sous la clé ['tickets', …] : une modification de ticket recharge aussi les résultats
  const queryKey = ['tickets', 'search', text]
  const { data: tickets, isPending, isLoadingError, isFetching, refetch } = useQuery({
    queryKey,
    queryFn: () => searchTickets(text),
  })
  const { failed } = useRefreshFailed(queryKey)

  if (isPending) {
    return <p role="status">Recherche en cours…</p>
  }

  if (isLoadingError) {
    return (
      <div role="alert" className="notice notice-error">
        <p>Impossible de faire la recherche.</p>
        <button
          type="button"
          className="button-secondary"
          onClick={() => refetch()}
          disabled={isFetching}
        >
          Réessayer
        </button>
      </div>
    )
  }

  return (
    <>
      <StaleDataNotice isStale={failed} isRetrying={isFetching} onRetry={() => void refetch()} />
      {tickets.length === 0 ? (
        <p>Aucun ticket trouvé.</p>
      ) : (
        <>
          <p className="search-count">
            {tickets.length >= SEARCH_LIMIT
              ? `Seuls les ${SEARCH_LIMIT} premiers résultats sont affichés : précisez la recherche.`
              : `${tickets.length} ${tickets.length > 1 ? 'tickets trouvés' : 'ticket trouvé'}`}
          </p>
          <TicketTable tickets={tickets} showProject />
        </>
      )}
    </>
  )
}
