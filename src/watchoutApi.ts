type QueryValue = string | number | boolean | undefined

export const WATCHOUT_API_PORT = 3019
export const PROXY_PREFIX = '/api/proxy'
const STORAGE_HOST_KEY = 'watchout-erizos-host'

export type WatchoutConnectionInfo = {
  profile: string
  version: string
}

export const normalizeWatchoutHost = (host: string) => {
  const trimmed = host.trim()
  if (!trimmed) {
    return '127.0.0.1'
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return new URL(trimmed).hostname
  }
  return trimmed.replace(/^https?:\/\//i, '').split('/')[0]?.split(':')[0] ?? '127.0.0.1'
}

export const readStoredWatchoutHost = () => {
  if (typeof localStorage === 'undefined') {
    return '127.0.0.1'
  }
  return localStorage.getItem(STORAGE_HOST_KEY) ?? '127.0.0.1'
}

export const storeWatchoutHost = (host: string) => {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_HOST_KEY, normalizeWatchoutHost(host))
  }
}

export const formatWatchoutEndpoint = (host: string) =>
  `http://${normalizeWatchoutHost(host)}:${WATCHOUT_API_PORT}`

export const isLocalWatchoutHost = (host: string) => {
  const normalized = normalizeWatchoutHost(host).toLowerCase()
  return normalized === '127.0.0.1' || normalized === 'localhost' || normalized === '::1'
}

export type WatchoutConnectionErrorKind =
  | 'network-unreachable'
  | 'wrong-host'
  | 'watchout-api'
  | 'unknown'

export type WatchoutConnectionErrorDetails = {
  kind: WatchoutConnectionErrorKind
  message: string
  hint: string
}

const NETWORK_ERROR_MARKERS = [
  'failed to fetch',
  'networkerror',
  'load failed',
  'network request failed',
  'watchout api unreachable',
  'econnrefused',
  'etimedout',
  'enotfound',
  'ehostunreach',
  'enetunreach',
  'socket hang up',
  'aborted',
] as const

export const classifyWatchoutConnectionError = (
  host: string,
  error: unknown,
): WatchoutConnectionErrorDetails => {
  const endpoint = formatWatchoutEndpoint(host)
  const raw = error instanceof Error ? error.message : String(error)
  const lower = raw.toLowerCase()
  const remoteHost = !isLocalWatchoutHost(host)

  if (NETWORK_ERROR_MARKERS.some((marker) => lower.includes(marker)) || lower.startsWith('http 502')) {
    const remoteHint = remoteHost
      ? 'Si localhost (127.0.0.1) fonctionne mais pas cette IP distante : vérifiez le réseau/VPN, que ce PC peut joindre le serveur (ping), que le pare-feu Windows du serveur Watchout autorise le port TCP 3019 entrant depuis ce poste, et que l\'API REST Watchout est activée.'
      : 'Vérifiez que WATCHOUT tourne sur ce PC, que l\'API REST est activée sur le port 3019, et que le pare-feu autorise les connexions locales.'
    return {
      kind: 'network-unreachable',
      message: remoteHost
        ? `Serveur Watchout injoignable à ${endpoint}.`
        : `Serveur Watchout injoignable sur ${endpoint}.`,
      hint: `${remoteHint} Le proxy local relaie la requête vers le serveur ; une erreur 502 indique que le serveur distant n'a pas répondu.`,
    }
  }

  if (lower.includes('no watchout server at this address')) {
    return {
      kind: 'wrong-host',
      message: raw,
      hint: `Un service a répondu à ${endpoint} mais ce n'est pas l'API REST Watchout (JSON /info attendu). Vérifiez l'adresse IP saisie — la connexion utilise toujours l'IP, pas le nom d'hôte.`,
    }
  }

  if (lower.startsWith('http ')) {
    return {
      kind: 'watchout-api',
      message: raw,
      hint: `Le serveur Watchout à ${endpoint} a répondu avec une erreur HTTP. L'adresse est joignable ; vérifiez l'état du show ou les droits API.`,
    }
  }

  return {
    kind: 'unknown',
    message: raw || 'Échec de connexion',
    hint: `Impossible de se connecter à ${endpoint}. Vérifiez l'IP, le réseau et que l'API REST Watchout (port 3019) est active.`,
  }
}

export const formatWatchoutConnectionErrorMessage = (
  host: string,
  error: unknown,
): string => {
  const { message, hint } = classifyWatchoutConnectionError(host, error)
  return `${message}\n${hint}`
}

export const assertWatchoutInfo = (info: Record<string, unknown>): WatchoutConnectionInfo => {
  const profile = info.profile
  const version = info.version

  if (typeof profile !== 'string' || !profile.trim()) {
    throw new Error('No Watchout server at this address (invalid /info response).')
  }

  if (typeof version !== 'string' || !version.trim()) {
    throw new Error('No Watchout server at this address (missing version in /info).')
  }

  return {
    profile: profile.trim(),
    version: version.trim(),
  }
}

const buildUrl = (watchoutHost: string, path: string, query?: Record<string, QueryValue>) => {
  const hostSegment = encodeURIComponent(normalizeWatchoutHost(watchoutHost))
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const searchParams = new URLSearchParams()

  if (query) {
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined) {
        searchParams.set(key, String(value))
      }
    })
  }

  const queryString = searchParams.toString()
  const combined = `${PROXY_PREFIX}/${hostSegment}${normalizedPath}`.replace(/\/{2,}/g, '/')
  return queryString ? `${combined}?${queryString}` : combined
}

const request = async <TResponse>(
  watchoutHost: string,
  path: string,
  init: RequestInit = {},
  query?: Record<string, QueryValue>,
): Promise<TResponse> => {
  const hasBody = init.body !== undefined && init.body !== null
  const headers = new Headers(init.headers ?? {})
  if (hasBody && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const response = await fetch(buildUrl(watchoutHost, path, query), {
    headers,
    ...init,
  })

  const text = await response.text()

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${text || response.statusText}`)
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('application/json')) {
    throw new Error(
      `No Watchout server at this address (expected JSON, got ${contentType || 'unknown'}).`,
    )
  }

  if (!text.trim()) {
    throw new Error('No Watchout server at this address (empty /info response).')
  }

  try {
    return JSON.parse(text) as TResponse
  } catch {
    throw new Error('No Watchout server at this address (invalid JSON response).')
  }
}

export class WatchoutApiClient {
  private readonly watchoutHost: string

  constructor(watchoutHost = '127.0.0.1') {
    this.watchoutHost = normalizeWatchoutHost(watchoutHost)
  }

  getBaseUrl() {
    return `${PROXY_PREFIX}/${encodeURIComponent(this.watchoutHost)}`
  }

  getWatchoutHost() {
    return this.watchoutHost
  }

  getEndpoint() {
    return formatWatchoutEndpoint(this.watchoutHost)
  }

  async verifyConnection(): Promise<WatchoutConnectionInfo> {
    const info = await request<Record<string, unknown>>(this.watchoutHost, '/info')
    return assertWatchoutInfo(info)
  }

  getSystemInformation() {
    return request<Record<string, unknown>>(this.watchoutHost, '/info').then((info) => {
      assertWatchoutInfo(info)
      return info
    })
  }

  getTimelines() {
    return request<Array<{ id: string; name: string }>>(this.watchoutHost, '/v0/timelines')
  }

  getCuesByTimeline(timelineId: string) {
    return request<Array<{ id: string; name: string; start?: number }>>(
      this.watchoutHost,
      `/v0/cues/${timelineId}`,
    )
  }

  hitTest(cues: string[], x: number, y: number) {
    return request<Record<string, unknown>>(this.watchoutHost, '/v0/hittest', {
      method: 'POST',
      body: JSON.stringify({ cues, x, y }),
    })
  }

  getShow() {
    return request<Record<string, unknown>>(this.watchoutHost, '/v0/show')
  }

  getPlaybackState() {
    return request<Record<string, unknown>>(this.watchoutHost, '/v0/state')
  }

  playTimeline(timelineId: string) {
    return request<Record<string, unknown>>(this.watchoutHost, `/v0/play/${timelineId}`, {
      method: 'POST',
    })
  }

  pauseTimeline(timelineId: string) {
    return request<Record<string, unknown>>(this.watchoutHost, `/v0/pause/${timelineId}`, {
      method: 'POST',
    })
  }

  stopTimeline(timelineId: string) {
    return request<Record<string, unknown>>(this.watchoutHost, `/v0/stop/${timelineId}`, {
      method: 'POST',
    })
  }

  jumpToTime(timelineId: string, timeMs: number, state?: 'play' | 'pause') {
    return request<Record<string, unknown>>(
      this.watchoutHost,
      `/v0/jump-to-time/${timelineId}`,
      { method: 'POST' },
      { time: timeMs, state },
    )
  }

  jumpToCue(timelineId: string, cueId: string, state?: 'play' | 'pause') {
    return request<Record<string, unknown>>(
      this.watchoutHost,
      `/v0/jump-to-cue/${timelineId}/${cueId}`,
      { method: 'POST' },
      { state },
    )
  }

  getInputVariables() {
    return request<Record<string, unknown>>(this.watchoutHost, '/v0/inputs')
  }

  setInputValue(key: string, value: number, duration?: number) {
    return request<Record<string, unknown>>(
      this.watchoutHost,
      `/v0/input/${key}`,
      { method: 'POST' },
      { value, duration },
    )
  }

  setInputValues(values: Array<{ key: string; value: number; duration?: number }>) {
    return request<Record<string, unknown>>(this.watchoutHost, '/v0/inputs', {
      method: 'POST',
      body: JSON.stringify(values),
    })
  }

  uploadShowJson(showJson: unknown) {
    return request<Record<string, unknown>>(this.watchoutHost, '/v0/show', {
      method: 'POST',
      body: JSON.stringify(showJson),
    })
  }

  async uploadShowBinary(file: File, showName?: string) {
    const response = await fetch(
      buildUrl(this.watchoutHost, '/v0/showfile', {
        show_name: showName,
      }),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
        },
        body: file,
      },
    )

    const text = await response.text()
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${text || response.statusText}`)
    }

    if (!text.trim()) {
      return {}
    }

    return JSON.parse(text) as Record<string, unknown>
  }
}
