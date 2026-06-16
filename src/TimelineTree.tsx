import { useEffect, useMemo, useState } from 'react'
import {
  buildTimelineTree,
  collectAllFolderKeys,
  collectTimelineIds,
  type TimelineTreeNode,
} from './buildTimelineTree'

type TimelineTreeProps = {
  timelines: Array<{ id: string; name: string; order: number; path: string[] }>
  selectedIds: string[]
  onToggleTimeline: (timelineId: string) => void
  onToggleMany: (timelineIds: string[]) => void
  onToggleAll: () => void
}

const ChevronIcon = ({ expanded }: { expanded: boolean }) => (
  <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true" className="timeline-tree-chevron">
    <path
      d={expanded ? 'M4 6l4 4 4-4' : 'M6 4l4 4-4 4'}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)

const FolderIcon = ({ open }: { open: boolean }) => (
  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" className="timeline-tree-folder-icon">
    {open ? (
      <path
        d="M1.5 4.5h4.2l1.3 1.5H14.5v7H1.5z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
    ) : (
      <path
        d="M1.5 4.5h4.2l1.3 1.5H14.5v1H3.2L1.5 4.5z M1.5 7h13v4.5H1.5z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
    )}
  </svg>
)

const TimelineIcon = () => (
  <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true" className="timeline-tree-leaf-icon">
    <rect x="2" y="4" width="12" height="8" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.25" />
    <path d="M5 7.5h6M5 9.5h4" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
  </svg>
)

function TimelineTreeNodeView({
  node,
  depth,
  expandedFolders,
  onToggleFolder,
  selectedIds,
  onToggleTimeline,
  onToggleMany,
}: {
  node: TimelineTreeNode
  depth: number
  expandedFolders: Set<string>
  onToggleFolder: (folderKey: string) => void
  selectedIds: string[]
  onToggleTimeline: (timelineId: string) => void
  onToggleMany: (timelineIds: string[]) => void
}) {
  if (node.kind === 'timeline') {
    const selected = selectedIds.includes(node.timeline.id)
    return (
      <div className="timeline-tree-row timeline-tree-leaf" style={{ paddingLeft: `${depth * 14 + 2}px` }}>
        <span className="timeline-tree-spacer" aria-hidden="true" />
        <TimelineIcon />
        <button
          type="button"
          className={selected ? 'timeline-tree-item pill active' : 'timeline-tree-item pill'}
          onClick={() => onToggleTimeline(node.timeline.id)}
          title={node.timeline.name}
        >
          {node.timeline.name}
        </button>
      </div>
    )
  }

  const expanded = expandedFolders.has(node.key)
  const descendantIds = collectTimelineIds(node)
  const allSelected = descendantIds.length > 0 && descendantIds.every((id) => selectedIds.includes(id))
  const someSelected = descendantIds.some((id) => selectedIds.includes(id))

  return (
    <div className="timeline-tree-branch">
      <div
        className={`timeline-tree-row timeline-tree-folder${someSelected && !allSelected ? ' partial' : ''}${allSelected ? ' all-selected' : ''}`}
        style={{ paddingLeft: `${depth * 14}px` }}
      >
        <button
          type="button"
          className="timeline-tree-expand"
          onClick={() => onToggleFolder(node.key)}
          aria-expanded={expanded}
          aria-label={expanded ? `Replier le dossier ${node.name}` : `Déplier le dossier ${node.name}`}
        >
          <ChevronIcon expanded={expanded} />
        </button>
        <FolderIcon open={expanded} />
        <button
          type="button"
          className="timeline-tree-folder-label"
          onClick={() => onToggleMany(descendantIds)}
          title={`Sélectionner les timelines de « ${node.name} »`}
        >
          {node.name}
        </button>
        <span className="timeline-tree-count">{descendantIds.length}</span>
      </div>
      {expanded && (
        <div className="timeline-tree-children">
          {node.children.map((child) => (
            <TimelineTreeNodeView
              key={child.kind === 'folder' ? child.key : child.timeline.id}
              node={child}
              depth={depth + 1}
              expandedFolders={expandedFolders}
              onToggleFolder={onToggleFolder}
              selectedIds={selectedIds}
              onToggleTimeline={onToggleTimeline}
              onToggleMany={onToggleMany}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export function TimelineTree({
  timelines,
  selectedIds,
  onToggleTimeline,
  onToggleMany,
  onToggleAll,
}: TimelineTreeProps) {
  const tree = useMemo(() => buildTimelineTree(timelines), [timelines])
  const allFolderKeys = useMemo(() => collectAllFolderKeys(tree), [tree])
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set(allFolderKeys))

  useEffect(() => {
    setExpandedFolders((current) => {
      const next = new Set(current)
      allFolderKeys.forEach((key) => next.add(key))
      return next
    })
  }, [allFolderKeys])

  const toggleFolder = (folderKey: string) => {
    setExpandedFolders((current) => {
      const next = new Set(current)
      if (next.has(folderKey)) {
        next.delete(folderKey)
      } else {
        next.add(folderKey)
      }
      return next
    })
  }

  if (tree.length === 0) {
    return <p className="timeline-tree-empty">Aucune timeline disponible.</p>
  }

  return (
    <div className="timeline-tree">
      <div className="timeline-tree-wrapper">
        <button
          type="button"
          className="timeline-select-all-rail"
          aria-label="Sélectionner toutes les timelines"
          title="Sélectionner / désélectionner toutes les timelines"
          onClick={onToggleAll}
        />
        <div className="timeline-tree-content">
          {tree.map((node) => (
            <TimelineTreeNodeView
              key={node.kind === 'folder' ? node.key : node.timeline.id}
              node={node}
              depth={0}
              expandedFolders={expandedFolders}
              onToggleFolder={toggleFolder}
              selectedIds={selectedIds}
              onToggleTimeline={onToggleTimeline}
              onToggleMany={onToggleMany}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
