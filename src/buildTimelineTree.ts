export type TimelineSummary = { id: string; name: string; order: number; path: string[] }

export type TimelineFolderNode = {
  kind: 'folder'
  key: string
  name: string
  children: TimelineTreeNode[]
  minOrder: number
}

export type TimelineLeafNode = {
  kind: 'timeline'
  timeline: TimelineSummary
}

export type TimelineTreeNode = TimelineFolderNode | TimelineLeafNode

type MutableFolder = {
  name: string
  key: string
  folders: Map<string, MutableFolder>
  timelines: TimelineSummary[]
}

const sortTimelines = (a: TimelineSummary, b: TimelineSummary) => a.order - b.order

const timelineMinOrder = (timeline: TimelineSummary) => timeline.order

const folderMinOrder = (folder: MutableFolder): number => {
  const timelineOrders = folder.timelines.map(timelineMinOrder)
  const childOrders = Array.from(folder.folders.values()).map(folderMinOrder)
  const all = [...timelineOrders, ...childOrders]
  return all.length > 0 ? Math.min(...all) : Number.MAX_SAFE_INTEGER
}

const mutableFolderToNode = (folder: MutableFolder): TimelineFolderNode => {
  const childFolders = Array.from(folder.folders.values())
    .map(mutableFolderToNode)
    .sort((a, b) => a.minOrder - b.minOrder || a.name.localeCompare(b.name, 'fr'))

  const childTimelines: TimelineTreeNode[] = [...folder.timelines]
    .sort(sortTimelines)
    .map((timeline) => ({ kind: 'timeline', timeline }))

  return {
    kind: 'folder',
    key: folder.key,
    name: folder.name,
    children: [...childFolders, ...childTimelines],
    minOrder: folderMinOrder(folder),
  }
}

export const collectTimelineIds = (node: TimelineTreeNode): string[] => {
  if (node.kind === 'timeline') {
    return [node.timeline.id]
  }
  return node.children.flatMap(collectTimelineIds)
}

export const collectAllFolderKeys = (nodes: TimelineTreeNode[]): string[] => {
  const keys: string[] = []
  for (const node of nodes) {
    if (node.kind === 'folder') {
      keys.push(node.key)
      keys.push(...collectAllFolderKeys(node.children))
    }
  }
  return keys
}

export const buildTimelineTree = (timelines: TimelineSummary[]): TimelineTreeNode[] => {
  const root: MutableFolder = {
    name: '',
    key: '',
    folders: new Map(),
    timelines: [],
  }

  timelines.forEach((timeline) => {
    const segments = timeline.path.filter((segment) => segment.trim().length > 0)
    let current = root
    let currentKey = ''

    segments.forEach((segment) => {
      currentKey = currentKey ? `${currentKey}/${segment}` : segment
      if (!current.folders.has(segment)) {
        current.folders.set(segment, {
          name: segment,
          key: currentKey,
          folders: new Map(),
          timelines: [],
        })
      }
      current = current.folders.get(segment)!
    })

    current.timelines.push(timeline)
  })

  const rootFolders = Array.from(root.folders.values())
    .map(mutableFolderToNode)
    .sort((a, b) => a.minOrder - b.minOrder || a.name.localeCompare(b.name, 'fr'))

  const rootTimelines: TimelineTreeNode[] = [...root.timelines]
    .sort(sortTimelines)
    .map((timeline) => ({ kind: 'timeline', timeline }))

  return [...rootFolders, ...rootTimelines]
}
