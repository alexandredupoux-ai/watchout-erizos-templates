import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { WatchoutApiClient, storeWatchoutHost, formatWatchoutConnectionErrorMessage } from './watchoutApi'
import { resolveWatchoutHostname } from './resolveHostname'
import {
  createPresetId,
  loadAppStorage,
  saveAppStorage,
  storeActivePresetId,
  type RunnerConfig,
  type WatchoutPreset,
} from './watchoutPresets'
import { applyTheme, resolveInitialTheme, storeTheme, type Theme } from './theme'
import { TimelineTree } from './TimelineTree'
import { getFamilyTimelineIds, splitTimelineName } from './timelineFamily'

type ConnectionStatus = 'idle' | 'checking' | 'connected' | 'error'

type JsonRecord = Record<string, unknown>
type PageId = 'templates' | 'logs' | 'configuration'
type ResponseLogEntry = {
  id: string
  timestamp: Date
  kind: 'success' | 'error'
  source?: string
  payload: JsonRecord | null
  error?: string
}
type TimelineSummary = { id: string; name: string; order: number; path: string[] }
type TemplateField = {
  id: string
  title: string
  type: string
  value: string
  meta?: { options: Array<{ id: string; title: string }> }
}
type ErizosTemplate = { id: string; title: string; fields: TemplateField[] }

const AUX_VARIANTS = ['AUX1', 'AUX2', 'AUX3', 'AUX4'] as const
const AUX_OPTION_TITLES: Record<(typeof AUX_VARIANTS)[number], string> = {
  AUX1: 'SDI 1',
  AUX2: 'SDI 2',
  AUX3: 'SDI 3',
  AUX4: 'SDI 4',
}

const normalizeShowName = (value: string) => value.replace(/\.watch$/i, '')

const buildTemplateFields = (variants: string[]): TemplateField[] => {
  const uniqueVariants = [...new Set(variants.map((variant) => variant.toUpperCase()))]
  const selectedAux = AUX_VARIANTS.filter((aux) => uniqueVariants.includes(aux))
  const hasMediaVariants = uniqueVariants.some((variant) => variant === 'A' || variant === 'B')

  if (selectedAux.length === 0 && !hasMediaVariants) {
    return []
  }

  if (selectedAux.length === 0 && hasMediaVariants) {
    return [{ id: 'media', title: 'Media', type: 'MEDIA', value: '' }]
  }

  const options: Array<{ id: string; title: string }> = selectedAux.map((aux) => ({
    id: aux,
    title: AUX_OPTION_TITLES[aux],
  }))
  if (hasMediaVariants) {
    options.push({ id: 'MEDIA', title: 'Media' })
  }

  const fields: TemplateField[] = [
    {
      id: 'source',
      title: 'Source',
      type: 'OPTIONS',
      value: options.some((option) => option.id === 'MEDIA') ? 'Media' : options[0].id,
      meta: { options },
    },
  ]

  if (hasMediaVariants) {
    fields.push({ id: 'media', title: 'Media', type: 'MEDIA', value: '' })
  }

  return fields
}

const formatSelectedTimelineCount = (count: number) =>
  count <= 1 ? `${count} timeline sélectionnée` : `${count} timelines sélectionnées`

const formatTemplateCount = (count: number) =>
  count <= 1 ? `${count} template` : `${count} templates`

const buildErizosTemplates = (
  selectedTimelineIds: string[],
  allTimelines: TimelineSummary[],
): ErizosTemplate[] => {
  const selectedTimelines = allTimelines.filter((timeline) => selectedTimelineIds.includes(timeline.id))
  const groups = new Map<string, { order: number; variants: string[] }>()

  selectedTimelines.forEach((timeline, index) => {
    const { base, variant } = splitTimelineName(timeline.name)
    if (!base) {
      return
    }

    if (!groups.has(base)) {
      groups.set(base, { order: index, variants: [] })
    }
    if (variant) {
      groups.get(base)!.variants.push(variant)
    }
  })

  return Array.from(groups.entries())
    .sort((a, b) => a[1].order - b[1].order)
    .map(([base, data]) => ({
      id: base,
      title: base,
      fields: buildTemplateFields(data.variants),
    }))
}

const formatJsCompactArray = (items: unknown[]): string => {
  if (items.length === 0) return '[]'
  return `[\n${items.map((item) => `  ${JSON.stringify(item)}`).join(',\n')}\n]`
}

const formatJsTemplatesExport = (templates: ErizosTemplate[]): string => {
  if (templates.length === 0) return '[]'
  const lines = templates.map((template) => {
    const fields = formatJsCompactArray(template.fields)
    return ` {"id":${JSON.stringify(template.id)},"title":${JSON.stringify(template.title)},"fields":${fields}},`
  })
  return `[\n${lines.join('\n')}\n]`
}

const makeJsTemplateFileContent = (
  templates: ErizosTemplate[],
  runners: RunnerConfig[],
  assetManagerHostname: string,
) => {
  const templatesSource = formatJsTemplatesExport(templates)
  const runnersSource = formatJsCompactArray(runners)
  const assetManagerNameSource = JSON.stringify(assetManagerHostname)
  return `const request = require('superagent');
const path = require('path');
const uuid = require('uuid');

const assetManagerName = ${assetManagerNameSource};

const runners = ${runnersSource};

exports.templates = ${templatesSource};

async function initialize(op, machine) {
  machine.cached ??= {};
  machine.states ??= {};
  machine.in ??= {};
  // As the show may have changed, always parse show file.
  /*if (machine.timelines)
    return;
  */
  try {
    const show = await request.get(\`http://\${machine.address}:3019/v0/show\`);
    if (!show.body?.show)
      return;

    const timelines = {};
    for (const id in show.body.show.timelines) {
      const timeline = show.body.show.timelines[id];
      const { name } = timeline;

      const info = { id, path: timeline.path || [] };
      for (const cueId in timeline.cues) {
        const cue = timeline.cues[cueId];

        switch (cue.name) {
          case 'cut':
            info.cue = cueId;
            break;

          case 'pause':
            info.pauseCue = cueId;
            break;
        }
      }

      timelines[name.toLowerCase()] = info;
    }

    machine.timelines = timelines;
  } catch (error) {
    log(op, 'Failed to parse show file', error);
  }
}

exports.prepare = async (op, machine, assets) => {
  await initialize(op, machine);
  const specs = [];

  for (const asset of assets) {
    if (machine.cached[asset]) continue;
    const disk_folder_path = path.dirname(asset);
    const filename = path.basename(asset);
    const ext = path.extname(asset);

    let kind;
    switch (ext?.toLowerCase()) {
      case '.mp4':
      case '.mov':
      case '.mkv':
        kind = 'video';
        break;
      case '.png':
      case '.jpg':
      case '.jpeg':
        kind = 'image';
        break;
    }
    if (!kind) {
      log(op, \`Unknown media type '\${ext}'\`);
      continue;
    }

    const asset_id = uuid.v4();
    specs.push({
      asset_id,
      kind,
      disk_folder_path,
      file_names: [filename],
      asset_path: ['_erizos_transfer'],
      parent: null,
      targets_remote: false,
    });
    machine.cached[asset] = asset_id;
  }

  if (!specs.length) return;

  await request.post(\`http://\${machine.address}:3023/create-assets-from-pack\`).send({ source_type: 'unknown', specs });

  await new Promise((resolve) => setTimeout(resolve, 10000));

  const list = await request.get(\`http://\${machine.address}:3023/export/files\`).send(specs.map((spec) => spec.asset_id));

  const tasks = [];
  for (const file in list.body.files) {
    const size = list.body.files[file];
    tasks.push({
      source: { hostRef: assetManagerName, port: 3023, url: \`assets/\${encodeURIComponent(file)}\`, local: file, size },
      target: file,
    });
  }

  if (tasks.length > 0 && runners.length > 0) {
    await Promise.allSettled(
      runners.map((runner) =>
        request.post(\`http://\${runner.ip}:3017/v0/files/add_download_job\`).send({ tasks, downloadDir: runner.folder }),
      ),
    );
  }
};

exports.in = async (op, machine, payload, preview) => {
  await initialize(op, machine);
  if (!machine.timelines)
    return;

  for (const template in payload) {
    let timeline = template;

    const fields = payload[template];
    if (fields) {
      const source = fields.source || (fields.media ? 'MEDIA' : undefined);
      switch (source) {
        case 'AUX1':
        case 'AUX2':
        case 'AUX3':
        case 'AUX4':
          timeline += \`|\${fields.source}\`;
          delete machine.states[template];
          break;

        case 'MEDIA':
          if (!fields.media) {
            log(op, 'Page has no media selected');
            continue;
          }

          const count = (machine.states[template] || 0) + 1;
          machine.states[template] = count;
          timeline += (count % 2 === 1 ? '|A' : '|B');

          const id = machine.cached[fields.media];
          if (!id) {
            log(op, 'Asset not cached', { file: fields.media });
            continue;
          }

          const mediaInfo = machine.timelines[timeline.toLowerCase()];
          const rootFolder = mediaInfo?.path?.[0] || template;

          await request.post(\`http://\${machine.address}:3023/api/v0/clone-asset\`)
                        .send({
                          source: id,
                          newName: path.basename(fields.media),
                          fps: null,
                          color: null,
                          targetPath: [
                            rootFolder,
                            template,
                            timeline + "_dyn_visual",
                          ]
                        });

          await new Promise(resolve => setTimeout(resolve, 1000));
          break;
      }
    }

    const info = machine.timelines[timeline.toLowerCase()];
    if (!info) {
      log(op, \`Animation '\${timeline}' not found\`);
      continue;
    }

    if (machine.in[template] && info.cue) {
      log(op, \`Play Animation '\${timeline}' From Cut Cue\`, { timelineId: info.id, cueId: info.cue });
      request.post(\`http://\${machine.address}:3019/v0/jump-to-cue/\${info.id}/\${info.cue}?state=play\`).catch(() => null);

    } else {
      log(op, \`Play Animation '\${timeline}'\`, { timelineId: info.id });
      request.post(\`http://\${machine.address}:3019/v0/play/\${info.id}\`).catch(() => null);
    }

    machine.in[template] = timeline;
  }
};

exports.out = async (op, machine, payload, preview) => {
  await initialize(op, machine);
  if (!machine.timelines) return;

  for (const template in payload) {
    const timeline = machine.in[template];
    if (!timeline) continue;

    const info = machine.timelines[timeline.toLowerCase()];
    if (!info) continue;

    if (info.pauseCue) {
      await request.post(\`http://\${machine.address}:3019/v0/jump-to-cue/\${info.id}/\${info.pauseCue}?state=play\`).catch(() => null);
    } else {
      await request.post(\`http://\${machine.address}:3019/v0/play/\${info.id}\`).catch(() => null);
    }
    delete machine.in[template];
  }
};
`
}

const createLogId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`

const formatLogTimestamp = (date: Date) =>
  date.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

const getLogPreview = (entry: ResponseLogEntry) => {
  if (entry.kind === 'error') {
    return entry.error ?? 'Erreur'
  }
  if (!entry.payload) {
    return '(vide)'
  }
  const serialized = JSON.stringify(entry.payload)
  return serialized.length > 96 ? `${serialized.slice(0, 96)}…` : serialized
}

const INVALID_FILENAME_CHARS = /[<>:"/\\|?*\x00-\x1f]/g

const sanitizeFilenamePart = (value: string): string => {
  const sanitized = value.trim().replace(INVALID_FILENAME_CHARS, '_').replace(/\s+/g, '_')
  return sanitized || 'WatchoutTemplate'
}

const formatYymmdd = (date: Date): string => {
  const yy = String(date.getFullYear()).slice(-2)
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  return `${yy}${mm}${dd}`
}

const buildTemplateFilename = (studioName: string | undefined | null): string => {
  const base = sanitizeFilenamePart(studioName ?? '')
  return `EZtemplates_${base}_${formatYymmdd(new Date())}.js`
}

const downloadTextFile = (filename: string, content: string, mimeType: string) => {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

function StudioCreateModal({
  name,
  onNameChange,
  onCreate,
  onCancel,
}: {
  name: string
  onNameChange: (value: string) => void
  onCreate: () => void
  onCancel: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCancel()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onCancel])

  return (
    <div className="modal-backdrop" onClick={onCancel} role="presentation">
      <div
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="studio-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="studio-modal-title">Nom du studio</h2>
        <label htmlFor="newStudioName" className="modal-label">
          Nom du studio
        </label>
        <input
          ref={inputRef}
          id="newStudioName"
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
          placeholder="ex. studio1, studio2"
          aria-label="Nom du studio"
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              onCreate()
            }
          }}
        />
        <div className="modal-actions">
          <button type="button" className="studio-cancel-btn" onClick={onCancel}>
            Annuler
          </button>
          <button type="button" className="studio-save-btn" onClick={onCreate}>
            Créer
          </button>
        </div>
      </div>
    </div>
  )
}

function ThemeToggle({ theme, onToggle }: { theme: Theme; onToggle: () => void }) {
  const isDark = theme === 'dark'
  return (
    <button
      type="button"
      className="theme-toggle-btn"
      onClick={onToggle}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Light mode' : 'Dark mode'}
    >
      {isDark ? (
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="1.75" />
          <path
            d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <path
            d="M21 14.5A8.5 8.5 0 0 1 9.5 3 7 7 0 1 0 21 14.5Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </button>
  )
}

function App() {
  const [page, setPage] = useState<PageId>('templates')
  const [theme, setTheme] = useState<Theme>(resolveInitialTheme)
  const [presets, setPresets] = useState<WatchoutPreset[]>([])
  const [activePresetId, setActivePresetId] = useState<string | null>(null)
  const [newStudioName, setNewStudioName] = useState('')
  const [showStudioModal, setShowStudioModal] = useState(false)
  const [studioFeedback, setStudioFeedback] = useState('')
  const [watchoutHost, setWatchoutHost] = useState('')
  const [watchoutHostname, setWatchoutHostname] = useState('')
  const [connectedWatchoutHost, setConnectedWatchoutHost] = useState('')
  const [hostnameLoading, setHostnameLoading] = useState(false)
  const hostnameRequestRef = useRef(0)
  const connectionAttemptRef = useRef(0)
  const hostnameEditedRef = useRef(false)
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('idle')
  const [connectionMessage, setConnectionMessage] = useState('')
  const [activeShowName, setActiveShowName] = useState('Unknown show')
  const [result, setResult] = useState<JsonRecord | null>(null)
  const [responseHistory, setResponseHistory] = useState<ResponseLogEntry[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [timelines, setTimelines] = useState<TimelineSummary[]>([])
  const [selectedTemplateTimelineIds, setSelectedTemplateTimelineIds] = useState<string[]>([])
  const [runners, setRunners] = useState<RunnerConfig[]>([])

  const api = useMemo(() => new WatchoutApiClient(connectedWatchoutHost), [connectedWatchoutHost])
  const activePreset = useMemo(
    () => presets.find((preset) => preset.id === activePresetId) ?? null,
    [presets, activePresetId],
  )
  const displayWatchoutHostname = watchoutHostname.trim()

  const allTimelineIds = useMemo(() => timelines.map((timeline) => timeline.id), [timelines])
  const selectedErizosTemplateCount = useMemo(
    () => buildErizosTemplates(selectedTemplateTimelineIds, timelines).length,
    [selectedTemplateTimelineIds, timelines],
  )
  const validRunners = useMemo(
    () => runners.filter((runner) => runner.ip.trim() && runner.folder.trim()),
    [runners],
  )
  const templateConfigReady = displayWatchoutHostname.length > 0 && validRunners.length > 0
  const hasTemplateTimelineSelection = selectedTemplateTimelineIds.length > 0
  const templateMakeReady = templateConfigReady && hasTemplateTimelineSelection
  const templateConfigHints = useMemo(() => {
    const hints: string[] = []
    if (!displayWatchoutHostname) {
      hints.push("Nom d'hôte manquant")
    }
    if (validRunners.length === 0) {
      hints.push('Runners manquants')
    }
    return hints
  }, [displayWatchoutHostname, validRunners.length])

  const persistPresets = (nextPresets: WatchoutPreset[], nextActivePresetId = activePresetId) => {
    setPresets(nextPresets)
    void saveAppStorage({ presets: nextPresets, activePresetId: nextActivePresetId })
  }

  const resetConnectionState = () => {
    setWatchoutHost('')
    setWatchoutHostname('')
    setRunners([])
    setConnectedWatchoutHost('')
    setTimelines([])
    setSelectedTemplateTimelineIds([])
    setConnectionStatus('idle')
    setConnectionMessage('')
    setActiveShowName('Unknown show')
    hostnameEditedRef.current = false
  }

  const resolveHostnameForHost = async (
    host: string,
    watchoutInfo?: Record<string, unknown> | null,
  ) => {
    const trimmed = host.trim()
    if (!trimmed) {
      if (!hostnameEditedRef.current) {
        setWatchoutHostname('')
      }
      setHostnameLoading(false)
      return
    }

    const requestId = ++hostnameRequestRef.current
    setHostnameLoading(true)
    try {
      const result = await resolveWatchoutHostname(trimmed, watchoutInfo)
      if (requestId !== hostnameRequestRef.current) {
        return
      }
      if (result.hostname && !hostnameEditedRef.current) {
        setWatchoutHostname(result.hostname)
      }
    } finally {
      if (requestId === hostnameRequestRef.current) {
        setHostnameLoading(false)
      }
    }
  }

  const getCurrentPresetData = () => ({
    watchoutHost: watchoutHost.trim(),
    watchoutHostname: watchoutHostname.trim(),
    runners: runners.map((runner) => ({ ip: runner.ip, folder: runner.folder })),
  })

  const loadPreset = (presetId: string) => {
    const preset = presets.find((item) => item.id === presetId)
    if (!preset) {
      return
    }
    setActivePresetId(presetId)
    storeActivePresetId(presetId)
    setWatchoutHost(preset.watchoutHost)
    setWatchoutHostname(preset.watchoutHostname ?? '')
    hostnameEditedRef.current = Boolean(preset.watchoutHostname?.trim())
    setRunners(preset.runners.map((runner) => ({ ...runner })))
    setStudioFeedback(`Studio « ${preset.name} » chargé.`)
    void connectToWatchout(undefined, preset.watchoutHost)
  }

  const saveActiveStudio = () => {
    if (!activePresetId) {
      setStudioFeedback('Chargez ou créez un studio avant d\'enregistrer.')
      return
    }
    const nextPresets = presets.map((preset) =>
      preset.id === activePresetId ? { ...preset, ...getCurrentPresetData() } : preset,
    )
    persistPresets(nextPresets)
    setStudioFeedback(`Studio « ${activePreset?.name ?? 'studio'} » enregistré.`)
  }

  const createStudio = () => {
    const name = newStudioName.trim()
    if (!name) {
      setStudioFeedback('Indiquez un nom pour le nouveau studio.')
      return
    }
    if (presets.some((preset) => preset.name.toLowerCase() === name.toLowerCase())) {
      setStudioFeedback('Un studio porte déjà ce nom.')
      return
    }
    const preset: WatchoutPreset = {
      id: createPresetId(),
      name,
      watchoutHost: '',
      watchoutHostname: '',
      runners: [],
    }
    const nextPresets = [...presets, preset]
    persistPresets(nextPresets, preset.id)
    setActivePresetId(preset.id)
    storeActivePresetId(preset.id)
    resetConnectionState()
    setNewStudioName('')
    setShowStudioModal(false)
    setStudioFeedback(`Studio « ${name} » créé. Configurez le serveur Watchout ci-dessous.`)
  }

  const deleteStudio = (presetId: string) => {
    const preset = presets.find((item) => item.id === presetId)
    const nextPresets = presets.filter((item) => item.id !== presetId)
    const wasActive = presetId === activePresetId
    const nextActiveId = wasActive ? null : activePresetId
    persistPresets(nextPresets, nextActiveId)
    if (wasActive) {
      setActivePresetId(null)
      storeActivePresetId(null)
      resetConnectionState()
    }
    setStudioFeedback(preset ? `Studio « ${preset.name} » supprimé.` : 'Studio supprimé.')
  }

  const syncTimelines = (timelineList: TimelineSummary[]) => {
    setTimelines(timelineList)
    setSelectedTemplateTimelineIds((current) =>
      current.filter((id) => timelineList.some((timeline) => timeline.id === id)),
    )
  }

  const recordResponse = (payload: JsonRecord, source?: string) => {
    setResult(payload)
    setError('')
    setResponseHistory((current) => [
      {
        id: createLogId(),
        timestamp: new Date(),
        kind: 'success',
        source,
        payload,
      },
      ...current,
    ])
  }

  const recordError = (message: string, source?: string) => {
    setError(message)
    setResponseHistory((current) => [
      {
        id: createLogId(),
        timestamp: new Date(),
        kind: 'error',
        source,
        payload: null,
        error: message,
      },
      ...current,
    ])
  }

  const syncFromConnector = async (
    client: WatchoutApiClient = api,
    options?: { source?: string; skipHistory?: boolean },
  ): Promise<Record<string, unknown>> => {
    const [infoData, timelineList, showData] = await Promise.all([
      client.getSystemInformation(),
      client.getTimelines(),
      client.getShow(),
    ])

    const showObject = showData['show'] as
      | {
          timelines?: Record<string, { name?: string; order?: number; path?: string[] }>
        }
      | undefined

    const timelinesFromShow = showObject?.timelines
      ? Object.entries(showObject.timelines)
          .map(([id, timeline]) => ({
            id,
            name: timeline.name ?? id,
            order: timeline.order ?? Number.MAX_SAFE_INTEGER,
            path: Array.isArray(timeline.path) ? timeline.path : [],
          }))
          .sort((a, b) => a.order - b.order)
      : []

    const normalizedTimelineList =
      timelinesFromShow.length > 0
        ? timelinesFromShow
        : timelineList.map((timeline, index) => ({
            id: timeline.id,
            name: timeline.name,
            order: index,
            path: [],
          }))

    syncTimelines(normalizedTimelineList)
    const resultPayload = { info: infoData, timelines: normalizedTimelineList, show: showData }
    if (options?.skipHistory) {
      setResult(resultPayload)
      setError('')
    } else {
      recordResponse(resultPayload, options?.source ?? 'Sync timeline')
    }

    const derivedShowName =
      (showData['showName'] as string | undefined) ??
      (showData['show_name'] as string | undefined) ??
      (showData['name'] as string | undefined) ??
      (showData['title'] as string | undefined)
    if (derivedShowName) {
      setActiveShowName(normalizeShowName(derivedShowName))
    }

    return infoData
  }

  const runAction = async (action: () => Promise<unknown>, source?: string) => {
    setLoading(true)
    setError('')
    try {
      const payload = await action()
      const resultPayload =
        payload && typeof payload === 'object' && !Array.isArray(payload)
          ? (payload as JsonRecord)
          : { data: payload }
      recordResponse(resultPayload, source)
    } catch (unknownError) {
      const message = unknownError instanceof Error ? unknownError.message : 'Unknown error'
      recordError(message, source)
    } finally {
      setLoading(false)
    }
  }

  const connectToWatchout = async (event?: FormEvent, hostOverride?: string) => {
    event?.preventDefault()
    const host = (hostOverride ?? watchoutHost).trim()
    if (!host) {
      setConnectionStatus('error')
      setConnectionMessage('Indiquez l\'adresse IP du serveur Watchout.')
      return
    }

    const attemptId = ++connectionAttemptRef.current
    const testClient = new WatchoutApiClient(host)

    setConnectionStatus('checking')
    setConnectionMessage('')
    setError('')

    try {
      const connection = await testClient.verifyConnection()
      if (attemptId !== connectionAttemptRef.current) {
        return
      }
      storeWatchoutHost(host)
      setConnectedWatchoutHost(testClient.getWatchoutHost())
      setConnectionStatus('connected')
      setConnectionMessage(
        connection.version ? `${connection.profile} ${connection.version}` : connection.profile,
      )
      const infoData = await syncFromConnector(testClient, { source: 'Connexion studio' })
      if (attemptId !== connectionAttemptRef.current) {
        return
      }
      void resolveHostnameForHost(host, infoData)
    } catch (unknownError) {
      if (attemptId !== connectionAttemptRef.current) {
        return
      }
      const message =
        unknownError instanceof Error ? unknownError.message : 'Connection failed'
      setConnectionStatus('error')
      setConnectionMessage(formatWatchoutConnectionErrorMessage(host, unknownError))
      recordError(message, 'Connexion studio')
      setTimelines([])
    }
  }

  const toggleTemplateTimeline = (timelineIdToToggle: string) => {
    const idsToToggle = getFamilyTimelineIds(timelineIdToToggle, timelines)
    toggleManyTemplateTimelines(idsToToggle)
  }

  const toggleManyTemplateTimelines = (timelineIdsToToggle: string[]) => {
    setSelectedTemplateTimelineIds((current) => {
      const allSelected = timelineIdsToToggle.every((id) => current.includes(id))
      if (allSelected) {
        return current.filter((id) => !timelineIdsToToggle.includes(id))
      }
      const merged = new Set(current)
      timelineIdsToToggle.forEach((id) => merged.add(id))
      return Array.from(merged)
    })
  }

  const addRunner = () => {
    setRunners((current) => [...current, { ip: '', folder: '' }])
  }

  const updateRunner = (index: number, field: keyof RunnerConfig, value: string) => {
    setRunners((current) =>
      current.map((runner, runnerIndex) => (runnerIndex === index ? { ...runner, [field]: value } : runner)),
    )
  }

  const removeRunner = (index: number) => {
    setRunners((current) => current.filter((_, runnerIndex) => runnerIndex !== index))
  }

  const toggleTheme = () => {
    setTheme((current) => (current === 'dark' ? 'light' : 'dark'))
  }

  useEffect(() => {
    applyTheme(theme)
    storeTheme(theme)
  }, [theme])

  useEffect(() => {
    const trimmed = watchoutHost.trim()
    if (!trimmed) {
      if (!hostnameEditedRef.current) {
        setWatchoutHostname('')
      }
      setHostnameLoading(false)
      return
    }

    const timer = window.setTimeout(() => {
      void resolveHostnameForHost(trimmed)
    }, 500)

    return () => window.clearTimeout(timer)
  }, [watchoutHost])

  useEffect(() => {
    let cancelled = false

    const bootstrapFromStorage = async () => {
      const storage = await loadAppStorage()
      if (cancelled) {
        return
      }

      setPresets(storage.presets)
    }

    void bootstrapFromStorage()

    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="app">
      <header className="header">
        <div>
          <h1>Watchout|Erizos Templates</h1>
          <p>Create and export Erizos template files from your Watchout show</p>
        </div>
        <div className="header-actions">
          <ThemeToggle theme={theme} onToggle={toggleTheme} />
          <div
            className={`header-status-badge ${connectionStatus}${activePreset ? '' : ' no-studio'}`}
            title={
              [
                activePreset ? `Studio actif : ${activePreset.name}` : 'Aucun studio chargé',
                connectionMessage,
              ]
                .filter(Boolean)
                .join(' · ')
            }
          >
            <div className="header-status-main">
              <div className="header-status-section">
                <span className="header-status-label">Studio</span>
                <strong className="header-status-studio-name">
                  {activePreset ? activePreset.name : 'Aucun studio'}
                </strong>
              </div>
              <div className="header-status-section">
                <span className="header-status-label">Watchout</span>
                <span className="header-status-watchout-host">
                  {connectionStatus === 'checking' &&
                    (watchoutHost.trim() || 'Connexion…')}
                  {connectionStatus === 'connected' &&
                    (displayWatchoutHostname || api.getWatchoutHost())}
                  {connectionStatus === 'error' &&
                    (displayWatchoutHostname || connectedWatchoutHost || watchoutHost.trim() || 'Hors ligne')}
                  {connectionStatus === 'idle' &&
                    (watchoutHost.trim() || 'Non connecté')}
                </span>
              </div>
            </div>
            <span className="connection-dot" aria-hidden />
          </div>
        </div>
      </header>

      <div className="page-tabs">
        <button
          type="button"
          className={page === 'templates' ? 'tab active' : 'tab'}
          onClick={() => setPage('templates')}
        >
          Templates
        </button>
        <button
          type="button"
          className={page === 'configuration' ? 'tab active' : 'tab'}
          onClick={() => setPage('configuration')}
        >
          Configuration
        </button>
        <button
          type="button"
          className={page === 'logs' ? 'tab active' : 'tab'}
          onClick={() => setPage('logs')}
        >
          Logs
        </button>
      </div>

      {page === 'templates' && (
        <main className="grid">
          <section className="card result-card">
            <h2>Templates</h2>
            <div className="show-row">
              <p>Show: {connectionStatus === 'connected' ? activeShowName : '—'}</p>
              <button
                type="button"
                className="btn-compact"
                disabled={connectionStatus !== 'connected'}
                onClick={() =>
                  runAction(async () => {
                    setSelectedTemplateTimelineIds([])
                    await syncFromConnector(api, { skipHistory: true })
                    return { refreshed: true }
                  }, 'Actualisation')
                }
              >
                Refresh
              </button>
            </div>
            {connectionStatus !== 'connected' ? (
              <p className="templates-empty">
                {activePreset
                  ? 'Connectez le studio à Watchout pour afficher les timelines.'
                  : 'Chargez un studio et connectez-vous à Watchout pour afficher les timelines.'}
              </p>
            ) : timelines.length === 0 ? (
              <p className="templates-empty">Aucune timeline dans le show actuel.</p>
            ) : (
              <>
                <p>Sélectionnez une ou plusieurs timelines à inclure dans le fichier template.</p>
                <TimelineTree
                  timelines={timelines}
                  selectedIds={selectedTemplateTimelineIds}
                  onToggleTimeline={toggleTemplateTimeline}
                  onToggleMany={toggleManyTemplateTimelines}
                  onToggleAll={() => toggleManyTemplateTimelines(allTimelineIds)}
                />
              </>
            )}
            <div className="selection-count">
              <p>{formatSelectedTimelineCount(selectedTemplateTimelineIds.length)}</p>
              <p>{formatTemplateCount(selectedErizosTemplateCount)}</p>
            </div>
            <div className="actions template-actions">
              <div className="template-make-row">
                <button
                  type="button"
                  className={`btn-compact btn-primary${templateConfigReady && !hasTemplateTimelineSelection ? ' btn-primary-muted' : ''}`}
                  disabled={!templateMakeReady}
                  onClick={() => {
                    void runAction(async () => {
                      const templates = buildErizosTemplates(selectedTemplateTimelineIds, timelines)
                      const fileContent = makeJsTemplateFileContent(
                        templates,
                        validRunners,
                        displayWatchoutHostname,
                      )
                      const filename = buildTemplateFilename(activePreset?.name)
                      downloadTextFile(filename, fileContent, 'text/javascript')
                      return { templates, runners: validRunners, file: filename }
                    }, 'Génération EZ')
                  }}
                >
                  Make template
                </button>
                {templateConfigHints.length > 0 && (
                  <span className="template-config-hint">{templateConfigHints.join(' · ')}</span>
                )}
                {templateConfigReady && !hasTemplateTimelineSelection && (
                  <span className="template-selection-hint">Sélectionnez des timelines</span>
                )}
              </div>
            </div>
          </section>
        </main>
      )}

      {page === 'logs' && (
        <main className="logs-page">
          <section className="card logs-section">
            <h2>Dernière réponse:</h2>
            <p className="logs-endpoint">Connecté à : {api.getBaseUrl()}</p>
            {loading && <p className="state info">Requête en cours…</p>}
            {error && <p className="state error">{error}</p>}
            {!loading && !error && result === null && (
              <p className="logs-empty">Aucune réponse pour le moment.</p>
            )}
            {result !== null && <pre>{JSON.stringify(result, null, 2)}</pre>}
          </section>

          <section className="card logs-section">
            <h2>Historique des réponses</h2>
            <p className="logs-history-hint">
              {responseHistory.length === 0
                ? 'Les réponses s’accumuleront ici au fil des actions.'
                : `${responseHistory.length} entrée${responseHistory.length > 1 ? 's' : ''} — la plus récente en haut.`}
            </p>
            {responseHistory.length > 0 && (
              <div className="logs-history-list">
                {responseHistory.map((entry) => (
                  <details key={entry.id} className={`log-entry${entry.kind === 'error' ? ' log-entry-error' : ''}`}>
                    <summary className="log-entry-summary">
                      <span className="log-entry-context">{entry.source ?? 'Action'}</span>
                      <span className="log-entry-time">{formatLogTimestamp(entry.timestamp)}</span>
                      <span className={`log-entry-kind log-entry-kind-${entry.kind}`}>
                        {entry.kind === 'error' ? 'Erreur' : 'Succès'}
                      </span>
                      <span className="log-entry-preview">{getLogPreview(entry)}</span>
                    </summary>
                    <div className="log-entry-body">
                      {entry.kind === 'error' ? (
                        <p className="state error">{entry.error}</p>
                      ) : (
                        <pre>{JSON.stringify(entry.payload, null, 2)}</pre>
                      )}
                    </div>
                  </details>
                ))}
              </div>
            )}
          </section>
        </main>
      )}

      {page === 'configuration' && (
        <main className="config-page">
          <section className="card config-section config-section-studios" aria-labelledby="studios-heading">
            <div className="config-section-header">
              <div>
                <h2 id="studios-heading">Studios</h2>
                <p>Profils IP Watchout et runners par studio.</p>
              </div>
              <button
                type="button"
                className="studio-add-btn"
                onClick={() => {
                  setNewStudioName('')
                  setShowStudioModal(true)
                }}
              >
                + Studio
              </button>
            </div>

            {presets.length === 0 ? (
              <p className="studio-empty">Aucun studio. Cliquez sur + Studio pour en créer un.</p>
            ) : (
              <div className="studio-grid" role="list">
                {presets.map((preset) => {
                  const isActive = preset.id === activePresetId
                  return (
                    <article
                      key={preset.id}
                      role="listitem"
                      className={isActive ? 'studio-card active' : 'studio-card'}
                    >
                      <div className="studio-card-body">
                        {isActive && <span className="studio-active-dot" aria-hidden />}
                        <h3 className="studio-card-name">{preset.name}</h3>
                        {preset.watchoutHost && (
                          <p className="studio-card-meta">{preset.watchoutHost}</p>
                        )}
                        {preset.watchoutHostname && (
                          <p className="studio-card-meta studio-card-hostname">{preset.watchoutHostname}</p>
                        )}
                        {isActive && <span className="studio-active-badge">Actif</span>}
                      </div>
                      <div className="studio-card-actions">
                        <button
                          type="button"
                          className="studio-load-btn"
                          onClick={() => loadPreset(preset.id)}
                          aria-label={`Charger ${preset.name}`}
                        >
                          Charger
                        </button>
                        <button
                          type="button"
                          className="studio-delete-btn"
                          onClick={() => deleteStudio(preset.id)}
                          aria-label={`Supprimer ${preset.name}`}
                        >
                          Supprimer
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}

          </section>

          {showStudioModal && (
            <StudioCreateModal
              name={newStudioName}
              onNameChange={setNewStudioName}
              onCreate={createStudio}
              onCancel={() => {
                setShowStudioModal(false)
                setNewStudioName('')
              }}
            />
          )}

          {studioFeedback && <p className="studio-feedback studio-feedback-banner">{studioFeedback}</p>}

          {activePreset && (
            <section className="card config-section config-section-server" aria-labelledby="server-heading">
            <h2 id="server-heading">Serveur &amp; Runners</h2>
            <p className="studio-editing-label">
              Studio en cours d&apos;édition : <strong>{activePreset.name}</strong>
            </p>

            <h3 className="config-subtitle">Serveur Watchout</h3>
            <form className="watchout-server-form stack" onSubmit={(event) => void connectToWatchout(event)}>
              <div className="config-field-row">
                <label htmlFor="watchoutHost">IP serveur Watchout :</label>
                <div className="config-field-control watchout-server-row">
                  <input
                    id="watchoutHost"
                    value={watchoutHost}
                    onChange={(event) => {
                      setWatchoutHost(event.target.value)
                      hostnameEditedRef.current = false
                      if (connectionStatus !== 'checking') {
                        setConnectionStatus('idle')
                      }
                    }}
                    onBlur={() => void resolveHostnameForHost(watchoutHost)}
                    placeholder="ex. 192.168.1.50"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button type="submit" disabled={connectionStatus === 'checking'}>
                    {connectionStatus === 'checking' ? 'Connexion…' : 'Connecter'}
                  </button>
                </div>
              </div>
              <div className="config-field-row">
                <label htmlFor="watchoutHostname">Nom d&apos;hôte :</label>
                <div className="config-field-control">
                  <input
                    id="watchoutHostname"
                    value={watchoutHostname}
                    onChange={(event) => {
                      setWatchoutHostname(event.target.value)
                      hostnameEditedRef.current = true
                    }}
                    placeholder={hostnameLoading ? 'Recherche…' : 'ex. watchout-studio-01'}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  {hostnameLoading && <span className="config-field-hint">Recherche…</span>}
                </div>
              </div>
              <div className={`connection-status ${connectionStatus}`}>
                <span className="connection-dot" aria-hidden />
                <div className="connection-status-text">
                  <strong>
                    {connectionStatus === 'checking' && 'Vérification de la connexion…'}
                    {connectionStatus === 'connected' && 'Connecté'}
                    {connectionStatus === 'error' && 'Échec de connexion'}
                    {connectionStatus === 'idle' && 'Non connecté'}
                  </strong>
                  {connectionMessage && <p>{connectionMessage}</p>}
                  {connectionStatus === 'connected' && (
                    <p className="connection-endpoint">API: {api.getEndpoint()}</p>
                  )}
                </div>
              </div>
            </form>

            <h3 className="config-subtitle">Runners</h3>
            <div className="actions">
              <button type="button" onClick={addRunner}>
                + Ajouter un runner
              </button>
            </div>
            {runners.length === 0 && (
              <p>
                Aucun runner configuré. Le fichier généré utilisera <code>const runners = []</code>.
              </p>
            )}
            <div className="runner-list">
              {runners.map((runner, index) => (
                <div key={`runner-${index}`} className="runner-row">
                  <input
                    value={runner.ip}
                    onChange={(event) => updateRunner(index, 'ip', event.target.value)}
                    placeholder="Adresse IP (ex. 192.168.10.100)"
                  />
                  <input
                    value={runner.folder}
                    onChange={(event) => updateRunner(index, 'folder', event.target.value)}
                    placeholder="Chemin dossier (ex. C:\\WATCHOUT7\\.wo\\display_assets)"
                  />
                  <button type="button" onClick={() => removeRunner(index)}>
                    Retirer
                  </button>
                </div>
              ))}
            </div>

            <div className="studio-save-actions">
              <button type="button" className="studio-save-btn" onClick={saveActiveStudio}>
                Enregistrer le studio
              </button>
              <button type="button" onClick={() => deleteStudio(activePreset.id)}>
                Supprimer le studio
              </button>
            </div>
          </section>
          )}
        </main>
      )}
    </div>
  )
}

export default App
