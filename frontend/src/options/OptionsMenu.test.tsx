import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { OptionsMenu } from './OptionsMenu'
import { THEME_STORAGE_KEY } from './theme'

afterEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.theme
})

function optionsButton() {
  return screen.getByRole('button', { name: 'Options' })
}

function themeChoice(name: 'Automatique (suit Windows)' | 'Clair' | 'Sombre') {
  return screen.getByRole('radio', { name })
}

/** Le menu, avec un bouton à côté pour vérifier où va le focus. */
function renderMenu() {
  return render(
    <>
      <OptionsMenu />
      <button type="button">Ailleurs</button>
    </>,
  )
}

describe('Menu Options', () => {
  it('est un bouton « Options », menu fermé au départ', () => {
    renderMenu()

    expect(optionsButton()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('radiogroup', { name: 'Thème' })).not.toBeInTheDocument()
  })

  it('ouvre le choix du thème, Automatique coché au premier lancement', async () => {
    const user = userEvent.setup()
    renderMenu()

    await user.click(optionsButton())

    expect(optionsButton()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('radiogroup', { name: 'Thème' })).toBeInTheDocument()
    expect(themeChoice('Automatique (suit Windows)')).toBeChecked()
    expect(themeChoice('Clair')).not.toBeChecked()
    expect(themeChoice('Sombre')).not.toBeChecked()
    expect(document.documentElement.dataset.theme).toBeUndefined()
  })

  it('applique aussitôt le thème choisi et le mémorise', async () => {
    const user = userEvent.setup()
    renderMenu()
    await user.click(optionsButton())

    await user.click(themeChoice('Sombre'))
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    expect(themeChoice('Sombre')).toBeChecked()

    await user.click(themeChoice('Clair'))
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light')
    expect(themeChoice('Clair')).toBeChecked()
  })

  it('Automatique rend la main à Windows et efface le choix mémorisé', async () => {
    const user = userEvent.setup()
    localStorage.setItem(THEME_STORAGE_KEY, 'dark')
    document.documentElement.dataset.theme = 'dark'
    renderMenu()
    await user.click(optionsButton())

    await user.click(themeChoice('Automatique (suit Windows)'))

    expect(document.documentElement.dataset.theme).toBeUndefined()
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull()
  })

  it('indique le choix mémorisé après un rechargement', async () => {
    const user = userEvent.setup()
    localStorage.setItem(THEME_STORAGE_KEY, 'light')
    renderMenu()

    await user.click(optionsButton())

    expect(themeChoice('Clair')).toBeChecked()
  })

  it('au clavier : ouvrir, choisir avec les flèches, Échap ferme et rend le focus', async () => {
    const user = userEvent.setup()
    renderMenu()

    await user.tab()
    expect(optionsButton()).toHaveFocus()
    await user.keyboard('{Enter}')
    // Le focus va sur le choix actuel
    expect(themeChoice('Automatique (suit Windows)')).toHaveFocus()

    await user.keyboard('{ArrowDown}')
    expect(themeChoice('Clair')).toBeChecked()
    expect(document.documentElement.dataset.theme).toBe('light')

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('radiogroup', { name: 'Thème' })).not.toBeInTheDocument()
    expect(optionsButton()).toHaveFocus()
    expect(optionsButton()).toHaveAttribute('aria-expanded', 'false')
  })

  it('se ferme quand le focus quitte le menu avec Tab', async () => {
    const user = userEvent.setup()
    renderMenu()
    await user.click(optionsButton())

    await user.tab()

    expect(screen.queryByRole('radiogroup', { name: 'Thème' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ailleurs' })).toHaveFocus()
  })

  it('se ferme sur un clic à côté, et sur un second clic sur Options', async () => {
    const user = userEvent.setup()
    renderMenu()

    await user.click(optionsButton())
    await user.click(document.body)
    expect(screen.queryByRole('radiogroup', { name: 'Thème' })).not.toBeInTheDocument()

    await user.click(optionsButton())
    await user.click(optionsButton())
    expect(screen.queryByRole('radiogroup', { name: 'Thème' })).not.toBeInTheDocument()
  })
})
