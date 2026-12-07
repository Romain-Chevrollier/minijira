import { afterEach, describe, expect, it, vi } from 'vitest'

// La page HTML de l'application, lue comme du texte (?raw : import fourni par Vite)
import indexHtml from '../../index.html?raw'
import { readThemeChoice, THEME_STORAGE_KEY } from './theme'

afterEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.theme
  vi.restoreAllMocks()
})

describe('readThemeChoice', () => {
  it('vaut Automatique au premier lancement', () => {
    expect(readThemeChoice()).toBe('auto')
  })

  it('retrouve le choix mémorisé', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark')
    expect(readThemeChoice()).toBe('dark')
    localStorage.setItem(THEME_STORAGE_KEY, 'light')
    expect(readThemeChoice()).toBe('light')
  })

  it('ignore une valeur inconnue', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'violet')
    expect(readThemeChoice()).toBe('auto')
  })

  it('vaut Automatique si le navigateur refuse le stockage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Stockage refusé')
    })
    expect(readThemeChoice()).toBe('auto')
  })
})

/**
 * Script de index.html, lancé avant le premier affichage : il applique le thème mémorisé
 * pour que la page n'apparaisse pas un instant dans le mauvais thème.
 */
function runIndexHtmlThemeScript() {
  // Le seul <script> sans attribut : celui du thème (l'autre charge l'application)
  const script = indexHtml.match(/<script>([\s\S]*?)<\/script>/)?.[1]
  expect(script).toBeDefined()
  new Function(script as string)()
}

describe('Script de thème de index.html (pas de flash au chargement)', () => {
  it('applique le thème mémorisé, avec la même clé que theme.ts', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark')
    runIndexHtmlThemeScript()
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('ne force rien sans choix mémorisé ou avec une valeur inconnue', () => {
    runIndexHtmlThemeScript()
    expect(document.documentElement.dataset.theme).toBeUndefined()

    localStorage.setItem(THEME_STORAGE_KEY, 'violet')
    runIndexHtmlThemeScript()
    expect(document.documentElement.dataset.theme).toBeUndefined()
  })

  it('ne plante pas si le navigateur refuse le stockage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Stockage refusé')
    })
    expect(runIndexHtmlThemeScript).not.toThrow()
    expect(document.documentElement.dataset.theme).toBeUndefined()
  })
})
