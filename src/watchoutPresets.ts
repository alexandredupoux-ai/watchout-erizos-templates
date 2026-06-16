export type RunnerConfig = { ip: string; folder: string }

/** Saved studio profile (IP + hostname + runners). UI label: Studio. */
export type WatchoutPreset = {
  id: string
  name: string
  watchoutHost: string
  /** Resolved or user-edited Watchout server hostname; optional for legacy presets. */
  watchoutHostname?: string
  runners: RunnerConfig[]
}

// Storage keys kept for backward compatibility with existing localStorage data.
const PRESETS_KEY = 'watchout-erizos-presets'
const ACTIVE_PRESET_KEY = 'watchout-erizos-active-preset-id'

export const createPresetId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `preset-${Date.now()}`
}

export const readStoredPresets = (): WatchoutPreset[] => {
  if (typeof localStorage === 'undefined') {
    return []
  }
  try {
    const raw = localStorage.getItem(PRESETS_KEY)
    if (!raw) {
      return []
    }
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) {
      return []
    }
    return parsed.filter(isWatchoutPreset)
  } catch {
    return []
  }
}

export const storePresets = (presets: WatchoutPreset[]) => {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(presets))
  }
}

export const readActivePresetId = (): string | null => {
  if (typeof localStorage === 'undefined') {
    return null
  }
  return localStorage.getItem(ACTIVE_PRESET_KEY)
}

export const storeActivePresetId = (id: string | null) => {
  if (typeof localStorage === 'undefined') {
    return
  }
  if (id) {
    localStorage.setItem(ACTIVE_PRESET_KEY, id)
  } else {
    localStorage.removeItem(ACTIVE_PRESET_KEY)
  }
}

const isWatchoutPreset = (value: unknown): value is WatchoutPreset => {
  if (!value || typeof value !== 'object') {
    return false
  }
  const preset = value as Partial<WatchoutPreset>
  return (
    typeof preset.id === 'string' &&
    typeof preset.name === 'string' &&
    typeof preset.watchoutHost === 'string' &&
    (preset.watchoutHostname === undefined || typeof preset.watchoutHostname === 'string') &&
    Array.isArray(preset.runners) &&
    preset.runners.every(
      (runner) =>
        runner &&
        typeof runner === 'object' &&
        typeof (runner as RunnerConfig).ip === 'string' &&
        typeof (runner as RunnerConfig).folder === 'string',
    )
  )
}
