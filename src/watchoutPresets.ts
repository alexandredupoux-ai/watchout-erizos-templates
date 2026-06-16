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

export type AppStoragePayload = {
  presets: WatchoutPreset[]
  activePresetId: string | null
}

export const isElectronStorageAvailable = (): boolean =>
  typeof window !== 'undefined' && typeof window.electronStorage !== 'undefined'

export const loadAppStorage = async (): Promise<AppStoragePayload> => {
  if (isElectronStorageAvailable()) {
    try {
      const data = await window.electronStorage!.read()
      if (data && (Array.isArray(data.presets) || data.activePresetId != null)) {
        return {
          presets: Array.isArray(data.presets) ? data.presets.filter(isWatchoutPreset) : [],
          activePresetId: typeof data.activePresetId === 'string' ? data.activePresetId : null,
        }
      }
    } catch {
      // Fall through to localStorage migration.
    }

    const fromLocal: AppStoragePayload = {
      presets: readStoredPresets(),
      activePresetId: readActivePresetId(),
    }
    if (fromLocal.presets.length > 0 || fromLocal.activePresetId) {
      await saveAppStorage(fromLocal)
    }
    return fromLocal
  }

  return {
    presets: readStoredPresets(),
    activePresetId: readActivePresetId(),
  }
}

export const saveAppStorage = async (payload: AppStoragePayload): Promise<void> => {
  storePresets(payload.presets)
  storeActivePresetId(payload.activePresetId)

  if (isElectronStorageAvailable()) {
    try {
      await window.electronStorage!.write(payload)
    } catch {
      // localStorage fallback already applied above.
    }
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
