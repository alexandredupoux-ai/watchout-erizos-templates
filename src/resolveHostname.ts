import { normalizeWatchoutHost } from './watchoutApi'

export type HostnameSource = 'input' | 'reverse-dns' | 'watchout-info' | 'unknown'

export type ResolveHostnameResult = {
  hostname: string | null
  source: HostnameSource
}

const WATCHOUT_INFO_HOSTNAME_KEYS = [
  'hostname',
  'hostName',
  'computerName',
  'computer_name',
  'machineName',
  'machine_name',
  'nodeName',
  'node_name',
  'systemName',
  'system_name',
] as const

export const extractHostnameFromWatchoutInfo = (info: Record<string, unknown>): string | null => {
  for (const key of WATCHOUT_INFO_HOSTNAME_KEYS) {
    const value = info[key]
    if (typeof value === 'string' && value.trim()) {
      return value.trim()
    }
  }
  return null
}

export const resolveWatchoutHostname = async (
  host: string,
  watchoutInfo?: Record<string, unknown> | null,
): Promise<ResolveHostnameResult> => {
  const normalized = normalizeWatchoutHost(host)
  if (!normalized) {
    return { hostname: null, source: 'unknown' }
  }

  if (watchoutInfo) {
    const fromInfo = extractHostnameFromWatchoutInfo(watchoutInfo)
    if (fromInfo) {
      return { hostname: fromInfo, source: 'watchout-info' }
    }
  }

  try {
    const response = await fetch(`/api/resolve-hostname?host=${encodeURIComponent(normalized)}`)
    if (!response.ok) {
      return { hostname: null, source: 'unknown' }
    }
    const payload = (await response.json()) as Partial<ResolveHostnameResult>
    return {
      hostname: typeof payload.hostname === 'string' ? payload.hostname : null,
      source: payload.source ?? (payload.hostname ? 'reverse-dns' : 'unknown'),
    }
  } catch {
    return { hostname: null, source: 'unknown' }
  }
}
