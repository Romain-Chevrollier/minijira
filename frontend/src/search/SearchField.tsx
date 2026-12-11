import { useState } from 'react'
import type { FormEvent } from 'react'
import { useMatch, useNavigate, useSearchParams } from 'react-router'

import { SEARCH_MAX_LENGTH } from '../api/tickets'
import { SEARCH_PARAM } from './searchParam'
import './SearchField.css'

/**
 * Champ « Rechercher » de l'en-tête, sur toutes les pages. Entrée ouvre les résultats
 * à l'adresse /recherche?q=… (une nouvelle entrée d'historique : « Précédent » revient
 * à la page d'avant).
 */
export function SearchField() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const isSearchView = useMatch('/recherche/*') !== null
  // Sur la page de résultats, le champ montre la recherche en cours ; ailleurs, il est vide
  const currentText = isSearchView ? (params.get(SEARCH_PARAM) ?? '') : ''

  const [text, setText] = useState(currentText)
  // L'adresse change (« Précédent », autre page) : le champ suit, sans perdre le focus
  const [shownText, setShownText] = useState(currentText)
  if (currentText !== shownText) {
    setShownText(currentText)
    setText(currentText)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const wanted = text.trim()
    if (wanted === '') return
    navigate({ pathname: '/recherche', search: `?${new URLSearchParams({ [SEARCH_PARAM]: wanted })}` })
  }

  return (
    <form role="search" className="search-field" onSubmit={handleSubmit}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M10.4 10.4 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
      <input
        type="search"
        aria-label="Rechercher"
        placeholder="Rechercher"
        value={text}
        maxLength={SEARCH_MAX_LENGTH}
        onChange={(event) => setText(event.target.value)}
      />
    </form>
  )
}
