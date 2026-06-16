export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'watchout-erizos-theme'

export const getSystemTheme = (): Theme =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark'

export const readStoredTheme = (): Theme | null => {
  if (typeof localStorage === 'undefined') {
    return null
  }
  const stored = localStorage.getItem(STORAGE_KEY)
  return stored === 'light' || stored === 'dark' ? stored : null
}

export const resolveInitialTheme = (): Theme => readStoredTheme() ?? getSystemTheme()

export const storeTheme = (theme: Theme) => {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_KEY, theme)
  }
}

export const applyTheme = (theme: Theme) => {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', theme)
  }
}
