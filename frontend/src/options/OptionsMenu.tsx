import { useEffect, useId, useRef, useState } from 'react'
import type { FocusEvent, KeyboardEvent } from 'react'

import { THEME_CHOICES, THEME_LABELS, useThemeChoice } from './theme'
import './OptionsMenu.css'

/**
 * Bouton Options (engrenage) en haut à droite et son panneau de réglages.
 * Aujourd'hui le thème ; d'autres réglages pourront s'y ajouter.
 * Clavier : Entrée ou Espace ouvre, les flèches changent le thème, Échap ferme.
 * Un clic à côté ou Tab hors du panneau le ferme aussi.
 */
export function OptionsMenu() {
  const [isOpen, setIsOpen] = useState(false)
  const [theme, setTheme] = useThemeChoice()
  const panelId = useId()
  const themeTitleId = useId()
  const wrapperRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  // Clic (ou appui tactile) en dehors du bouton et du panneau : il se ferme
  useEffect(() => {
    if (!isOpen) return
    function handlePointerDown(event: PointerEvent) {
      if (!wrapperRef.current?.contains(event.target as Node)) setIsOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [isOpen])

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Échap ferme et rend le focus au bouton, pour ne pas le perdre au clavier
    if (isOpen && event.key === 'Escape') {
      event.preventDefault()
      setIsOpen(false)
      buttonRef.current?.focus()
    }
  }

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    // Le focus part sur un autre élément de la page (Tab) : le panneau se ferme.
    // Sans destination (clic dans le vide), c'est le clic à côté qui décide.
    const next = event.relatedTarget
    if (isOpen && next && !event.currentTarget.contains(next)) setIsOpen(false)
  }

  return (
    <div className="options-menu" ref={wrapperRef} onKeyDown={handleKeyDown} onBlur={handleBlur}>
      <button
        ref={buttonRef}
        type="button"
        className="button-secondary options-button"
        aria-label="Options"
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        onClick={() => setIsOpen((open) => !open)}
      >
        <GearIcon />
      </button>

      {isOpen && (
        <div id={panelId} className="options-panel paper-sheet" role="group" aria-label="Options">
          <div className="options-section" role="radiogroup" aria-labelledby={themeTitleId}>
            <p id={themeTitleId} className="options-title">
              Thème
            </p>
            {THEME_CHOICES.map((choice) => (
              <label key={choice} className="options-choice">
                <input
                  type="radio"
                  name={`${panelId}-theme`}
                  value={choice}
                  checked={theme === choice}
                  onChange={() => setTheme(choice)}
                  // À l'ouverture, le focus va sur le choix actuel : les flèches en changent
                  autoFocus={theme === choice}
                />
                {THEME_LABELS[choice]}
                {choice === 'auto' && (
                  // L'espace sépare les mots pour les lecteurs d'écran : « Automatique (suit Windows) »
                  <> <span className="options-hint">(suit Windows)</span></>
                )}
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/** Engrenage (dessin de l'icône « settings » de Feather, licence MIT). */
function GearIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  )
}
