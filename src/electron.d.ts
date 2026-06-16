import type { WatchoutPreset } from './watchoutPresets'

export type AppStoragePayload = {
  presets: WatchoutPreset[]
  activePresetId: string | null
}

declare global {
  interface Window {
    electronStorage?: {
      read: () => Promise<AppStoragePayload | null>
      write: (data: AppStoragePayload) => Promise<boolean>
    }
  }
}

export {}
