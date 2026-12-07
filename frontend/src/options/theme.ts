import { useState } from 'react'

/** Thème choisi dans Options : automatique (suit Windows), clair ou sombre. */
export type ThemeChoice = 'auto' | 'light' | 'dark'

/**
 * Clé du choix dans le navigateur (localStorage).
 * ⚠️ Aussi écrite dans le script de index.html, qui applique le thème avant l'affichage.
 */
export const THEME_STORAGE_KEY = 'minijira-theme'

export const THEME_CHOICES: readonly ThemeChoice[] = ['auto', 'light', 'dark']

export const THEME_LABELS: Record<ThemeChoice, string> = {
  auto: 'Automatique',
  light: 'Clair',
  dark: 'Sombre',
}

/** Choix mémorisé ; Automatique s'il n'y en a pas, s'il est inconnu ou illisible. */
export function readThemeChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY)
    return saved === 'light' || saved === 'dark' ? saved : 'auto'
  } catch {
    // Stockage refusé par le navigateur (navigation privée stricte…)
    return 'auto'
  }
}

/** Mémorise le choix ; Automatique efface simplement le choix précédent. */
function saveThemeChoice(choice: ThemeChoice) {
  try {
    if (choice === 'auto') {
      localStorage.removeItem(THEME_STORAGE_KEY)
    } else {
      localStorage.setItem(THEME_STORAGE_KEY, choice)
    }
  } catch {
    // Pas de stockage : le choix s'applique quand même, jusqu'au rechargement
  }
}

/**
 * Applique le thème à la page : data-theme sur <html> force color-scheme (voir index.css),
 * sans lui c'est le réglage de Windows qui décide.
 */
export function applyThemeChoice(choice: ThemeChoice) {
  const root = document.documentElement
  if (choice === 'auto') {
    delete root.dataset.theme
  } else {
    root.dataset.theme = choice
  }
}

/** Thème actuel et fonction pour le changer : appliqué aussitôt et mémorisé. */
export function useThemeChoice() {
  const [choice, setChoice] = useState(readThemeChoice)

  function changeChoice(next: ThemeChoice) {
    setChoice(next)
    saveThemeChoice(next)
    applyThemeChoice(next)
  }

  return [choice, changeChoice] as const
}
